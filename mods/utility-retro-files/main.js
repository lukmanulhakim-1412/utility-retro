import { R, overlay } from "./style.js";
// A lazy file browser for the focused pane's folder, with bounded read-only previews.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, readTextFile, watchFolder, theme, settings, window, props,
  notify, openOverlay, shared, setShared, run, home, appHome, layout } from "herdr";
import * as ops from "./ops.js";
import ICONS from "./icon-map.js";

/** Material Icon Theme icon for a file or folder name, as VS Code picks it. */
function iconFor(name, dir, open) {
  const n = name.toLowerCase();
  if (dir) return (open ? ICONS.foldersOpen[n] : ICONS.folders[n]) ?? (open ? ICONS.folderOpen : ICONS.folder);
  if (ICONS.names[n]) return ICONS.names[n];
  for (let i = n.indexOf("."); i >= 0; i = n.indexOf(".", i + 1)) {
    const hit = ICONS.exts[n.slice(i + 1)];
    if (hit) return hit;
  }
  return ICONS.file;
}

// Explorer: the clipboard is shared by every Files panel in this VM.
const CLIP = Symbol.for("utility-retro-files.clipboard");
const clip = () => globalThis[CLIP] ?? null;
const setClip = value => { globalThis[CLIP] = value; };

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

// The last terminal folder seen per tab: a mod pane (file-editor, git-diff) has no folder of its own,
// so focusing one keeps the Files panel where it was instead of jumping to the space's first folder.
const lastByTab = new Map();
function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  const own = pane?.cwd || (pane?.mod ? null : f?.cwd);
  if (own && f?.tab) { lastByTab.set(f.tab, { cwd: own, on }); return { cwd: own, on, space: space?.id }; }
  const kept = f?.tab ? lastByTab.get(f.tab) : null;
  if (kept) return { cwd: kept.cwd, on: kept.on, space: space?.id };
  const sibling = f?.tab ? panes().find(p => p.tab === f.tab && p.terminal && p.cwd) : null;
  return { cwd: sibling?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const key = () => JSON.stringify(location());
const under = (root, path) => `${root.endsWith("/") ? root : root + "/"}${path}`;
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows" && !settings()?.wsl) return windowsDirectory();
  // Folders first, then files: the 500-entry cap then drops files, never a folder ahead of them.
  const script = 'n=0; for pass in d f; do for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; [ "$kind" = "$pass" ] || continue; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break 2; done; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map();
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {};
    this.id = Math.random().toString(36).slice(2);
    this.handle = cx.focus_handle();
    this.sel = new Set(); this.anchor = null; this.cursor = null; this.visible = []; this.replies = new Map();
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
    cx.timer.every(150, cx => { this.takeReply(); this.answerEditor(cx); });
  }

  /** Whether this panel is on screen: its block, every stack on the way shows it, and nothing above is hidden.
   *  A panel that is not shown skips the 10 s poll and lists again as soon as it shows. */
  shown() {
    const walk = node => {
      if (!node || node.hidden) return false;
      if (node.content?.mod === "utility-retro-files") return true;
      const kids = node.children ?? [];
      if (node.type === "stack") {
        const active = kids.find(k => k.id === node.active) ?? kids[0];
        return walk(active);
      }
      return kids.some(walk);
    };
    try { return walk(layout()); } catch { return true; }
  }

  // The editor (file-editor) talks to a Files panel through shared state, as it does to Herdr's `file-explorer`:
  // "file-explorer.folder" asks which folder is shown (for Copy Relative Path), "file-explorer.reveal" asks to
  // show and select a file. Only the copy for the focused tab answers.
  answerEditor(cx) {
    const tab = focused()?.tab, on = this.on ?? null;
    const ask = shared("file-explorer.folder");
    if (ask?.request && !ask.root && ask.tab === tab && this.root) setShared("file-explorer.folder", { ...ask, root: this.root, on });
    const reveal = shared("file-explorer.reveal");
    if (!reveal?.at || reveal.at === this.revealedAt || reveal.tab !== tab) return;
    this.revealedAt = reveal.at;
    if ((reveal.on ?? null) !== on || !this.root) return;
    const prefix = this.root.endsWith("/") ? this.root : this.root + "/";
    if (!reveal.path?.startsWith(prefix)) return notify({ title: "Files", body: "That file is outside the folder Files shows", timeout: 3000 });
    const rel = reveal.path.slice(prefix.length), parts = rel.split("/");
    for (let i = 1; i < parts.length; i++) this.toggleOpen(parts.slice(0, i).join("/"), cx);
    this.sel = new Set([rel]); this.anchor = rel; this.cursor = rel;
    cx.notify();
  }

  // ---- Explorer: selection, dialogs, file operations -------------------------------------

  abs(path) { return path ? under(this.root, path) : this.root; }
  rel(abs) { return abs === this.root ? "" : abs.startsWith(this.root + "/") ? abs.slice(this.root.length + 1) : abs; }
  parentOf(path) { const i = path.lastIndexOf("/"); return i < 0 ? "" : path.slice(0, i); }
  isDir(path) {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return Boolean(this.entries.get(this.parentOf(path))?.find(e => e.name === name)?.dir);
  }

  /** Answers from the dialog and menu mods arrive through shared state. */
  takeReply() {
    const r = shared("utility-retro-files.reply");
    if (!r || r.owner !== this.id) return;
    setShared("utility-retro-files.reply", null);
    const done = this.replies.get(r.token);
    this.replies.delete(r.token);
    done?.(r.result);
  }

  ask(mod, props, size, kind = "dialog") {
    const token = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise(resolve => {
      this.replies.set(token, resolve);
      openOverlay(overlay({ mod, props: { ...props, owner: this.id, token }, kind, ...size }));
    });
  }
  dialog(props, height = 190) { return this.ask("utility-retro-files-dialog", props, { width: 440, height }); }

  /** Runs `work` and reports a failure as a notification. */
  go(cx, work) {
    cx.spawn(async cx => {
      try { await work(cx); }
      catch (e) { notify({ title: "Files", body: String(e?.message ?? e), level: "error" }); }
      finally { this.touch(); cx.notify(); }
    });
  }
  /** Lists the folders again soon. */
  touch() { if (this.context) { this.context.dirtyAt = Date.now(); this.context.catchUp = true; this.context.pollAt = 0; } }
  ok(body) { notify({ title: "Files", body, level: "success", timeout: 2500 }); }

  select(path, e, cx) {
    const m = e?.modifiers ?? {};
    if (m.shift && this.anchor !== null) {
      const a = this.visible.indexOf(this.anchor), b = this.visible.indexOf(path);
      if (a >= 0 && b >= 0) this.sel = new Set(this.visible.slice(Math.min(a, b), Math.max(a, b) + 1));
      this.cursor = path;
    } else if (m.platform) {
      const next = new Set(this.sel);
      if (next.has(path)) next.delete(path); else next.add(path);
      this.sel = next; this.anchor = path; this.cursor = path;
    } else {
      this.sel = new Set([path]); this.anchor = path; this.cursor = path;
    }
    cx.notify();
  }

  selected() { return this.visible.filter(p => this.sel.has(p)); }
  /** Folder that new files, pastes and drops go into. */
  targetDir() {
    const list = this.selected();
    if (list.length !== 1) return "";
    return this.isDir(list[0]) ? list[0] : this.parentOf(list[0]);
  }

  open(path, cx) {
    if (this.isDir(path)) return this.toggle(path, cx);
    this.edit(path);
  }

  // Opens the file in the file-editor pane of the current tab (one is split in beside the focused pane
  // if none is there yet), the same request editor-links makes. False when it cannot: the caller previews.
  edit(path) {
    if (/\.(psd|sketch|fig|zip|gz|tgz|bz2|xz|zst|7z|rar|dmg|pkg|iso|exe|dll|so|dylib|a|o|class|jar|wasm|pyc|woff2?|ttf|otf|eot|mp3|mp4|m4a|mov|avi|mkv|webm|wav|flac|ogg|sqlite3?|db)$/i.test(path)) return false;
    const tab = focused()?.tab;
    if (!tab) return false;
    const here = panes().filter(q => q.tab === tab);
    const editor = here.find(q => q.mod === "file-editor");
    const beside = here.find(q => q.pane === focused()?.pane) ?? here.find(q => q.terminal) ?? here[0];
    if (!editor && !beside) return false;
    setShared("file-editor.open", { tab, path: this.abs(path), on: this.on ?? null, at: Date.now(), select: null });
    if (editor) run("pane.focus", { pane: editor.pane });
    else run("pane.split", { pane: beside.pane, direction: "right", mod: "file-editor", props: { tab } });
    return true;
  }

  copyPath(paths, relative, cx) {
    const text = paths.map(p => relative ? (p || ".") : this.abs(p)).join("\n");
    cx.write_to_clipboard(text);
    this.ok(relative ? "Relative path copied" : "Path copied");
  }

  clipCopy(paths, mode, cx) {
    if (!paths.length) return;
    const on = this.on ?? null, abs = paths.map(p => this.abs(p));
    this.go(cx, async () => {
      let forFinder = abs;
      if (on) {
        // Finder can only paste local files: bring a copy of the remote items to a cache folder.
        notify({ title: "Files", body: `Copying from ${on}…`, level: "info", timeout: 2000 });
        const cache = `${home()}/Library/Caches/herdr-explorer-clip`, dir = `${cache}/${Date.now()}`;
        await exec("sh", ["-c", 'mkdir -p "$1" && find "$2" -mindepth 1 -maxdepth 1 -mtime +1 -exec rm -rf {} +', "ops", dir, cache]);
        await ops.transfer({ fromOn: on, toOn: null, srcs: abs, destDir: dir, mode: "copy" });
        forFinder = abs.map(p => `${dir}/${ops.base(p)}`);
      }
      let finderCount = null;
      try { await ops.writeFinderClipboard(forFinder); finderCount = (await ops.readFinderClipboard()).count; } catch { /* internal clipboard still works */ }
      setClip({ on, paths: abs, mode, finderCount });
    });
  }

  paste(cx) {
    this.go(cx, async () => {
      const destOn = this.on ?? null, destDir = this.abs(this.targetDir());
      let source = null;
      let finder = null;
      try { finder = await ops.readFinderClipboard(); } catch { /* no Finder access */ }
      const c = clip();
      if (finder?.paths?.length && (!c || finder.count !== c.finderCount)) source = { on: null, paths: finder.paths, mode: "copy" };
      else if (c) source = c;
      if (!source) { notify({ title: "Files", body: "Nothing to paste", level: "info", timeout: 2000 }); return; }
      await this.importInto({ srcOn: source.on, srcs: source.paths, destDir, mode: source.mode });
      if (source === c && c.mode === "move") setClip(null);
    });
  }

  /** Copies or moves `srcs` (on `srcOn`) into `destDir` on this panel's machine. */
  async importInto({ srcOn, srcs, destDir, mode, destOn = this.on ?? null }) {
    const from = srcOn ?? null;
    if (from && destOn) throw new Error("Copying between two machines is not supported");
    let names;
    if (from === destOn) names = await ops.conflicts(destOn, srcs, destDir);
    else {
      names = [];
      for (const s of srcs) if (await ops.exists(destOn, ops.join(destDir, ops.base(s)))) names.push(ops.base(s));
    }
    let policy = "fail";
    if (names.length) {
      policy = await this.dialog({
        kind: "choice", title: "Name conflict",
        detail: `${names.slice(0, 5).join(", ")}${names.length > 5 ? ` and ${names.length - 5} more` : ""} already exist${names.length === 1 ? "s" : ""} in the destination.`,
        choices: [{ value: "both", label: "Keep both" }, { value: "replace", label: "Replace", primary: true }],
      }, 200);
      if (!policy) return false;
    }
    if (from === destOn) await ops.copyInto(destOn, srcs, destDir, mode, policy);
    else await ops.transfer({ fromOn: from, toOn: destOn, srcs, destDir, mode, policy });
    this.ok(`${mode === "move" ? "Moved" : "Copied"} ${srcs.length} item${srcs.length === 1 ? "" : "s"}`);
    return true;
  }

  drop(paths, destRel, cx) {
    if (!paths?.length) return;
    this.go(cx, () => this.importInto({ srcOn: null, srcs: paths, destDir: this.abs(destRel), mode: "copy" }));
  }

  /** Asks for a folder on this Mac, then copies the selection there (from another machine too). */
  saveTo(cx) {
    const list = this.selected();
    if (!list.length) return;
    const srcs = list.map(p => this.abs(p)), from = this.on ?? null;
    this.go(cx, async () => {
      const r = await exec("osascript", ["-e", 'POSIX path of (choose folder with prompt "Save to…")'], { timeout: 600000 });
      if (r.code !== 0) return; // cancelled
      const destDir = r.stdout.trim().replace(/(.)\/+$/, "$1");
      if (!destDir) return;
      await this.importInto({ srcOn: from, srcs, destDir, mode: "copy", destOn: null });
    });
  }

  newEntry(isDir, cx) {
    const parent = this.targetDir();
    if (parent) this.toggleOpen(parent, cx);
    this.go(cx, async () => {
      const name = await this.dialog({ kind: "prompt", title: isDir ? "New folder" : "New file", confirmLabel: "Create" }, 170);
      if (name === undefined || name === null) return;
      const created = await ops.create(this.on ?? null, this.abs(parent), name, isDir);
      this.sel = new Set([this.rel(created)]); this.anchor = this.rel(created);
    });
  }

  toggleOpen(path, cx) { if (path && !this.folders.has(path)) this.toggle(path, cx); }

  renameSelected(cx) {
    const list = this.selected();
    if (list.length !== 1) return;
    const path = list[0], name = path.slice(path.lastIndexOf("/") + 1);
    this.go(cx, async () => {
      const next = await this.dialog({ kind: "prompt", title: "Rename", value: name, selectStem: !this.isDir(path), confirmLabel: "Rename" }, 170);
      if (typeof next !== "string" || next === name) return;
      const target = await ops.rename(this.on ?? null, this.abs(path), next);
      this.sel = new Set([this.rel(target)]); this.anchor = this.rel(target);
    });
  }

  deleteSelected(cx) {
    const list = this.selected();
    if (!list.length) return;
    const on = this.on ?? null;
    this.go(cx, async () => {
      const shown = list.slice(0, 8).map(p => p.slice(p.lastIndexOf("/") + 1)).join("\n") + (list.length > 8 ? `\n… and ${list.length - 8} more` : "");
      const yes = await this.dialog({
        kind: "confirm", title: list.length === 1 ? "Delete 1 item?" : `Delete ${list.length} items?`,
        detail: `${shown}\n\n${on ? "This permanently deletes them from the machine." : "They will be moved to the Trash."}`,
        confirmLabel: "Delete",
      }, 260);
      if (!yes) return;
      await ops.remove(on, list.map(p => this.abs(p)));
      this.sel = new Set();
    });
  }

  contextMenu(path, e, cx) {
    if (path !== null && !this.sel.has(path)) { this.sel = new Set([path]); this.anchor = path; cx.notify(); }
    const list = this.selected(), single = list.length === 1, local = !this.on, has = list.length > 0;
    const items = [
      { id: "new-file", label: "New File" }, { id: "new-folder", label: "New Folder" }, { separator: true },
      { id: "cut", label: "Cut", shortcut: "⌘X", disabled: !has }, { id: "copy", label: "Copy", shortcut: "⌘C", disabled: !has },
      { id: "paste", label: "Paste", shortcut: "⌘V" }, { separator: true },
      { id: "copy-path", label: "Copy Path", shortcut: "⌥⌘C", disabled: !has }, { id: "copy-rel", label: "Copy Relative Path", shortcut: "⇧⌥⌘C", disabled: !has },
      { id: "save-to", label: "Save to…", disabled: !has },
      { separator: true },
      { id: "rename", label: "Rename", shortcut: "F2", disabled: !single }, { id: "delete", label: "Delete", shortcut: "⌘⌫", disabled: !has },
      ...(local ? [{ separator: true }, { id: "reveal", label: "Reveal in Finder", disabled: !single },
        { id: "nvim", label: "Open in nvim", disabled: !(single && !this.isDir(list[0])) }] : []),
      { id: "terminal", label: "Open in Terminal", disabled: !(single || !has) },
    ];
    const height = 8 + items.reduce((n, i) => n + (i.separator ? 9 : 28), 0);
    const at = e?.position ?? "pointer";
    // Open the popup now, while this event's context is valid; run the choice with a fresh one.
    const answer = this.ask("utility-retro-files-menu", { items }, { width: 240, height, at }, "popup");
    cx.spawn(async cx => {
      const id = await answer;
      if (id) this.menuAction(id, cx);
    });
  }

  menuAction(id, cx) {
    const list = this.selected();
    switch (id) {
      case "new-file": return this.newEntry(false, cx);
      case "new-folder": return this.newEntry(true, cx);
      case "cut": return this.clipCopy(list, "move", cx);
      case "copy": return this.clipCopy(list, "copy", cx);
      case "paste": return this.paste(cx);
      case "copy-path": return this.copyPath(list, false, cx);
      case "copy-rel": return this.copyPath(list, true, cx);
      case "save-to": return this.saveTo(cx);
      case "rename": return this.renameSelected(cx);
      case "delete": return this.deleteSelected(cx);
      case "reveal": return this.go(cx, () => ops.revealInFinder(this.abs(list[0])));
      case "nvim": {
        // A terminal beside the focused pane, started in the file's folder. The path is an argument, never part of a shell string.
        const file = this.abs(list[0]);
        return void run("terminal.open", {
          argv: ["/bin/sh", "-c", 'n=$(command -v nvim || echo /opt/homebrew/bin/nvim); exec "$n" "$1"', "sh", file],
          folder: this.abs(this.parentOf(list[0])), place: "tab",
        });
      }
      case "terminal": {
        const folder = list.length === 1 ? (this.isDir(list[0]) ? this.abs(list[0]) : this.abs(this.parentOf(list[0]))) : this.root;
        return void run("tab.new", { folder });
      }
    }
  }

  onKey(e, cx) {
    const m = e.modifiers, k = e.key.toLowerCase(), list = this.selected();
    const handled = () => { cx.stop_propagation(); return true; };
    if (k === "f2" && !m.platform) { this.renameSelected(cx); return handled(); }
    if (k === "backspace" && m.platform) { this.deleteSelected(cx); return handled(); }
    if (k === "delete" && !m.platform && !m.alt) { this.deleteSelected(cx); return handled(); }
    if (k === "escape") {
      if (clip()?.mode === "move") { setClip(null); cx.notify(); return handled(); }
      if (this.sel.size) { this.sel = new Set(); cx.notify(); return handled(); }
      return false;
    }
    if (k === "enter" && !m.platform && list.length === 1) { this.open(list[0], cx); return handled(); }
    if ((k === "down" || k === "up") && !m.platform && !m.alt) {
      // Shift+arrow moves the end of the range (cursor) and keeps the anchor where the range started.
      const from = this.cursor !== null && this.sel.has(this.cursor) ? this.cursor : this.anchor;
      const i = this.visible.indexOf(from), n = this.visible.length;
      if (!n) return false;
      const next = this.visible[Math.max(0, Math.min(n - 1, i < 0 ? 0 : i + (k === "down" ? 1 : -1)))];
      this.select(next, { modifiers: { shift: m.shift } }, cx);
      return handled();
    }
    if ((k === "right" || k === "left") && !m.platform && !m.alt && !m.shift) {
      // Right: open a closed folder, or step into an open one. Left: close an open folder, or step out to its parent.
      const at = this.cursor !== null && this.sel.has(this.cursor) ? this.cursor : this.anchor;
      if (at === null || !this.visible.includes(at)) return false;
      const dir = this.isDir(at), open = this.folders.has(at);
      if (k === "right" && dir) {
        if (!open) this.toggle(at, cx);
        else {
          const child = this.visible[this.visible.indexOf(at) + 1];
          if (child && child.startsWith(at + "/")) this.select(child, { modifiers: {} }, cx);
        }
      } else if (k === "left") {
        if (dir && open) this.toggle(at, cx);
        else {
          const parent = this.parentOf(at);
          if (parent && this.visible.includes(parent)) this.select(parent, { modifiers: {} }, cx);
        }
      }
      cx.notify();
      return handled();
    }
    if (!m.platform) return false;
    if (k === "c" && m.alt) { this.copyPath(list, m.shift, cx); return handled(); }
    if (m.alt) return false;
    if (k === "c") { this.clipCopy(list, "copy", cx); return handled(); }
    if (k === "x") { this.clipCopy(list, "move", cx); return handled(); }
    if (k === "v") { this.paste(cx); return handled(); }
    if (k === "a") { this.sel = new Set(this.visible); cx.notify(); return handled(); }
    return false;
  }

  // Reads the folders again now, without waiting for the file watcher or the poll.
  reload(cx) {
    const context = this.context;
    if (!context) return;
    context.catchUp = true; context.dirtyAt = Date.now();
    this.refresh(cx);
    cx.notify();
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    const visible = this.shown(), appeared = visible && this.wasShown === false;
    this.wasShown = visible;
    if (appeared) context.catchUp = true;
    if (!visible || !active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  current(context) {
    return this.context === context && key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? under(root, path) : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice().sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)).slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const { cwd, on } = location(), next = key();
    const visiting = next !== this.context?.key;
    if (visiting) {
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders });
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.error = null; this.limited = false;
      this.sel = new Set(); this.anchor = null;
      this.loading = false;
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[under(root, entry.slice(3))] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    const c = clip(), cut = c?.mode === "move" && (c.on ?? null) === (this.on ?? null) ? new Set(c.paths) : null;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[under(this.root, path)];
      const selected = this.sel.has(path), absolute = under(this.root, path);
      this.visible.push(path);
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(R(7)).cursor_pointer()
        .when(selected, el => el.bg(t.selection)).when(!selected, el => el.hover(s => s.bg(t.hover)))
        .when(Boolean(cut?.has(absolute)), el => el.opacity(0.5))
        .drag_paths(selected && this.sel.size > 1 ? [...this.sel].map(p => under(this.root, p)) : [absolute], { on: this.on ?? null })
        .on_mouse_down("left", (e, cx) => {
          this.pressed = true; // lets the drag start; the tree below skips its own press
          this.handle.focus();
          this.select(path, e, cx);
          if (e.click_count === 2 && !e.modifiers.platform && !e.modifiers.shift) this.open(path, cx);
        })
        .on_mouse_down("right", (e, cx) => { cx.stop_propagation(); this.handle.focus(); this.contextMenu(path, e, cx); })
        .when(entry.dir, el => el.on_drop((e, cx) => { cx.stop_propagation(); this.drop(e.paths, path, cx); }))
        .child(entry.dir
          ? div().id(`chev-${path}`).flex_none().on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.handle.focus(); this.toggle(path, cx); })
              .child(svg(`mods/utility-retro-files/chevron-${open ? "down" : "right"}.svg`).size(12).text_color(t.dim))
          : div().w(12).flex_none())
        .child(image(`mods/utility-retro-files/mi/${iconFor(entry.name, entry.dir, open)}.svg`).size(16).flex_none())
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  render(cx) {
    if (key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    this.visible = [];
    const t = theme();
    const bare = props()?.bare === true;
    const rows = this.rows("", 0, [], t);
    return v_flex().id("files").size_full().min_h(0).overflow_hidden().text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => { this.onKey(e, cx); })
      .when(!bare, el => el.rounded(R(10)).bg(t.background).border_1().border_color(t.border))
      .child(h_flex().h(bare ? 32 : 42).flex_none().px(14).gap(8).items_center()
        .when(bare, el => el.text_size(12.5))
        .when(!bare, el => el.border_b(1).border_color(t.border))
        .child((bare ? div().font_medium() : div().font_semibold()).child("Files"))
        .child(div().flex_1().min_w(0).truncate().text_right().text_size(bare ? 12.5 : 12).text_color(t.dim).child(this.root?.split(/[\\/]/).pop() ?? ""))
        .child(div().id("files-refresh").flex_none().size(22).flex().items_center().justify_center().cursor_pointer().rounded(R(5))
          .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip("Refresh")
          .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => this.reload(cx))
          .child(svg("mods/utility-retro-files/refresh-cw.svg").size(14))))
      .child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(rows)
        .on_mouse_down("left", (_e, cx) => {
          this.handle.focus();
          if (this.pressed) { this.pressed = false; return; }
          if (this.sel.size) { this.sel = new Set(); cx.notify(); }
        })
        .on_mouse_down("right", (e, cx) => { this.handle.focus(); this.sel = new Set(); this.contextMenu(null, e, cx); })
        .on_drop((e, cx) => this.drop(e.paths, "", cx))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total"))));
  }
}
