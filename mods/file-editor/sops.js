// Files encrypted with sops (https://getsops.io): shown decrypted, saved encrypted again.
//
// Local files only. Runs the `sops` program through `sh` (exec), no network. The age key is read
// by sops itself from SOPS_AGE_KEY_FILE, which defaults here to ~/.config/sops/age/keys.txt (on
// macOS sops would otherwise look in ~/Library/Application Support). Nothing about the key is
// kept by this mod.
//
// Saving uses `sops edit` with a tiny EDITOR (`cp <plain file> <sops' temp file>`), so the file
// keeps its own recipients and format and sops makes the MAC, exactly as in a terminal. The
// plaintext goes through a private temp folder (mode 0700) that is removed afterwards.
import { readTextFile, writeTextFile } from "herdr";
import { sh } from "./sh.js";

// Herdr can be started from the Dock, without Homebrew on the PATH.
const SETUP = 'PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"; export PATH; '
  + ': "${SOPS_AGE_KEY_FILE:=$HOME/.config/sops/age/keys.txt}"; export SOPS_AGE_KEY_FILE; ';
const LIMIT = 30000;

// Whether `raw` is a sops file: dotenv (`sops_mac=`), JSON (also how sops keeps .pem, .key, .php
// and other binary files) or YAML, each with its `mac`.
export function isSops(raw) {
  if (typeof raw !== "string" || raw.length < 20) return false;
  return /^sops_mac=ENC\[/m.test(raw)
    || (/"sops"\s*:\s*\{/.test(raw) && /"mac"\s*:\s*"ENC\[/.test(raw))
    || (/^sops:\s*$/m.test(raw) && /^\s+mac:\s*ENC\[/m.test(raw));
}

function fail(r, what) {
  const lines = String(r.stderr || r.stdout || "").trim().split("\n").filter(Boolean);
  const e = new Error(lines.at(-1)?.slice(0, 300) || `${what} failed (exit ${r.code})`);
  e.sops = true;
  return e;
}

export async function decrypt(path) {
  const r = await sh(["-c", `${SETUP}exec sops decrypt "$1"`, "sh", path], { timeout: LIMIT });
  if (r.code !== 0) throw fail(r, "sops decrypt");
  return r.stdout;
}

// Encrypts `text` into `path`, keeping what the file already says about keys and format.
export async function encrypt(path, text) {
  const made = await sh(["-c", 'umask 077; mktemp -d "${TMPDIR:-/tmp}/herdr-sops.XXXXXX"'], { timeout: LIMIT });
  const dir = made.stdout.trim();
  if (made.code !== 0 || !dir) throw fail(made, "temp folder");
  try {
    await writeTextFile(`${dir}/plain`, text, null);
    const r = await sh(["-c", `${SETUP}EDITOR="cp $2" exec sops edit "$1"`, "sh", path, `${dir}/plain`], { timeout: LIMIT });
    // 200: sops found nothing changed.
    if (r.code !== 0 && r.code !== 200) throw fail(r, "sops edit");
  } finally {
    await sh(["-c", 'case "$1" in */herdr-sops.*) rm -rf "$1";; esac', "sh", dir], { timeout: LIMIT }).catch(() => {});
  }
}

// The file as the editor shows it: { text, raw, sops }. `raw` is what is on disk.
export async function read(path, on, known) {
  const raw = await readTextFile(path, { on });
  if (raw === null || on || !isSops(raw)) return { text: raw, raw, sops: false };
  // Same bytes as the last decrypt: no need to run sops again.
  if (known && known.raw === raw) return { text: known.text, raw, sops: true };
  return { text: await decrypt(path), raw, sops: true };
}
