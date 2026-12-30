# Utility Retro

A dark, square Herdr layout for working with coding agents on a Mac. On the left, one sidebar
tree shows the spaces and their agents, and below it a chartreuse seven-segment clock and an AI usage
meter. On the right, the terminals sit on a charcoal card with a hard two-step shadow, under a tab bar
with icon buttons for the Files, Git, Todo, Bookmarks, Notes, Tools, News and SkillsGate panels. Those panels open on a second shadowed
card. Nothing is rounded and nothing blurs.

![Utility Retro](preview.png)

## What you see

Left to right, top to bottom. The whole window is warm charcoal: desk and sidebar `#0f0e0d`, panels
and terminals `#181715`, text `#ece8d8`, borders `#7d7a6c`, accent `#e4f23a`, selected rows
`#34371a`. UI text is Space Mono at the mods' own sizes (11 to 14 px). Terminals use JetBrains Mono 14,
weight 500, with 6 px vertical and 18 px horizontal padding. The system title bar is hidden.

- **Sidebar**, 268 px wide (44 to 480, folds to a rail):
  - **Top** (46 px): the macOS window buttons on the left, the sidebar button, and a "Search or run" field
    that opens the palette.
  - **Spaces** (fills the rest): a "Spaces N" heading with "+", then groups per machine. A machine row
    shows a monitor icon for this computer or a server icon for others, the name, "+" and a green dot
    when connected.
    - Each space is one 26 px row with a colored 18 px square holding its first letter, its name, the
      git branch when it is not main/master, ahead/behind counts, and a chevron when it has agents.
    - The selected space has `#34371a` behind it and a 3 px accent bar on its left edge.
    - Agents hang under their space on tree lines (1.5 px, border color, with a 5 px elbow): the program
      icon, the title, the age (`<1m`, `3m`, `1h`) and a status mark. Helpers (sub-agents) hang one
      level deeper.
  - **Clock** (76 px): four seven-segment digits, 22×36 px with 3 px segments in the accent color.
    Unlit segments are drawn at 25% of the border color, and a blank leading digit is an unlit 8. A
    blinking colon sits between hours and minutes. To the right, AM/PM (12 px) sits over two small
    14×18 px seconds digits. Under them, the date reads "Tue, 29 Dec 2026". The tooltip shows the full
    local time.
  - **Agent usage** (30 px): one line with up to three agents, each its icon, percent and a 3 px bar, then
    the refresh button; the forecast ("both will last") and each agent's reading are the tooltip. More
    agents, a sign-in or a narrow sidebar fall back to one row per agent (62 px or more).
  - **Footer** (32 px): a settings gear on the right. With the Clock option on Small, the left side
    shows "06:38 AM" in the accent color and "Wed 30 Dec" in `dim`, redrawn once a minute.
  - The Spaces heading has a machine button (monitor or server icon, opens the machine picker) next to "+".
  - A machine header's "+" (new space there) only shows while the pointer is on that header.
- **Tab bar** (46 px):
  - Tabs are square with a 1 px border, a program icon and a name. The active tab has an accent border
    and a hard shadow of two 3 px steps (`#a8b520`, then `#5c6412`) down and right.
  - The close button is an 18 px bordered square that only shows while the pointer is on the active tab
    (its slot stays, so the tab never changes width). It is `border`/`muted` and turns brick red
    (`#9c4a3c55`, icon `#e0917f`) when hovered. "+" is a 24 px bordered square.
  - On the right are icon buttons for Files, Changes, Todo, Bookmarks, Notes, Tools, News and SkillsGate. The open panel's button stays an icon
    and has a 2 px accent border and the same hard shadow.
  - The active tab's name may use up to 420 px of free room before it is cut (other tabs 170 px).
- **Main card**: the active tab's panes on `background`, each with a 2 px border.
  - The focused pane has a 2 px accent border, even when it is alone.
  - The other panes fade under a 0.3 veil. Panes are 2 px apart.
  - Each pane has a 32 px header (folder, branch, split and zoom buttons) painted with the program's
    background.
  - The card has the two-step hard shadow, built from layout rows and columns (3 px `#a8b520`, then 3 px
    `#5c6412`).
- **Side panel** (374 px incl. shadow, 280 to 900, hidden until a panel button is clicked): a stack of
  Files, Changes (Git panel), Todo, Bookmarks, Notes, Tools, News and SkillsGate inside a 2 px border, with the same hard shadow in grey (`#4a473e`, then `#2e2c27`). Each panel
  is bare (no own frame).

