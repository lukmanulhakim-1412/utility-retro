// The checks that are running or finished, kept at module level (not in a dialog), so a dialog that is dismissed
// by accident does not lose them. Copies of one build share module state (host.js), but a dialog's running tasks
// end with it (verified: the exec that was waiting never answers). So a dismissed dialog marks its job as
// abandoned, opens itself again, and the new dialog picks the job up: a static check starts again (it is cheap),
// a deep one is reported as interrupted (it uses the Claude quota) and can be run again. A notification tells the
// result if no dialog is open when a check ends.
//
// A job's state: { status: "idle"|"running"|"done"|"error", result, error, kind,
//                  deep: { status: "idle"|"running"|"done"|"error", error }, at, run, params, orphaned }

import { notify } from "herdr";
import { SAFE, mergeDeep } from "./check.js";
import { errorText, machine } from "./host.js";

const IDLE = Object.freeze({ status: "idle", result: null, error: null, kind: null, deep: { status: "idle", error: null }, at: 0 });
const KEEP_MS = 30 * 60 * 1000; // a finished report is shown again for half an hour, then forgotten

const store = new Map();
const open = new Map(); // key -> how many dialogs show it
let rev = 0;
let runSeq = 0;

export const jobKey = (source, skillId) => `${source}\u0001${skillId}`;
export const jobRev = () => rev;
export const isRunning = (s) => s.status === "running" || s.deep.status === "running";

export function jobState(key) {
  const s = store.get(key);
  if (!s) return IDLE;
  if (!isRunning(s) && Date.now() - s.at > KEEP_MS) {
    store.delete(key);
    return IDLE;
  }
  return s;
}

function put(key, state) {
  store.set(key, { ...state, at: Date.now() });
  rev += 1;
}

// Writes only while the run that asks is still the job's current one.
const current = (key, run) => store.get(key)?.run === run;
const putIf = (key, run, state) => {
  if (current(key, run)) put(key, { ...state, run, params: store.get(key).params });
};

// Back to the choices (Check / Deep check). Does nothing while a check runs.
export function resetJob(key) {
  if (isRunning(jobState(key))) return;
  store.delete(key);
  rev += 1;
}

// A dialog tells which skill it shows; the returned function says it is gone.
export function watchJob(key) {
  open.set(key, (open.get(key) ?? 0) + 1);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (open.get(key) ?? 1) - 1;
    if (n > 0) open.set(key, n);
    else open.delete(key);
  };
}

function finish(key, p) {
  if (open.get(key) > 0) return; // a dialog is showing it
  const s = store.get(key);
  if (!s) return;
  const name = p.name || p.skillId;
  if (s.status === "error") {
    notify({ title: `Check failed: ${name}`, body: s.error, level: "error" });
    return;
  }
  const v = s.result.verdict;
  notify({
    title: `Check finished: ${name} is ${v}`,
    body: "Open the skill in SkillsGate Discover to read the report.",
    level: v === SAFE ? "success" : "warning",
    timeout: 20000,
  });
}

async function runCheck(source, skillId, deep) {
  try {
    return await machine.check({ source, skillId, deep });
  } catch (error) {
    return { ok: false, kind: "error", error: errorText(error) };
  }
}

// The deep part: the model reads the skill too; the static result is kept and gets the deep reasons added.
async function runDeep(key, p, run) {
  const base = jobState(key);
  if (base.status !== "done" || !current(key, run)) return;
  putIf(key, run, { ...base, deep: { status: "running", error: null } });
  const r = await runCheck(p.source, p.skillId, true);
  if (!current(key, run)) return; // abandoned meanwhile
  const now = jobState(key);
  if (r.ok) putIf(key, run, { ...now, result: mergeDeep(base.result, r.result), deep: { status: "done", error: null } });
  else putIf(key, run, { ...now, deep: { status: "error", error: r.error } });
  finish(key, p);
}

// Starts a check (static, then the deep part when `deep`). `p`: { source, skillId, name, deep }. Not awaited.
export function startJob(key, p) {
  if (isRunning(jobState(key)) && !store.get(key)?.orphaned) return;
  const run = ++runSeq;
  put(key, { ...IDLE, status: "running", run, params: p });
  (async () => {
    const r = await runCheck(p.source, p.skillId, false);
    if (!current(key, run)) return; // abandoned meanwhile
    if (!r.ok) {
      putIf(key, run, { ...IDLE, status: "error", error: r.error, kind: r.kind });
      finish(key, p);
      return;
    }
    putIf(key, run, { ...IDLE, status: "done", result: r.result });
    if (p.deep) await runDeep(key, p, run);
    else finish(key, p);
  })();
}

// The deep part alone, on a finished static check. Not awaited.
export function startDeepOnly(key, p) {
  const s = jobState(key);
  if (isRunning(s) || s.status !== "done") return;
  const run = ++runSeq;
  put(key, { ...s, run, params: p });
  runDeep(key, p, run);
}

// The dialog that ran a job is going away while it runs: nothing will answer for it any more.
export function abandonJob(key) {
  const s = store.get(key);
  if (!s) return;
  if (s.status === "running") {
    put(key, { ...s, orphaned: true });
  } else if (s.deep.status === "running") {
    put(key, {
      ...s,
      run: ++runSeq,
      deep: { status: "error", error: "The deep check was interrupted because the window closed. Run it again." },
    });
  }
}

// A new dialog for a skill whose job was abandoned: a static check starts again.
export function resumeJob(key) {
  const s = store.get(key);
  if (s?.orphaned && s.status === "running") startJob(key, s.params);
}
