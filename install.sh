#!/usr/bin/env bash
# Installs the Utility Retro layout into a Herdr home and switches to it.
#   ./install.sh              asks before replacing anything you already have
#   ./install.sh --yes        replaces existing copies of these mods without asking
#   ./install.sh --no-switch  installs, but leaves the shown layout alone
# Target: ${HERDR_APP_HOME:-~/.config/herdr-app}. Undo with ./uninstall.sh.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
HELPER="$REPO/scripts/helper.py"
TESTED_HERDR="0.1.21"
YES=0; SWITCH=1
for arg in "$@"; do
  case "$arg" in
    --yes|-y) YES=1 ;;
    --no-switch) SWITCH=0 ;;
    -h|--help) sed -n '2,7p' "$0"; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done

say() { printf '%s\n' "$*"; }
confirm() { # confirm "question" -> 0 for yes
  [ "$YES" = 1 ] && return 0
  [ -t 0 ] || return 1
  local reply; read -r -p "$1 [y/N] " reply || return 1
  case "$reply" in y|Y|yes|YES) return 0 ;; *) return 1 ;; esac
}

say "Utility Retro installer"
say "  from: $REPO"
say "  into: $HOME_DIR"

if [ "$(uname -s)" != "Darwin" ]; then
  say ""
  say "This layout was built on and for macOS. On $(uname -s) the window buttons, the Finder"
  say "clipboard, Trash, notifications and some previews will not work (see README.md)."
  confirm "Install anyway?" || { say "Nothing installed."; exit 1; }
fi

command -v python3 >/dev/null || { say "python3 is needed to merge keys.json and settings.json." >&2; exit 1; }
command -v rsync >/dev/null || { say "rsync is needed to copy the mods." >&2; exit 1; }

HERDR=""
if command -v herdr-app >/dev/null; then
  HERDR="herdr-app"
  version="$(herdr-app --version </dev/null 2>/dev/null | awk '{print $NF}')"
  if [ -n "$version" ] && [ "$version" != "$TESTED_HERDR" ]; then
    say ""
    say "Herdr is $version; this layout was tested with $TESTED_HERDR. Several mods are copies of"
    say "Herdr's own sidebar, tab bar, pane header, menus and toast, so a newer Herdr may change them."
    say "If the window looks broken after switching, press ctrl-alt-shift-escape to get Herdr's default back."
    confirm "Continue?" || { say "Nothing installed."; exit 1; }
  fi
else
  say "herdr-app was not found on PATH: files are copied, but mods are not checked and the layout is not switched."
fi

[ -d "$HOME_DIR" ] || { say "No Herdr home at $HOME_DIR. Start Herdr once, then run this again." >&2; exit 1; }

STAMP="$(date +%Y%m%d-%H%M%S)"
STATE="$HOME_DIR/.utility-retro"
BACKUP="$STATE/backup-$STAMP"
mkdir -p "$BACKUP"
for f in keys.json settings.json; do [ -f "$HOME_DIR/$f" ] && cp -p "$HOME_DIR/$f" "$BACKUP/$f"; done

same() { # same <repo path> <home path>: identical apart from personal.js and editor type files
  diff -rq -x personal.js -x gpui-kit.d.ts -x jsconfig.json -x .DS_Store "$1" "$2" >/dev/null 2>&1
}

CREATED="$STATE/created.txt"; REPLACED="$STATE/replaced.txt"
: > "$CREATED.new"; : > "$REPLACED.new"
# Earlier installs: keep their records, so uninstall still knows what was ours.
[ -f "$CREATED" ] && cat "$CREATED" >> "$CREATED.new"
[ -f "$REPLACED" ] && cat "$REPLACED" >> "$REPLACED.new"

for d in layouts themes fonts mods; do
  [ -d "$HOME_DIR/$d" ] || printf '%s\n' "$d" >> "$STATE/dirs-created.txt"
done