When the sidebar is narrower than 160 px it becomes a rail:
- Spaces show only their letter squares.
- The sidebar toggle and "+" become 26 px bordered squares, stacked.
- The clock stacks hours, a blinking dot pair and minutes (14×24 digits), then AM/PM and "29 Dec", and
  grows its block to 112 px.
- The footer becomes two stacked squares (settings, machine) and grows to 70 px. With the Clock on
  Small, hours over minutes over AM/PM sit above them and the footer grows to 118 px.

## How it behaves

- **Agent states**:
  - **working**: an orange (`#f0a63a`) spinner.
  - **blocked** (needs you): a small "!" badge, with the row tinted blue (`ansi4`, `#6aa7ff`) at 14%
    and a 3 px blue bar on its left, the title bold and the age in blue.
  - **done**: a green (`#5be28a`) square, with the row tinted green the same way. It becomes idle once
    you look at the agent.
  - **failed** (core terminal status `error`): a red "✕" and a red tint (`ansi9`, `#ff8277`).
  - **idle**: a hollow square, muted title.
  - The focused agent keeps the plain selected look.
  - A folded space shows only its most urgent mark and agent count. A blocked agent keeps its space open.
- **Notifications**: when an agent turns done or blocked while the Herdr window is not active, the tab
  bar mod posts "Agent finished" or "Agent needs your input" with the space and tab name, through
  `osascript`.
