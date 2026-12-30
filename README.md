# Utility Retro

A square, dark Retro layout for [Herdr](https://herdr.dev) with work tools built in: spaces and
agents in one sidebar tree, a seven-segment clock, an AI usage meter (Claude, Codex, Kiro and more),
a Files panel with icons and file operations, a Todo list, Markdown notes, a Bookmarks launcher, a Git panel and a file
editor that previews Markdown, images and PDFs. Warm charcoal panels, a chartreuse accent and hard
two-step shadows instead of blur.

![Utility Retro](preview.png)

> [!IMPORTANT]
> **macOS only.** Utility Retro was built on and for macOS (Apple Silicon, Herdr 0.1.21). It is not
> tested on Linux or Windows, and parts of it will not work there:
>
> - **Window layout:** the layout hides the system title bar (`"titlebar": "none"`) and leaves room
>   for the macOS window buttons (`"traffic_lights": [12, 16]`). Elsewhere the bar has no
>   minimize, maximize or close buttons of its own.
> - **Files panel:** Delete moves files to the macOS Trash (through `osascript`), Copy and Paste work
>   with Finder's clipboard, and "Save to…" opens the macOS folder picker. Copying to or from another
>   Herdr machine uses `rsync` over `ssh`, with the machine name as the ssh host.
> - **Notifications:** "Agent finished" and "Agent needs your input" banners use `osascript`
>   (Notification Center). Clicking one opens Script Editor, not Herdr.
> - **Editor previews:** PDF pages need Poppler (`brew install poppler`), Office documents need
>   LibreOffice, and some image previews use `sips`.
> - **Agent usage:** needs `node`. A row shows only for agents whose CLI and data folder exist
>   (`claude`, `codex`, `kiro-cli`, ...). Kiro has no token counts: its cost is an estimate
>   (credits × $0.02), marked `est`.
> - **Herdr version:** the sidebar, tab bar, pane header, terminal menu, new-tab menu and toast are
>   modified copies of Herdr 0.1.21's own mods. A later Herdr may change those parts; these copies keep
>   the old behavior until this repo is updated, or may stop loading. If the window breaks, press
>   `ctrl-alt-shift-escape` to get Herdr's default layout back.
> - **Fixed look:** the layout brings its own theme, fonts (Space Mono for the UI, JetBrains Mono for
>   terminals) and square corners, and is made for a dark appearance.

## What you get

| Part | What it shows and does |
|---|---|
| **Sidebar** (268 px, folds to a rail) | Spaces grouped by machine, each with its agents and helpers in a tree. Agent rows are tinted by state: green done, blue needs you, red failed. Fold a space to see only its most urgent state and agent count. |
| **Clock** | Seven-segment 12-hour clock with blinking colon, seconds, AM/PM and the date, for full-screen work without the menu bar. Stacks vertically when the sidebar is folded. The Clock option can shrink it to one line in the sidebar footer or turn it off. |
| **Agent usage** | Plan limits and use for Claude, Codex, Copilot, Mistral, Kiro, OpenCode and Antigravity. `cmd-shift-u` opens the full dashboard. |
| **Tab bar** | Square tabs with a hard shadow on the active one, and icon buttons for the Files, Changes (Git), Todo, Bookmarks, Notes, Tools, News and SkillsGate panels. |
| **Files panel** | Material file icons, multi-select (shift, cmd), rename, new file/folder, copy/cut/paste, drag and drop, delete with confirm, copy path. Double-click opens a file in the editor. |
| **Git panel** | Status, stage and unstage, commit, push and pull, branches, history graph, diffs. It can write a commit message with Claude, Codex, Copilot or Kiro when you click the sparkle. |
| **Todo panel** | One list for all spaces: deadlines (picked with day/month/year/hour/minute dropdowns), priority (low/medium/high), notes. Overdue items turn red. |
| **Notes panel** | Markdown notes in `~/herdr-utility-retro/notes` (one `YYYY-MM-DD Title.md` file each), newest edit first, with search. A note opens in an 880×700 dialog in Preview (click outside saves and closes it); Edit has a toolbar (H1, H2, bold, italic, strikethrough, code, code block, link, lists, checklist, quote). Saves a second after you stop typing, plus Save. Delete takes two clicks and moves the file to the Trash. |
| **Tools panel** | DevOps tools, each in its own window. **Base64**: an Encode/Decode switch, the input on the left and the result on the right, Copy on each, Paste and Clear for the input. Opens as a dialog: it stays put and a click outside closes it. UTF-8 text; decoding accepts URL-safe Base64 and missing padding and says what is wrong with bad input. **Text Comparer**: Original and Modified editors (line numbers; Paste, Open file and Clear on each), and below them the difference side by side: removed lines red, added lines green, changed words marked, with counts of changed, removed and added lines. An expand button shows only the difference. **Text Analyzer & Utilities**: buttons that rewrite the text: line breaks (LF or CRLF), 14 case styles (lower, UPPER, Sentence, Title, camelCase, PascalCase, snake_case, CONSTANT_CASE, kebab-case, COBOL-CASE, Train-Case, aLtErNaTiNg, InVeRsE, raNdoM) and 6 line sorts (A-Z, Z-A, by last word both ways, reverse, random). Counts characters, words, lines, sentences and bytes. Show original text puts the text from before the first button beside the result; Paste, Open file, Clear, Save and Copy. **Password Generator**: a length drop-down (8 to 30), switches for lowercase, uppercase, digits and special characters, and Exclude with a list of characters to leave out (`il1Lo0O` by default). Each change makes a new password, with at least one character from each set; a strength bar shows the bits, and Copy puts it on the clipboard. Randomness comes from `crypto.getRandomValues`; nothing is saved. |
| **News panel** | News by category (All, National, World, Sports, Technology, Developer, Entertainment, Science, Health, Lifestyle) from 15 free RSS/Atom feeds: CNN Indonesia, ANTARA, CNBC Indonesia, BBC, WIRED, The Verge, Hacker News and dev.to. Each row is the title, a source badge and the age. A click opens an 820×680 dialog with the article as Markdown (fetched from the page; the feed summary when the page has no readable story), with Open in browser and Copy link. Manage sources turns any source on or off and adds your own feed (https, checked before it is saved) under an existing or a new category, which then shows in the category drop-down. Refreshes every 30 minutes and on the refresh button; the list is cached so it shows at once. |
| **SkillsGate panel** | Manages the AI-agent skills on this computer and on your Herdr machines. **Installed** lists the skills found for each agent (Claude, Kiro, Codex and others, plus the shared `~/.agents/skills`), with a switch per agent, a dialog per skill and delete. **Discover** searches [skills.sh](https://skills.sh) and installs a skill with `git clone` on the machine you pick. **Check skill** scans a skill with the `skillspector` program (you install it yourself) before you install it and gives a verdict: SAFE, CAUTION or DANGEROUS. A report that is unreadable or incomplete is never SAFE. **Machines** shows a card per machine. |
| **Bookmarks panel** | Links to the sites you use, in categories, each opened in a chosen browser and profile (Brave, Chrome, Arc, Safari, Firefox or the default). |
| **Editor** | Opens beside the terminal when you double-click a file or cmd-click a path in terminal output. Edits text with syntax colors, previews Markdown, CSV, SVG, HTML, images and PDFs. Files encrypted with [sops](https://getsops.io) (dotenv, JSON, YAML) open decrypted and are saved encrypted again with their own recipients. sops reads the age key from `SOPS_AGE_KEY_FILE` (default `~/.config/sops/age/keys.txt`). |
| **Pane frames** | 2 px borders, a 2 px accent border on the focused pane, other panes dimmed (veil 0.3). |

### Theme

| Name | Color | Used for |
|---|---|---|
| background | `#181715` | terminals and panels |
| chrome / canvas | `#0f0e0d` | sidebar and desk |
| foreground | `#ece8d8` | text |
| accent | `#e4f23a` | focus border, cursor, clock |
| selected | `#34371a` | selected rows |
| border | `#7d7a6c` | borders |
| working / blocked / done | `#f0a63a` / `#ff5a4d` / `#5be28a` | agent states |
| shadow steps | `#a8b520`, `#5c6412` | the hard 3 px + 3 px shadow on the main card and the pop-ups of the Files, Todo, Bookmarks, Notes and Tools panels |
| panel shadow | `#4a473e`, `#2e2c27` | the same shadow in grey on the side panel, so the accent stays on the terminals |

Fonts: [Space Mono](https://github.com/googlefonts/spacemono) (UI, included in `fonts/`) and JetBrains
Mono 14 (terminals, ships with Herdr).

### Layout options

Settings > Look shows these for Utility Retro:

| Option | Choices |
|---|---|
| Sidebar button | Fold to rail (default), Hide |
| Space marks | Color, Letter (installed as Letter) |
| Helpers | Show (default), Folded |
| Square corners | on (default). Turn it off for the rounded look the mods also support. |
| Clock | Big (default), Small (one line in the footer), Off (installed as Small) |

## Install

### With your agent

Ask the coding agent running in Herdr:

```text
Read ~/.config/herdr-app/AGENTS.md, then add this layout: https://github.com/lukmanulhakim-1412/utility-retro
```

### With the script

```sh
git clone https://github.com/lukmanulhakim-1412/utility-retro
cd utility-retro
./install.sh
```

`install.sh`:

- Asks before it replaces a mod or file you already have, and saves a copy in
  `~/.config/herdr-app/.utility-retro/`.
- Adds this layout's keys to your `keys.json` and asks before changing a key you already use.
- Runs `herdr-app check` on every mod, then switches to the layout.
- Lists the optional programs it could not find.

Options: `--yes` replaces existing copies without asking, and `--no-switch` keeps your current layout.
`HERDR_APP_HOME` chooses another Herdr home.

### By hand

```sh
git clone https://github.com/lukmanulhakim-1412/utility-retro
cd utility-retro
mkdir -p ~/.config/herdr-app/fonts ~/.config/herdr-app/themes
cp layouts/utility-retro.json layouts/utility-retro.svg ~/.config/herdr-app/layouts/
cp themes/utility-retro.json ~/.config/herdr-app/themes/
cp fonts/SpaceMono-Regular.ttf fonts/SpaceMono-Bold.ttf fonts/OFL.txt ~/.config/herdr-app/fonts/
cp -R mods/* ~/.config/herdr-app/mods/
herdr-app do layout.switch --name utility-retro
```

Then add the sections and keys of this repo's `keys.json` to `~/.config/herdr-app/keys.json` (keep
your own keys where they clash). `cp -R` overwrites mods with the same names (`agent-usage`,
`file-editor`, `editor-links`, `git-panel`, `git-diff`), so check you don't have your own versions first.

`cmd-shift-l` cycles layouts, and `ctrl-alt-shift-escape` always brings back Herdr's default.

## Pick only what you want

Every part is a folder in `mods/`. Copy just the ones you need into `~/.config/herdr-app/mods/` and add
a block to your own layout (clone a shipped layout first: `herdr-app do layout.clone '{"name":"main","as":"my-layout"}'`).

| Part | Copy | Add to your layout |
|---|---|---|
| Clock | `utility-retro-clock` | `{ "id": "clock", "type": "block", "size": { "px": 76 }, "content": { "mod": "utility-retro-clock" } }` in a column with id `sidebar`. Keep the id `clock`: the clock resizes its own block. |
| Agent usage | `agent-usage` | `{ "id": "usage-side", "type": "block", "size": { "px": 30 }, "min": 24, "content": { "mod": "agent-usage", "props": { "role": "side" } } }`, and the key `"cmd-shift-u": "mod.open:agent-usage"` |
| Todo | `utility-retro-todo`, `utility-retro-todo-detail` | `{ "id": "todo", "type": "block", "content": { "mod": "utility-retro-todo" } }` |
| Notes | `utility-retro-note`, `utility-retro-note-window` | `{ "id": "note", "type": "block", "content": { "mod": "utility-retro-note" } }`, and the `mod:utility-retro-note-window` sections of `keys.json` |
| Bookmarks | `utility-retro-bookmark`, `utility-retro-bookmark-form`, `utility-retro-bookmark-menu` | `{ "id": "bookmark", "type": "block", "content": { "mod": "utility-retro-bookmark" } }` |
| Files | `utility-retro-files`, `utility-retro-files-menu`, `utility-retro-files-dialog` (and `file-editor` to open files) | set your Files block's `"content": { "mod": "utility-retro-files" }` |
| Editor | `file-editor`, `editor-links` | `"link_handlers": ["editor-links"]` at the layout root, and the `mod:file-editor` sections of `keys.json` |
| SkillsGate | `skillsgate` | `{ "id": "skillsgate", "type": "block", "content": { "mod": "skillsgate" } }` as a child of the panel stack, plus a tab-bar button |
| Git panel | `git-panel`, `git-diff` | set your Changes block's `"content": { "mod": "git-panel" }` |
| Theme only | `themes/utility-retro.json`, saved under another name (e.g. `themes/charcoal.json`), plus `fonts/` | pick it in Settings > Look. A theme named like a layout is offered only in that layout. |

The panels look square only in layouts with the `retro_corners` option on. Elsewhere they keep
rounded corners.

## Requirements

- macOS and Herdr 0.1.21.
- `git`, `python3` and `rsync` (macOS has them) for the install script.
- Optional:

| Program | For |
|---|---|
| `node` | Agent usage widget and dashboard |
| `pdftoppm` / `pdfinfo` (`brew install poppler`) | PDF pages in the editor |
| `soffice` (LibreOffice) | Word, Excel and PowerPoint previews in the editor |
| `gh` or `glab` | Pull and merge requests in the Git panel |
| `claude`, `codex`, `copilot`, `kiro-cli` | Usage rows for these agents, and commit messages in the Git panel |

## Tested with

- macOS 27.2.1 on Apple Silicon (arm64)
- Herdr 0.1.21
- Node 26.12, Poppler 26.12

Something broke after a Herdr update, or on another Mac? Open an issue at
https://github.com/lukmanulhakim-1412/utility-retro/issues with your `herdr-app --version`, `sw_vers`
and the text of `~/.config/herdr-app/layouts/layout.error` if there is one.

## Keys

| Key | Where | Does |
|---|---|---|
| `cmd-shift-u` | anywhere | Agent usage dashboard |
| `cmd-e` | note window | switch between Preview and Edit |
| `cmd-b`, `cmd-i`, `cmd-k`, `cmd-s` | note window | bold, italic, link, save |
| `cmd-c` | note window | copy the selected text (the Copy button copies the whole note when nothing is selected) |
| `esc` | note window | save and close (a click outside the window does the same) |
| `cmd-s`, `cmd-f`, `cmd-alt-f`, `cmd-g` | editor | save, find, replace, next match |
| `cmd-shift-v` | editor | toggle preview (Markdown, CSV, SVG, HTML) |
| `cmd-\`, `cmd-alt-\` | editor | split the editor, focus the other side |
| `cmd-w` | editor | close the file |
| `F2` | Files | rename |
| `cmd-c`, `cmd-x`, `cmd-v` | Files | copy, cut, paste (also to and from Finder) |
| `cmd-backspace` | Files | delete (asks first) |
| `cmd-alt-c`, `cmd-alt-shift-c` | Files | copy path, copy relative path |
| `cmd-a`, `enter`, arrows, `shift`+arrows, `esc` | Files | select all, open, move, extend the selection, clear |
| `cmd-alt-right`, `cmd-alt-left` | terminal, panel | move the keyboard into the right-hand panel and back (Herdr's `pane.go`); a click on a panel button in the tab bar does it too |
| `tab`, `shift-tab` | panels and their windows | next / previous control (buttons, chips, drop-downs, fields; also out of multi-line text boxes) |
| arrows, `home`, `end`, `enter` | Todo, Bookmarks, Notes, Tools, News lists | move the highlight, open |
| `space` | Todo list; switches | check the todo; flip a switch |
| `shift-enter`, `delete` | Bookmarks list | edit; delete (press again or `enter` to confirm, `esc` cancels) |
| `enter`, arrows, `esc` | drop-downs (News category, Todo due date and priority, bookmark form, password length) | open, move, pick, close only the list |
| `cmd-enter` | Todo details, bookmark form, note window, Password Generator | save (Password: a new password) |

The editor and note keys live in `keys.json` (sections `mod:file-editor`, `mod:utility-retro-note-window` and their `> Input` twins). The
Files keys are built into the panel, and so are the panel and window keys (a shared `kbd.js` in each mod).

## What it runs on your Mac

None of the mods send data anywhere by themselves. Programs they start:

| Mod | Runs | Network |
|---|---|---|
| `utility-retro-files` | `cp`, `mv`, `rm`, `osascript` (Trash, Finder clipboard, folder picker), `rsync` and `ssh` to your Herdr machines | only `ssh` to machines you added to Herdr |
| `utility-retro-tabs` | `osascript` for notifications | no |
| `utility-retro-bookmark` | `mkdir` for its data folder; `open`, `pgrep` and the chosen browser's own binary to open a link; reads Chrome's and Brave's `Local State` file for profile names | no (the browser opens the link) |
| `utility-retro-side`, `-menu`, `-new-menu`, `-worktree`, `-machine-add` | `hc`, `git`, `ssh` through Herdr, as Herdr's own mods do | to your machines only |
| `agent-usage` | `node` with its own `collect.mjs`, which reads the agents' local session files; `kiro-cli chat --no-interactive /usage` at most every 10 minutes | the agent CLIs talk to their own services |
| `file-editor` | `sh`, `git`, `find`; `pdfinfo`/`pdftoppm`, `soffice`, `python3`, `sips` for previews, in its own cache folder; `sops` for sops files (plain text goes through a private 0700 temp folder, removed afterwards) | no |
| `skillsgate` | `sh` scripts on each machine (scan skill folders, link, unlink, remove, `git clone` to install); `skillspector scan` for Check skill | `skills.sh` search, `raw.githubusercontent.com`, and the `git clone` of a skill you install or check |
| `git-panel`, `git-diff` | `git`; `gh`/`glab` when you open pull requests; `claude`/`codex`/`copilot`/`kiro-cli` only when you ask for a commit message (they get the staged diff) | `git push`/`pull`/`fetch` and those CLIs |
| `utility-retro-news` | nothing (`fetch()` inside Herdr; links open in your browser) | the feeds in `sources.js`, feeds you add, and the article pages you open |
| `utility-retro-note`, `-note-window` | `mkdir`, `find` and `stat` in `~/herdr-utility-retro/notes`, `mv` to rename a note, `osascript` to move one to the Trash, `open` for links you click | no |
| `utility-retro-todo` | `mkdir` for its data folder | no |
| `utility-retro-tool-text-comparer` | the system file picker; reads only the file you pick | no |
| `utility-retro-tool-text-analyzer` | the system file picker (reads only the file you pick); `osascript` for the save dialog, then writes only the file you name | no |
| `utility-retro-clock`, `-tools`, `-tool-base64`, `-tool-password`, `-sheet-pane`, `-toast` | nothing | no |

## Your data

Everything the panels save is in one folder, `~/herdr-utility-retro/`:

```
~/herdr-utility-retro/
├── todo.json        Todo list
├── bookmarks.json   Bookmarks, categories and browser profiles
└── notes/           one Markdown file per note, "YYYY-MM-DD Title.md"
```

The JSON files are indented and safe to edit by hand; an open panel reloads within a second. If a
file stops being valid JSON, the panel warns and does not save until it is fixed. Back up or sync
this folder to keep your data. Data saved by an earlier version (Herdr's `localStorage` and
`~/Notes`) is moved here the first time the panel opens; notes in `~/Notes` must be moved by hand.

## Limits

- **Hard-coded layout:** sizes are fixed (sidebar 268 px, clock 76 px, usage 30 px (one line; more rows when needed), side panel 374 px).
  Drag dividers to change them; Herdr remembers what you drag.
- **No Herdr updates:** the copied Herdr mods keep their 0.1.21 behavior. New features of Herdr's sidebar,
  tab bar, pane header, menus and toast do not reach them until this repo is updated.
- **Upstream updates:** `agent-usage`, `file-editor`, `git-panel` and `git-diff` are copies of
  [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) with local changes (Kiro support,
  square corners). Installing a newer upstream copy over them removes those changes.
- **Overlays Herdr opens itself:** prompts and menus that Herdr opens for its own commands keep Herdr's
  rounded look.
- **Files between machines:** copies go only between this Mac and one other machine, not from one remote
  machine to another. Delete on a remote machine is permanent (`rm -rf`, after a confirm).

## Update

To update, pull the repo and run the installer again. It replaces only what changed and keeps your
`personal.js` files:

```sh
cd utility-retro && git pull && ./install.sh
```

For the owner of the repo: `./sync.sh` copies the live setup from `~/.config/herdr-app` into the repo,
sets the personal switches to their public defaults and refuses to finish if it finds private paths,
machine names or tokens. Review `git diff`, then commit and push.

### Personal switches

`mods/utility-retro-tabs/personal.js` and `mods/utility-retro-side/personal.js` hold switches that the
repo ships off:

```js
export const personal = { gemini: false, notifier: false };  // tab bar
export const personal = { localName: "This computer" };      // sidebar
```

- `gemini`: a tab-bar button that opens the Gemini desktop app.
- `notifier`: send notifications through your own `~/Applications/HerdrNotifier.app` (a click focuses
  the agent) instead of `osascript`.
- `localName`: what the sidebar calls this computer.

`install.sh` never overwrites a `personal.js` you already have.

## Uninstall

```sh
cd utility-retro && ./uninstall.sh
```

`uninstall.sh` does the following:

- Switches to Herdr's `main` layout.
- Removes only the files `install.sh` added, and puts back anything it replaced.
- Removes only the keys and settings it added.

Saved data in `~/herdr-utility-retro/` stays.

Removing it by hand: delete `layouts/utility-retro.*`, `themes/utility-retro.json`, the `mods/` folders
listed in `manifest.txt`, and this repo's keys from `keys.json`.

## License and credits

Apache License 2.0, Copyright 2026 Lukmanul Hakim. See [LICENSE](LICENSE) and [NOTICE](NOTICE).

- Modified copies of [Herdr](https://herdr.dev)'s mods (Apache-2.0).
- `agent-usage`, `file-editor`, `editor-links`, `git-panel`, `git-diff` from
  [Herdr Power Tools](https://github.com/stefanoginella/herdr-powertools) by Stefano Ginella (Apache-2.0).
- File icons from [Material Icon Theme](https://github.com/material-extensions/vscode-material-icon-theme)
  (MIT, `mods/utility-retro-files/mi/`).
- [Space Mono](https://github.com/googlefonts/spacemono) (SIL Open Font License 1.1, `fonts/OFL.txt`).

Each folder that came from another project has a `NOTICE` file that says what changed.