skipped=0
while IFS= read -r -u 3 entry; do
  case "$entry" in ''|'#'*) continue ;; esac
  src="$REPO/$entry"; dst="$HOME_DIR/$entry"
  if [ -e "$dst" ]; then
    if same "$src" "$dst"; then continue; fi
    if grep -qxF "$entry" "$CREATED.new" "$REPLACED.new" 2>/dev/null || confirm "  $entry already exists and differs. Replace it (a copy goes to $BACKUP)?"; then
      mkdir -p "$BACKUP/$(dirname "$entry")"
      cp -Rp "${dst%/}" "$BACKUP/${entry%/}"
      grep -qxF "$entry" "$CREATED.new" || grep -qxF "$entry" "$REPLACED.new" || printf '%s\n' "$entry" >> "$REPLACED.new"
    else
      say "  kept your $entry"; skipped=$((skipped + 1)); continue
    fi
  else
    printf '%s\n' "$entry" >> "$CREATED.new"
  fi
  case "$entry" in
    */)
      mkdir -p "$dst"
      # A personal.js you already have wins over the repo's defaults.
      keep=(); [ -f "$dst/personal.js" ] && keep=(--exclude personal.js)
      rsync -a --delete </dev/null --exclude gpui-kit.d.ts --exclude jsconfig.json "${keep[@]+"${keep[@]}"}" "$src" "$dst" ;;
    *) mkdir -p "$(dirname "$dst")"; cp -p "$src" "$dst" ;;
  esac
  say "  installed $entry"
done 3< "$REPO/manifest.txt"
sort -u "$CREATED.new" > "$CREATED"; sort -u "$REPLACED.new" > "$REPLACED"; rm -f "$CREATED.new" "$REPLACED.new"

say ""
python3 "$HELPER" keys-merge "$REPO/keys.json" "$HOME_DIR/keys.json" "$STATE/keys-added.json"
python3 "$HELPER" settings-merge "$REPO/settings.example.json" "$HOME_DIR/settings.json" "$STATE/settings-added.json"

failed=0
if [ -n "$HERDR" ]; then
  say ""
  say "Checking mods:"
  while IFS= read -r -u 3 entry; do
    case "$entry" in mods/*/) ;; *) continue ;; esac
    if out="$(cd "$HOME_DIR" && herdr-app check "${entry%/}" </dev/null 2>&1)" && printf '%s' "$out" | grep -q "check passed"; then
      say "  ok   ${entry%/}"
    else
      say "  FAIL ${entry%/}"; printf '%s\n' "$out" | grep -v WARN | tail -5 | sed 's/^/       /'; failed=$((failed + 1))
    fi
  done 3< "$REPO/manifest.txt"
fi

for f in layouts/layout.error keys.error settings.error; do
  [ -s "$HOME_DIR/$f" ] && { say ""; say "Herdr reports a problem in $f:"; sed 's/^/  /' "$HOME_DIR/$f"; }
done

if [ "$SWITCH" = 1 ] && [ -n "$HERDR" ] && [ "$failed" = 0 ]; then
  if herdr-app do layout.switch '{"name":"utility-retro"}' </dev/null >/dev/null 2>&1; then
    say ""; say "Switched to Utility Retro. ctrl-shift-l (cmd-shift-l) cycles layouts; ctrl-alt-shift-escape resets to Herdr's default."
  else
    say ""; say "Herdr is not running here. Start it, then: herdr-app do layout.switch --name utility-retro"
  fi
fi

say ""
say "Optional programs (features that need a missing one stay empty):"
for p in node:"Agent usage widget and dashboard" pdftoppm:"PDF pages in the editor (brew install poppler)" \
         soffice:"Office documents in the editor (LibreOffice)" gh:"GitHub pull requests in the Git panel" \
         claude:"Claude usage, commit messages" codex:"Codex usage, commit messages" kiro-cli:"Kiro usage and quota, commit messages"; do
  name="${p%%:*}"; what="${p#*:}"
  if command -v "$name" >/dev/null; then say "  found    $name  ($what)"; else say "  missing  $name  ($what)"; fi
done

say ""
say "Backups of anything replaced: $BACKUP"
[ "$skipped" -gt 0 ] && say "$skipped item(s) kept as they were; those parts of the layout may not work."
[ "$failed" -gt 0 ] && { say "$failed mod(s) failed their check; the layout was not switched."; exit 1; }
say "Done."