- **Clicks and keys**:
  - **Sidebar**:
    - Clicking an agent row focuses its pane.
    - The chevron folds a space's agents (kept across restarts).
    - Clicking a helper peeks at it.
    - Right-clicking a space opens a square menu (Rename, New/Open worktree in git folders, Color, Close).
    - The machine button in the Spaces heading (or the rail's bottom square) opens the machine picker popup.
  - **Tab bar**:
    - A panel button toggles its panel, and each space remembers which panel was open.
    - Double-clicking a tab renames it.
    - Right-clicking a tab opens the square terminal menu.
  - **Files**:
    - Click selects, shift-click selects a range, cmd-click toggles a file, and shift+arrows extend the
      selection.
    - F2 renames, cmd-c/x/v copy, cut and paste (Finder's clipboard too), cmd-backspace deletes after a
      confirm (Trash here, `rm -rf` on a remote machine), and opt-cmd-c copies the path.
    - You can drag to move files. Double-click or Enter opens the file in `file-editor`.
    - The header has a Refresh button.
  - **Todo**:
    - "+" adds an item due today 23:59. Clicking an item opens the detail window: title, five deadline
      dropdowns (type to filter, scroll with the wheel), priority None/Low/Medium/High, and notes.
    - The check box marks an item done. Deleting takes two clicks within 3 s.
    - Items are ordered by deadline, then the ones without a deadline, then done items. Overdue items
      are red.
  - **Notes**:
    - The panel lists `~/herdr-utility-retro/notes/*.md` newest edit first (title, first line, "2m ago") under a search box.
    - Clicking a note opens an 880×700 dialog in the middle (the app dims; a click outside saves and closes it). It starts in
      Preview (rendered Markdown, http(s) links open in the browser). Preview/Edit toggle, Save and ✕ sit
      top right; Edit adds a title field, a toolbar of 12 buttons and a Markdown editor.
    - It saves 1 s after the last change, on Save/cmd-s, and before Preview or closing. Changing the title
      renames the file. If the file changed on disk meanwhile, an orange bar offers Reload or Overwrite.
    - The footer shows "Created 29 Dec 2026, 17:55 · Edited 2m ago" (from the file's birth and change
      times) and Delete: the first click turns it into "Delete? Click again" for 3 s, the second moves the
      file to the Trash. "+ New" opens an empty note in Edit; closing it empty leaves no file.
  - **News** (`utility-retro-news`, one mod with three views chosen by `props().view`): header "News" with the age of the
    last update ("7m ago", or "Loading n/N"), "· N failed" in red with the reasons as a tooltip, a refresh and a sliders button; then
    a 30 px full-width category drop-down button ("Category", the chosen name, its row count, ▾; accent border while open) whose list opens over the rows (2 px border, 3 px #5c6412 hard shadow, ● and olive fill on the chosen one, a count per category, 12 rows before it scrolls; a press anywhere else only closes it) for All and each category (National, World, Sports, Technology, Developer, Entertainment, Science, Health, Lifestyle, then your own) that has an active source;
    then text rows: the title in 12.8 px clipped to two 18 px lines, a 16 px source badge and the age ("5m", "3h", "2d").
    Built-in feeds live in `sources.js` (CNN Indonesia nasional/olahraga/teknologi/hiburan/gaya-hidup, ANTARA terkini, CNBC
    Indonesia news, BBC world/sport/science/health, WIRED, The Verge, hnrss front page, dev.to); Health also takes CNN
    Gaya Hidup items from section 255 or with health words. One worker loop fetches with `fetch()`, four at a time, 10 s
    timeout, at most 40 items per feed and 150 rows; stale after 30 minutes (5 after a failure), checked by a 60 s timer.
    The cache sits in the mod's localStorage (active sources only, no HTML or images). The config is shared
    `utility-retro-news.config` = `{ disabled, custom }` so the dialog and the panel agree at once.
    The reader dialog (820 × 680, Retro frame) shows source badge, title 19 px, "author · source · date · N min read",
    an accent "Open in browser" (`cx.open_url`, http/https only), "Copy link" ("Copied" for 1.5 s) and "Comments" for
    HN, then the story in `TextView.markdown(...).raw_html(false)`. The story comes from the feed's own HTML (dev.to) or
    the page: a small HTML tree parser, site rules (BBC `<article>`, CNN/CNBC `.detail-text`, WIRED `.body__inner-container`,
    Verge article-body components, dev.to `#article-body`), else Readability-style paragraph scoring; junk containers
    and lines (ads, Pilihan Redaksi, Baca juga, bylines, sign-offs) are dropped; JSON-LD `articleBody` when the page is thin.
    No story (a BBC video) shows the summary and "The full article is not available here".
    The sources dialog (600 × 620) lists every source per category with a square switch (whole row toggles); your own
    feeds have a trash button that turns into a red "Delete?" for 3 s. "+ Source" shows URL, Name and Category chips with
    "+ New category"; Enter/Tab move on; Save checks https, duplicates, lengths (24/20) and 30 feeds max, then fetches
    and parses the feed ("Checking…"), and shows red errors such as "Not an RSS/Atom feed", "HTTP 404" or "Timeout".
  - **Tools**: a list of DevOps tools (icon, name, one line about it); clicking a row opens that tool's
    dialog. **Base64** (820×540, centered, not draggable; a click outside or Esc closes it): Encode | Decode
    switch, then two equal columns with a title, a character count and Copy ("✓ Copied" for 1.5 s);
    the left one also has Paste and Clear.
    **Text Comparer** (90% × 92% of the window): "Original text" and "Modified text" editors (230 px, line
    numbers) each with icon buttons Paste, Open file (system picker, UTF-8 up to 1 MiB) and Clear; under them
    "Difference" with chips "~N changed", "−N removed", "+N added" (or "Identical") and an expand button that
    hides the editors. The difference is a side-by-side virtual list (20 px rows, line numbers, −/+ signs):
    removed lines tinted red on the left, added green on the right, a removed+added pair on one row with the
    changed words marked stronger; long lines wrap onto more rows. Recomputed 150 ms after typing stops.
    Diff: Myers on lines (`model.js`), word marks by Myers on tokens, over 1500 edits the rest counts as
    replaced, over 20,000 lines per side it refuses.
    **Text Analyzer & Utilities** (80% × 92%): wrapping rows of 28 px square buttons under "Convert line break"
    (LF / CRLF, the chosen one filled), "Convert case" (14 styles) and "Sort lines" (6); then "Text" with
    Show original text | Paste, Open file, Clear | Save, Copy, one editor with line numbers and a footer
    "N chars · N words · N lines · N sentences · N bytes" with LF/CRLF on the right. Case changes work line by
    line (words split at separators and camelCase); the alternating styles restart at each word. The editor
    holds `\n` only; Paste/Open pick CRLF when the text has `\r\n`, and Copy/Save write it. Show original
    text puts the text from before the first button beside the result; typing makes the current text the new
    original. Save uses `osascript` `choose file name`, then `writeTextFile`. Sorting is natural
    (`item9` before `item10`) and written by hand, since Herdr's QuickJS may have no `Intl`.
    **Password Generator** (560 × 470 px): the password in JetBrains Mono 17 in a 54 px box with a
    regenerate button and a 92 px accent Copy button ("Copied" with a check for 1.5 s); under it a 4-step
    strength bar (weak < 50 bits red, fair < 80 orange, strong < 110 and very strong green) with
    "N characters · about N bits". Then a bordered list of 42 px rows: Length (a 76 px button, default 16,
    that opens a 6-column grid of 8–30), Lowercase, Uppercase, Digits, Special (square switches; the whole
    row toggles) and Exclude (a text field, default `il1Lo0O`, plus a switch; typing turns it on). Special
    is `!@#$%^&*()-_=+[]{};:,.<>?/~|` (no quotes, backslash, backtick or space). Every change makes a new
    password with one character from each set still non-empty, then a Fisher–Yates shuffle; indexes use
    `crypto.getRandomValues` with rejection sampling (`model.js`), never `Math.random`. All sets off, or
    every character excluded, shows the reason in red instead of a password.
    The result updates as you type and is read-only. Switching the mode moves the result into the input.
    Bad Base64 turns the result frame red and shows the reason below.
  - **Bookmarks**: a link opens in its chosen browser and profile. The "⋯" button edits or deletes it, and
    the gear edits categories and profiles.
  - **Editor**: cmd-click a path in a terminal, or double-click in Files, to open the file beside the
    terminal. cmd-shift-v toggles the preview, cmd-s saves, and PDFs render page by page.
  - **Agent usage**: cmd-shift-u opens the dashboard window.
- **What moves**:
  - The working spinner spins.
  - The clock ticks on the system second and its colon blinks. It skips redraws while the window is
    hidden.
  - The usage rows refresh every 10 minutes (Kiro's quota is read at most every 10 minutes).

## Built from

- **Layout** `layouts/utility-retro.json`:
  - Root `row` (`chrome`) with:
    - `sidebar` (`column`): `sidebar-top`, `sidebar-lists` › `spaces`, `clock`, `usage-side`,
      `sidebar-footer`.
    - `work` (`column`): `tabs`, `work-body` › `sheet` › `main-card` (tab block `main` and the
      shadow rows/columns `main-card-*`), and `panel` (hidden) › `panel-top` › `panel-body` (stack
      of `files`, `changes`, `todo`, `bookmark`, `note`, `tools`) plus `panel-*` shadow nodes.
  - Root fields: `"theme": "utility-retro"`, `"titlebar": "none"`, `"traffic_lights": [12, 16]`,
    `"terminal_menu": "utility-retro-menu"`, `"toast": "utility-retro-toast"`,
    `"link_handlers": ["editor-links"]`, `"preview": "layouts/utility-retro.svg"`.
  - Options: `sidebar_button`, `space_marks`, `helpers`, `retro_corners` (switch, default on) and
    `clock` (big/small/off; small and off set `clock` hidden, and the footer draws the small clock).
- **Theme** `themes/utility-retro.json`, and **fonts** `fonts/SpaceMono-*.ttf`.
- **Mods and their props**:
  - `utility-retro-side`, with props `{part: "top" | "spaces" | "foot"}`, is a copy of Herdr's `sheet-side`.
    - `agents.js` `bySpace()` groups agents per space.
    - `spaces.js` draws them into the space rows.
    - `tone()`/`lit()` tint rows by state.
    - It calls `setAgentOrder` with the shown order.
  - `utility-retro-tabs` is a copy of `sheet-tabs`. It adds the Todo, Bookmarks and Notes buttons, the icon-only
    panel buttons, and `watchAgents()` (a 2 s timer) for notifications.
  - `utility-retro-sheet-pane` is the pane header.
  - `utility-retro-files`, `-files-menu` and `-files-dialog` are the Files panel (`ops.js` runs
    `cp`/`mv`/`rm`/`rsync`/`osascript` with paths as arguments). They answer each other through
    `shared("utility-retro-files.reply")`.
  - `utility-retro-todo` and `-todo-detail` share the same `model.js` copy. They answer through
    `shared("utility-retro-todo.reply")`.
  - `utility-retro-bookmark`, `-bookmark-form` and `-bookmark-menu` answer through `shared("utility-retro-bookmark.reply")`.
  - `utility-retro-note` (panel) and `utility-retro-note-window` share a copied `model.js` (file names,
    `stat` parsing, search, format helpers returning `{range, insert, select}`), applied with
    `EditorState.set_selected_range` + `replace`. Preview is `TextView.markdown(...).raw_html(false)`.
    Writes use `writeTextFile(path, text, expected)` so a changed file is noticed.
  - `utility-retro-clock` resizes its own block with `layout.resize {id: "clock"}`.
  - `utility-retro-menu`, `-new-menu`, `-toast`, `-worktree` and `-machine-add` are square copies of the
    shipped mods.
  - `agent-usage` takes props `{role: "side"}`.
  - `file-editor`, `editor-links`, `git-panel` and `git-diff` complete the set.
- **Square corners**: every mod calls `R(n)` from its own `style.js`. It returns 0 when
  `layoutOptions().retro_corners === true`, and `n` otherwise.
- **Personal switches**: `personal.js` in `utility-retro-tabs` (`gemini`, `notifier`) and
  `utility-retro-side` (`localName`).
- **Herdr functions used**: `agents`, `terminals`, `spaces`, `panes`, `machines`, `focused`, `layout`,
  `layoutOptions`, `theme`, `window`, `shared`/`setShared`, `openOverlay`/`closeOverlay`, `exec`, `hc`,
  `notify`, `run`.
- **Commands used**: `pane.focus`, `terminal.peek`, `layout.resize`, `layout.toggle`, `mod.open`,
  `tab.*`, `space.*`.
- **Programs run**: `osascript`, `rsync`, `ssh`, `git`, `node`, `open`, `pgrep`, `pdfinfo`/`pdftoppm`,
  `soffice`, `sips`, `python3`, `kiro-cli`, `claude`, `codex`, `copilot`, `gh`, `glab`. See README.md
  for which mod runs what.
- **Art**:
  - Material Icon Theme SVGs in `utility-retro-files/mi/`, drawn with `image()` so they keep their colors.
  - Single-color icons drawn with `svg()`: Todo, Bookmarks and the Gemini button.
  - Kiro is a purple ghost (`#a476ff`).

## Watch out

- **Keyboard in panels and windows** (shared `kbd.js`, one identical copy per mod): Enter and Space on a focused
  element that has `track_focus` already run its `on_click`, so a mod must not handle them again (a switch would flip
  twice). A multi-line `Editor` takes Tab as `input::Indent` in key context `Input`: bind tab/shift-tab to your own
  actions in context `RetroFields > Input` and give the editor's direct wrapper `key_context("RetroFields")`. A second
  `.focus(style)` replaces the first. `is_focused()` right after a focus move still answers for the old element, so
  render again a moment later. Panels need `"focusable": true` and a `nextCommand()` loop that focuses on "focus".
- **macOS only**: the title bar and window-button room, the Trash, Finder clipboard and folder picker,
  `osascript` notifications and `sips` all assume macOS. On Linux or Windows, warn the person before
  installing, and expect the Files panel's file operations, notifications and some previews to fail.
- **Herdr 0.1.21 copies**: the copied Herdr mods follow Herdr 0.1.21's APIs. On another version, run
  `herdr-app check` on each one before switching. If the window breaks, `ctrl-alt-shift-escape` resets
  to `main`.
- **Names must stay together**:
  - The mods open each other by name (`openOverlay({mod: "utility-retro-…"})`) and use
    `mods/utility-retro-…/` asset paths. Renaming one means changing every reference, and
    `shared(...)` reply keys too.
  - The clock's block id must stay `clock`, and the sidebar column's must stay `sidebar`.
- **Hard shadows**: Herdr has only blurred shadows, so the hard shadow is made of layout nodes. Keep
  `main-card-*` and `panel-*` as they are, or the shadow breaks.
- **Overlays**: draw their own square frame (`frame: "none"`). Prompts Herdr opens for its own commands
  stay rounded.
- **Optional programs**:
  - Without `node` the usage widget stays empty.
  - Without Poppler, PDFs show an error in the editor.
  - Kiro rows need `kiro-cli` and `~/.kiro/sessions`. Kiro's cost is an estimate (credits × $0.02).
  - The Kiro quota check runs `kiro-cli chat --no-interactive /usage` from
    `~/.local/state/herdr-usage/kiro-check` and deletes the empty session it leaves.
- **Third-party copies**: `agent-usage`, `file-editor`, `git-panel` and `git-diff` are modified copies of
  Herdr Power Tools. An upstream update copied over them drops the Kiro support and the square corners.
- **Saved data**: everything lives in `~/herdr-utility-retro/` (`todo.json`, `bookmarks.json`, `notes/`).
  `store.js` (one copy in each of the Todo and Bookmarks mods) writes indented JSON with `writeTextFile`,
  follows hand edits with `watchFolder`, refuses to save over a file that does not parse, and on the first
  load moves the old `localStorage` value (`items` / `data`, a JSON string) into the file, then removes it.
- **Windows are dialogs**: every window a mod opens uses `openOverlay` kind `dialog` (centered, not
  draggable, a click outside closes it), never `modal`; save unsaved work in `close()`.
- **Pop-up shadow**: every Retro pop-up opens with `overlay({...})` and draws with `framed()` (both in each mod's
  `style.js`): a 2 px square border plus the panels' stepped hard shadow, 3 px `#a8b520` then 3 px `#5c6412`,
  right and down. `overlay()` adds those 6 px to the size so the content keeps its own.
- **Note dialog, not window**: an overlay of kind `window` moves on any press the mod does not stop, and
  stopping the press on its root breaks drag-selection in a `TextView`. Use kind `dialog`.
- **New mods and stray blocks**: when Herdr first sees a new mod it may add a block for it at the layout
  root (a 320 px column with a random id). Remove it.
- **Keys**: merge `keys.json`, don't replace it. It adds `cmd-shift-u` (global) and the
  `mod:file-editor` and `mod:utility-retro-note-window` sections.

## Done when

- `herdr-app check mods/<name>` passes for each of the 27 mod folders in `manifest.txt`.
- `herdr-app do layout.switch --name utility-retro` shows the layout, and `layouts/layout.error`
  and `keys.error` are empty or absent.
- The sidebar lists every space under its machine, with agents and helpers under their space on tree
  lines. A finished agent's row turns green, and one that needs you turns blue.
- The clock shows the current 12-hour time with seconds and the date, and stacks vertically when the
  sidebar folds to a rail.
- The usage widget shows a row for each installed agent CLI that has a plan (with `node` installed).
  `cmd-shift-u` opens the dashboard.
- Clicking Files, Changes, Todo, Bookmarks and Notes in the tab bar opens each panel on the shadowed side card.
- The Agent Usage dashboard (Cmd-Shift-U) is a square dialog with the same two-step hard shadow (its mod.json overlay
  has `"frame": "none"`; the mod draws the frame).
  Clicking again closes it.
- In Files:
  - Double-clicking a file opens it in the editor beside the terminal.
  - F2 renames it.
  - cmd-backspace asks, then moves it to the Trash.
- A todo added with "+" is due today 23:59 and survives a restart.
- "+ New" in Notes, a title and some text make `~/herdr-utility-retro/notes/<today> <title>.md` within a second; it opens in
  Preview next time, and Delete clicked twice moves it to the Trash.
- Tools > Base64: typing `Halo, dunia!` in Encode shows `SGFsbywgZHVuaWEh`; Decode turns it back, and Copy puts it
  on the clipboard.
- Tools > Text Comparer: `port: 8080` vs `port: 9090` shows one changed row with only `8080`/`9090` marked.
- Tools > Text Analyzer: pasting `userName getHTTPResponse` with CRLF line breaks selects CRLF; snake_case gives `user_name_get_http_response`; Copy puts `
` between lines.
- Tools > Password Generator: length 24 with Special off and Exclude on gives 24 characters from a pool of 55,
  none of `il1Lo0O`; Copy puts exactly that on the clipboard.
- News: the drop-down shows only categories with an active source; Technology lists CNN ID, Verge and WIRED items newest
  first; a CNN ID article opens as Markdown without "ADVERTISEMENT" or "Pilihan Redaksi"; a BBC video falls back to
  its summary. Manage sources > + Source with `https://9to5mac.com/feed/`, a name and a new category adds that category
  to the drop-down; turning a source off removes its items.
- Keyboard: from a terminal, Cmd-Option-Right puts the keyboard in the shown panel and Down moves its highlight (a
  click on the panel's tab-bar button does the same); Cmd-Option-Left goes back. Tab in Text Comparer's Original
  text moves to Modified text without indenting. In Todo details Tab reaches Notes, then Delete; Enter on Priority
  opens its list, Esc closes only the list. Space on a Password switch flips it once.
- Right-clicking a terminal opens the square `utility-retro-menu`, and notifications draw as square toasts.
- Nothing in the window has rounded corners while Square corners is on.
- Clock on Small hides the LCD block and shows "hh:mm AM  Wed 30 Dec" in the footer; Off shows only the gear.
- The active tab's close button and a machine header's "+" appear only on hover.
