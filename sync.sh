#!/usr/bin/env bash
# For the owner: copies the live setup into this repo, then checks it holds nothing private.
# Usage: ./sync.sh            (from ${HERDR_APP_HOME:-~/.config/herdr-app})
# It never writes to the Herdr home. Commit and push yourself after reading `git diff`.
set -euo pipefail

REPO="$(cd "$(dirname "$0")" && pwd)"
SRC="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
HELPER="$REPO/scripts/helper.py"

[ -f "$SRC/layouts/utility-retro.json" ] || { echo "No utility-retro layout in $SRC" >&2; exit 1; }

EXCLUDES=(--exclude 'personal.js' --exclude 'gpui-kit.d.ts' --exclude 'jsconfig.json'
          --exclude '*.bak*' --exclude '*.pre*' --exclude '*.error' --exclude '.DS_Store'
          --exclude 'node_modules' --exclude '__pycache__' --exclude 'fixtures')

while IFS= read -r entry; do
  case "$entry" in ''|'#'*) continue ;; esac
  if [ ! -e "$SRC/$entry" ]; then echo "missing in live setup: $entry" >&2; exit 1; fi
  case "$entry" in
    */) mkdir -p "$REPO/$entry"; rsync -a --delete "${EXCLUDES[@]}" "$SRC/$entry" "$REPO/$entry" ;;
    *)  mkdir -p "$REPO/$(dirname "$entry")"; cp -p "$SRC/$entry" "$REPO/$entry" ;;
  esac
done < "$REPO/manifest.txt"

# Public defaults for the personal switches (the live values stay at home).
cat > "$REPO/mods/utility-retro-tabs/personal.js" <<'JS'
// Personal switches. Off in the public repo; set them in your own copy.
// gemini: a tab-bar button that opens the Gemini app (needs Accessibility to center it).
// notifier: post notifications through ~/Applications/HerdrNotifier.app (else osascript).
export const personal = { gemini: false, notifier: false };
JS
cat > "$REPO/mods/utility-retro-side/personal.js" <<'JS'
// Personal switches. Change localName to call this computer something else in the sidebar.
export const personal = { localName: "This computer" };
JS

# Apache-2.0 notices in each folder derived from someone else's code.
notice() { printf '%s\n' "$2" > "$REPO/mods/$1/NOTICE"; }
for pair in "utility-retro-side:sheet-side" "utility-retro-tabs:sheet-tabs" "utility-retro-sheet-pane:sheet-pane" \
            "utility-retro-files:files" "utility-retro-menu:menu" "utility-retro-new-menu:new-menu" \
            "utility-retro-toast:toast" "utility-retro-worktree:worktree" "utility-retro-machine-add:machine-add"; do
  mod="${pair%%:*}"; from="${pair#*:}"
  notice "$mod" "This mod is a modified copy of Herdr's \`$from\` mod (version 0.1.21), https://herdr.dev.
Herdr is licensed under the Apache License, Version 2.0 (see LICENSE at the repo root).
Changes: renamed to $mod, square corners for the Retro look, and the features listed in README.md."
done
powertools() { notice "$1" "This mod is a copy of \`$1\` from Herdr Power Tools,
https://github.com/stefanoginella/herdr-powertools, Copyright 2026 Stefano Ginella,
licensed under the Apache License, Version 2.0 (see LICENSE at the repo root).
$2"; }
notice utility-retro-note-window "model.js (copied in utility-retro-note) adapts lines, wordAt, wrap, link and list from
mods/file-editor/edit.js of Herdr Power Tools, https://github.com/stefanoginella/herdr-powertools,
Copyright 2026 Stefano Ginella, Apache License, Version 2.0 (see LICENSE at the repo root)."
cp "$REPO/mods/utility-retro-note-window/NOTICE" "$REPO/mods/utility-retro-note/NOTICE"
powertools agent-usage "Modified: Kiro added as an agent (usage history from ~/.kiro/sessions, monthly quota from
\`kiro-cli /usage\`, kiro.svg), Claude and Kiro checks every 10 minutes, square corners (style.js)."
powertools file-editor "Modified: square corners for the Retro look (style.js), and sops-encrypted files shown decrypted (sops.js)."
powertools editor-links "Unmodified (tests left out)."
powertools git-panel "Modified: Kiro CLI as a commit-message writer (writer-kiro.js, kiro-cli.svg), every writer listed
even when missing, square corners (style.js)."
powertools git-diff "Modified: square corners for the Retro look (style.js)."

python3 "$HELPER" keys-extract "$SRC/keys.json" "$REPO/keys.json"
python3 "$HELPER" settings-extract "$SRC/settings.json" "$REPO/settings.example.json"
python3 "$HELPER" privacy "$REPO"

echo "synced from $SRC"
if git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1; then git -C "$REPO" status --short; fi
