// One JSON file in ~/herdr-utility-retro, readable and editable by hand.
// The first load moves the old localStorage copy over, once. A file that does not parse
// is never overwritten: saves stop until it is fixed, and the panel reloads when it changes.
import { exec, home, readTextFile, writeTextFile, watchFolder, checking } from "herdr";

export const dataDir = () => `${home()}/herdr-utility-retro`;

export class JsonFile {
  constructor(name, legacyKey) {
    this.dir = dataDir();
    this.path = `${this.dir}/${name}`;
    this.legacyKey = legacyKey;
    this.snapshot = null; // the text this copy last read or wrote
    this.broken = false;
    this.queue = Promise.resolve();
  }

  // Returns the stored value, or undefined when there is none yet.
  async load() {
    const text = await readTextFile(this.path).catch(() => null);
    if (text != null) {
      this.snapshot = text;
      try { const v = JSON.parse(text); this.broken = false; return v; }
      catch { this.broken = true; throw new Error(`${this.path} is not valid JSON; changes are not saved until it is fixed.`); }
    }
    const raw = localStorage.getItem(this.legacyKey);
    if (raw == null) return undefined;
    try { const v = JSON.parse(raw); this.migrating = true; return v; } catch { return undefined; }
  }

  save(value) {
    if (checking() || this.broken) return this.queue;
    const text = JSON.stringify(value, null, 2) + "\n";
    this.queue = this.queue.then(async () => {
      await exec("/bin/mkdir", ["-p", this.dir]);
      try { await writeTextFile(this.path, text, this.snapshot); }
      catch {
        // Changed on disk since we read it: this panel is the only writer, so its copy wins.
        const now = await readTextFile(this.path).catch(() => null);
        await writeTextFile(this.path, text, now);
      }
      this.snapshot = text;
      if (this.migrating) { localStorage.removeItem(this.legacyKey); this.migrating = false; }
    }).catch(() => {});
    return this.queue;
  }

  // Calls onChange(value) when the file is changed by something else (a hand edit).
  follow(cx, onChange, isClosed) {
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) {
        this.watch = watchFolder(this.dir);
        let paths = null;
        try { paths = await this.watch; } catch { await new Promise(r => cx.timer.after(5000, r)); }
        if (isClosed()) return;
        // The folder also holds notes/ and the other panel's file: skip batches that don't touch ours.
        // A batch naming the folder itself means "anything may have changed".
        if (paths?.length && !paths.some(p => p === this.path || p === this.dir || p === this.dir + "/")) continue;
        await new Promise(r => cx.timer.after(250, r));
        await this.queue;
        const text = await readTextFile(this.path).catch(() => null);
        if (text == null || text === this.snapshot) continue;
        try { const v = await this.load(); onChange(v, null); } catch (e) { onChange(undefined, e); }
        cx.notify();
      }
    });
  }

  stop() { this.watch?.cancel(); }
}
