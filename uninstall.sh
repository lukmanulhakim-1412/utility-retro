#!/usr/bin/env bash
# Removes what install.sh added to the Herdr home and puts back what it replaced.
#   ./uninstall.sh          asks first
#   ./uninstall.sh --yes    no questions
# Your other layouts, mods, keys and settings stay. Mod data under data/ (todos, tools links)
# stays too; Herdr owns that folder.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
HOME_DIR="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
STATE="$HOME_DIR/.utility-retro"
YES=0
[ "${1:-}" = "--yes" ] || [ "${1:-}" = "-y" ] && YES=1

say() { printf '%s\n' "$*"; }
[ -d "$STATE" ] || { say "No record of an install in $HOME_DIR (missing $STATE)." >&2; exit 1; }

if [ "$YES" != 1 ]; then
  [ -t 0 ] || { say "Run with --yes to uninstall without a terminal." >&2; exit 1; }
  read -r -p "Remove Utility Retro from $HOME_DIR? [y/N] " reply
  case "$reply" in y|Y|yes|YES) ;; *) say "Nothing removed."; exit 1 ;; esac
fi

# Leave the layout before its files go.
if command -v herdr-app >/dev/null && [ -z "${HERDR_APP_HOME:-}" ]; then
  herdr-app do layout.switch '{"name":"main"}' >/dev/null 2>&1 || true
fi

python3 "$REPO/scripts/helper.py" keys-unmerge "$HOME_DIR/keys.json" "$STATE/keys-added.json"
python3 "$REPO/scripts/helper.py" settings-unmerge "$HOME_DIR/settings.json" "$STATE/settings-added.json"

# Remove only paths listed in manifest.txt that install.sh created or replaced.
inside() { case "$1" in layouts/*|themes/*|fonts/*|mods/*) return 0 ;; *) return 1 ;; esac; }
while IFS= read -r -u 3 entry; do
  [ -n "$entry" ] || continue
  grep -qxF "$entry" "$REPO/manifest.txt" && inside "$entry" || { say "  skipped unexpected entry: $entry"; continue; }
  rm -rf -- "$HOME_DIR/${entry%/}"
  say "  removed $entry"
done 3< "$STATE/created.txt"

if [ -s "$STATE/replaced.txt" ]; then
  first="$(ls -d "$STATE"/backup-* 2>/dev/null | sort | head -1)"
  while IFS= read -r -u 3 entry; do
    [ -n "$entry" ] || continue
    grep -qxF "$entry" "$REPO/manifest.txt" && inside "$entry" || continue
    if [ -n "$first" ] && [ -e "$first/${entry%/}" ]; then
      rm -rf -- "$HOME_DIR/${entry%/}"
      cp -Rp "$first/${entry%/}" "$HOME_DIR/${entry%/}"
      say "  restored your $entry"
    fi
  done 3< "$STATE/replaced.txt"
fi

# Folders the install made and left empty.
if [ -f "$STATE/dirs-created.txt" ]; then
  while IFS= read -r d; do
    case "$d" in layouts|themes|fonts|mods) rmdir "$HOME_DIR/$d" 2>/dev/null || true ;; esac
  done < "$STATE/dirs-created.txt"
fi
rm -f "$STATE/dirs-created.txt" "$STATE/created.txt" "$STATE/replaced.txt" "$STATE/keys-added.json" "$STATE/settings-added.json"

say ""
say "Done. Backups stay in $STATE (delete it when you no longer need them)."
