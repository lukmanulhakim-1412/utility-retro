// File operations for the Explorer Files panel.
// Every path reaches a shell as a positional argument, never inside a command string.
// `on` is a machine name (null = this Mac). Transfers between the Mac and a machine use
// rsync over ssh, with the machine name as the ssh host alias.
import { exec } from "herdr";

const q = s => `'${String(s).replace(/'/g, `'\\''`)}'`;

export const base = p => p.replace(/\/+$/, "").split("/").pop();
export const dirname = p => { const t = p.replace(/\/+$/, ""); const i = t.lastIndexOf("/"); return i <= 0 ? "/" : t.slice(0, i); };
export const join = (d, n) => (d.endsWith("/") ? d : d + "/") + n;
const trimSlash = p => (p.length > 1 ? p.replace(/\/+$/, "") : p);

export function checkName(name) {
  if (!name || !name.trim()) throw new Error("Name cannot be empty");
  if (name === "." || name === "..") throw new Error("Invalid name");
  if (name.includes("/") || name.includes("\0")) throw new Error("Name cannot contain /");
  return name;
}

/** Lexically checks that `path` is `root` or below it. */
export function within(root, path) {
  const parts = [];
  for (const seg of path.split("/")) {
    if (seg === "" || seg === ".") continue;
    if (seg === "..") parts.pop(); else parts.push(seg);
  }
  const clean = "/" + parts.join("/"), r = trimSlash(root);
  return clean === r || clean.startsWith(r === "/" ? "/" : r + "/");
}

async function sh(on, script, ...args) {
  const r = await exec("sh", ["-c", script, "ops", ...args], { on: on ?? null, timeout: 600000 });
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || `Command failed (${r.code})`).trim());
  return r.stdout;
}

const UNIQ = `uniq() { d=$1; b=$2; if [ ! -e "$d/$b" ] && [ ! -L "$d/$b" ]; then printf '%s' "$b"; return; fi
stem=$b; ext=; if [ "$3" != dir ]; then case $b in ?*.*) stem=\${b%.*}; ext=.\${b##*.};; esac; fi
n=1; while :; do if [ $n = 1 ]; then c="$stem copy$ext"; else c="$stem copy $n$ext"; fi
if [ ! -e "$d/$c" ] && [ ! -L "$d/$c" ]; then printf '%s' "$c"; return; fi; n=$((n+1)); done; };`;

export async function exists(on, path) {
  const r = await exec("sh", ["-c", '[ -e "$1" ] || [ -L "$1" ]', "ops", path], { on: on ?? null });
  return r.code === 0;
}

export async function create(on, dir, name, isDir) {
  checkName(name);
  await sh(on, `p="$1/$2"; if [ -e "$p" ] || [ -L "$p" ]; then echo "\\"$2\\" already exists" >&2; exit 1; fi; if [ "$3" = dir ]; then mkdir -- "$p"; else : > "$p"; fi`,
    trimSlash(dir), name, isDir ? "dir" : "file");
  return join(trimSlash(dir), name);
}

export async function rename(on, path, newName) {
  checkName(newName);
  const target = join(dirname(path), newName);
  if (target === path) return path;
  await sh(on, `if [ -e "$2" ] || [ -L "$2" ]; then echo "\\"$3\\" already exists" >&2; exit 1; fi; mv -- "$1" "$2"`, path, target, newName);
  return target;
}

/** Trash on this Mac (no Finder permission needed), rm -rf on a machine. */
export async function remove(on, paths) {
  if (!on) {
    const script = 'function run(argv){ObjC.import("Foundation");var fm=$.NSFileManager.defaultManager;var bad=[];argv.forEach(function(p){var ok=fm.trashItemAtURLResultingItemURLError($.NSURL.fileURLWithPath(p),null,null);if(!ok)bad.push(p)});if(bad.length)throw new Error("Could not move to Trash: "+bad.join(", "));return "ok"}';
    const r = await exec("osascript", ["-l", "JavaScript", "-e", script, "--", ...paths], { timeout: 120000 });
    if (r.code !== 0) throw new Error((r.stderr || "Could not move to Trash").trim());
    return;
  }
  await sh(on, 'rm -rf -- "$@"', ...paths);
}

/** Names from `srcs` that already exist in `destDir` (excluding the same file). */
export async function conflicts(on, srcs, destDir) {
  const names = srcs.map(base);
  const out = await sh(on, 'd=$1; shift; for s in "$@"; do b=$(basename -- "$s"); t="$d/$b"; if [ -e "$t" ] || [ -L "$t" ]; then [ "$s" -ef "$t" ] && continue; printf "%s\\0" "$b"; fi; done',
    trimSlash(destDir), ...srcs);
  return out.split("\0").filter(Boolean).filter(n => names.includes(n));
}

/** Same-machine copy or move. policy: "replace" | "both" | "fail". */
export async function copyInto(on, srcs, destDir, mode, policy = "fail") {
  await sh(on, `${UNIQ}
