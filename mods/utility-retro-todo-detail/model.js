// Pure todo logic: no Herdr imports, so it can be tested with `node --test`.

/** Priority labels: low blue, medium yellow, high red. A todo without one has priority null. */
export const PRIORITIES = {
  low: { label: "Low", color: "#3b82f6" },
  medium: { label: "Medium", color: "#eab308" },
  high: { label: "High", color: "#ef4444" },
};

const pad = n => String(n).padStart(2, "0");

/** "YYYY-MM-DD" or "YYYY-MM-DD HH:MM" -> epoch ms (local time), or null when blank. Throws on bad input. */
export function parseDeadline(text) {
  const s = String(text ?? "").trim();
  if (!s) return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?$/.exec(s);
  if (!m) throw new Error("Format: YYYY-MM-DD or YYYY-MM-DD HH:MM");
  const [y, mo, d] = [+m[1], +m[2], +m[3]];
  const h = m[4] === undefined ? null : +m[4], mi = m[5] === undefined ? 0 : +m[5];
  if (h !== null && (h > 23 || mi > 59)) throw new Error("Invalid time");
  const date = new Date(y, mo - 1, d, h ?? 23, h === null ? 59 : mi, 0, 0);
  if (date.getFullYear() !== y || date.getMonth() !== mo - 1 || date.getDate() !== d) throw new Error("Invalid date");
  // A date without a time is due at the end of that day.
  return { at: date.getTime(), timed: h !== null };
}

/** Stored deadline -> text for the input / chip. */
export function formatDeadline(deadline) {
  if (!deadline) return "";
  const d = new Date(deadline.at);
  const day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  return deadline.timed ? `${day} ${pad(d.getHours() % 12 || 12)}:${pad(d.getMinutes())} ${d.getHours() >= 12 ? "PM" : "AM"}` : day;
}

export function isOverdue(todo, now = Date.now()) {
  return !todo.done && !!todo.deadline && todo.deadline.at < now;
}

/** Open items by deadline ascending, open items without a deadline next (oldest first), done items last. */
export function sortTodos(list) {
  const rank = t => (t.done ? 2 : t.deadline ? 0 : 1);
  return [...list].sort((a, b) => {
    const r = rank(a) - rank(b);
    if (r) return r;
    if (rank(a) === 0 && a.deadline.at !== b.deadline.at) return a.deadline.at - b.deadline.at;
    return (a.created ?? 0) - (b.created ?? 0);
  });
}

let counter = 0;
export function newTodo(title, space, now = Date.now()) {
  const clean = String(title ?? "").trim();
  if (!clean) return null;
  // New todos are due today at 23:59.
  const due = new Date(now);
  due.setHours(23, 59, 0, 0);
  return {
    id: `t${now.toString(36)}${(counter++).toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    title: clean, done: false, deadline: { at: due.getTime(), timed: true }, notes: "", priority: null,
    space: space?.id ?? null, spaceName: space?.name ?? "",
    created: now,
  };
}

/** Keeps only well-formed items from parsed storage. */
export function cleanList(raw) {
  if (!Array.isArray(raw)) return [];
  return raw.filter(t => t && typeof t.id === "string" && typeof t.title === "string").map(t => ({
    id: t.id, title: t.title, done: t.done === true,
    deadline: t.deadline && Number.isFinite(t.deadline.at) ? { at: t.deadline.at, timed: t.deadline.timed === true } : null,
    notes: typeof t.notes === "string" ? t.notes : "",
    priority: Object.hasOwn(PRIORITIES, t.priority) ? t.priority : null,
    space: t.space ?? null, spaceName: typeof t.spaceName === "string" ? t.spaceName : "",
    created: Number.isFinite(t.created) ? t.created : 0,
  }));
}