mode=$1; policy=$2; dest=$3; shift 3
for s in "$@"; do
  b=$(basename -- "$s"); t="$dest/$b"; p=$policy
  case "$dest/" in "$s"/*) echo "Cannot put \\"$b\\" inside itself" >&2; exit 1;; esac
  kind=file; if [ -d "$s" ] && [ ! -L "$s" ]; then kind=dir; fi
  if [ -e "$t" ] || [ -L "$t" ]; then
    if [ "$s" -ef "$t" ]; then [ "$mode" = move ] && continue; p=both; fi
    case $p in
      both) t="$dest/$(uniq "$dest" "$b" $kind)";;
      replace) rm -rf -- "$t";;
      *) echo "\\"$b\\" already exists" >&2; exit 1;;
    esac
  fi
  if [ "$mode" = move ]; then mv -- "$s" "$t"; else cp -R -- "$s" "$t"; fi
done`, mode, policy, trimSlash(destDir), ...srcs);
}

const hostOf = on => on;

/** Copy or move between this Mac and a machine. One side must be local (null). */
export async function transfer({ fromOn, toOn, srcs, destDir, mode, policy = "fail" }) {
  if ((fromOn ?? null) === (toOn ?? null)) throw new Error("Use copyInto for the same machine");
  if (fromOn && toOn) throw new Error("Copying between two machines is not supported");
  const dest = trimSlash(destDir), remoteSide = fromOn ?? toOn;
  const ssh = ["-e", "ssh -o BatchMode=yes -o ConnectTimeout=10"];
  const rsyncArgs = (src, dst) => ["-a", ...ssh, "--", src, dst];
  for (const s of srcs) {
    const b = base(s);
    const isDir = (await exec("sh", ["-c", '[ -d "$1" ] && [ ! -L "$1" ]', "ops", s], { on: fromOn ?? null })).code === 0;
    let name = b;
    if (await exists(toOn, join(dest, b))) {
      if (policy === "replace") await remove(toOn, [join(dest, b)]);
      else if (policy === "both") name = (await sh(toOn, `${UNIQ} uniq "$1" "$2" "$3"`, dest, b, isDir ? "dir" : "file"));
      else throw new Error(`"${b}" already exists`);
    }
    const target = join(dest, name);
    const spec = (on, p, slash) => (on ? `${hostOf(on)}:${q(p + (slash ? "/" : ""))}` : p + (slash ? "/" : ""));
    const r = await exec("rsync", rsyncArgs(spec(fromOn, s, isDir), spec(toOn, target, isDir)), { timeout: 600000 });
    if (r.code !== 0) throw new Error((r.stderr || `rsync failed (${r.code})`).trim());
  }
  if (mode === "move") await remove(fromOn ?? null, srcs);
  return remoteSide;
}

/** File URLs on the macOS pasteboard: { count, paths }. */
export async function readFinderClipboard() {
  const script = 'function run(){ObjC.import("AppKit");var pb=$.NSPasteboard.generalPasteboard;var opts=$.NSDictionary.dictionaryWithObjectForKey($.NSNumber.numberWithBool(true),"NSPasteboardURLReadingFileURLsOnlyKey");var urls=pb.readObjectsForClassesOptions($.NSArray.arrayWithObject($.NSURL),opts);var out=[];if(urls){for(var i=0;i<urls.count;i++){out.push(ObjC.unwrap(urls.objectAtIndex(i).path))}}return JSON.stringify({count:Number(ObjC.unwrap(pb.changeCount)),paths:out})}';
  const r = await exec("osascript", ["-l", "JavaScript", "-e", script], { timeout: 10000 });
  if (r.code !== 0) throw new Error((r.stderr || "Cannot read the clipboard").trim());
  return JSON.parse(r.stdout.trim());
}

/** Puts file URLs on the macOS pasteboard so Finder can paste them. */
export async function writeFinderClipboard(paths) {
  const script = 'function run(argv){ObjC.import("AppKit");var pb=$.NSPasteboard.generalPasteboard;pb.clearContents;var arr=$.NSMutableArray.alloc.init;argv.forEach(function(p){arr.addObject($.NSURL.fileURLWithPath(p))});return pb.writeObjects(arr)?"ok":"fail"}';
  const r = await exec("osascript", ["-l", "JavaScript", "-e", script, "--", ...paths], { timeout: 10000 });
  if (r.code !== 0 || r.stdout.trim() !== "ok") throw new Error((r.stderr || "Cannot write the clipboard").trim());
}

export async function revealInFinder(path) {
  await exec("open", ["-R", path]);
}
