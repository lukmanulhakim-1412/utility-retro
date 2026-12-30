// What the panel shows: items of a category from the cached feeds, newest first (pure).
import { ALL } from "./sources.js";

export const TTL_MS = 30 * 60_000;     // a feed older than this is fetched again
export const RETRY_MS = 5 * 60_000;    // a feed whose last fetch failed is tried again sooner
export const LIST_MAX = 150;           // rows shown for one category

// Health articles in a general lifestyle feed: CNN Indonesia files them under section 255 ("Kesehatan"),
// and the words catch the rest.
const HEALTH_WORDS = /\b(sehat|kesehatan|penyakit|dokter|gejala|medis|obat|vaksin|virus|bakteri|infeksi|imun|imunitas|diet|nutrisi|gizi|kalori|jantung|kanker|tumor|diabetes|gula darah|kolesterol|hipertensi|tekanan darah|stroke|ginjal|paru|lambung|pencernaan|usus|liver|asam urat|demam|flu|batuk|pilek|insomnia|tidur|stres|depresi|kecemasan|mental|psikolog|berat badan|obesitas|olahraga|bpjs|rumah sakit|puskesmas|kehamilan|hamil|menstruasi|kulit|alergi|kentut|nyeri|sakit)\b/i;

export function isHealth(item) {
  if (/cnnindonesia\.com\/gaya-hidup\/\d+-255-/.test(item.link ?? "")) return true;
  return HEALTH_WORDS.test(`${item.title} ${item.summary ?? ""}`);
}

const FILTERS = { health: isHealth };

/** Whether `source` contributes to `category`, and with which filter. */
function takes(source, category) {
  if (category === ALL) return { yes: true, filter: null };
  if (!source.categories.includes(category)) return { yes: false };
  return { yes: true, filter: FILTERS[source.filter?.[category]] ?? null };
}

/**
 * Items of `category` from `sources` (the active ones), using `cache[sourceId].items`.
 * Each row gets `source` (id) and `label`. Duplicate links are shown once (first source wins).
 */
export function itemsFor(category, sources, cache, max = LIST_MAX) {
  const rows = [];
  const seen = new Set();
  for (const s of sources) {
    const t = takes(s, category);
    if (!t.yes) continue;
    for (const item of cache[s.id]?.items ?? []) {
      if (seen.has(item.link) || (t.filter && !t.filter(item))) continue;
      seen.add(item.link);
      rows.push({ ...item, source: s.id, label: s.label });
    }
  }
  rows.sort((a, b) => (b.date || 0) - (a.date || 0));
  return rows.length > max ? rows.slice(0, max) : rows;
}

const MONTHS_ID = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** "baru", "5m", "3j", "2h", or a date ("12 Des") for older items; "" without a date. */
export function relative(date, now) {
  if (!date) return "";
  const s = Math.max(0, Math.round((now - date) / 1000));
  if (s < 60) return "baru";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86_400) return `${Math.floor(s / 3600)}j`;
  if (s < 7 * 86_400) return `${Math.floor(s / 86_400)}h`;
  const d = new Date(date);
  return `${d.getDate()} ${MONTHS_ID[d.getMonth()]}`;
}

/** A full date for the reader: "Rab, 30 Des 2026 10.18". */
export function fullDate(date) {
  if (!date) return "";
  const d = new Date(date);
  const day = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"][d.getDay()];
  const p = n => String(n).padStart(2, "0");
  return `${day}, ${d.getDate()} ${MONTHS_ID[d.getMonth()]} ${d.getFullYear()} ${p(d.getHours())}.${p(d.getMinutes())}`;
}

/** True when a source's cache entry is missing or older than the TTL (or RETRY_MS after a failure). */
export function isStale(entry, now, ttl = TTL_MS) {
  if (!entry || !entry.fetchedAt) return true;
  return now - entry.fetchedAt >= (entry.error ? Math.min(ttl, RETRY_MS) : ttl);
}

/** The ids among `sources` that need fetching now (stale first by age). */
export function dueSources(sources, cache, now, ttl = TTL_MS) {
  return sources.filter(s => isStale(cache[s.id], now, ttl))
    .sort((a, b) => (cache[a.id]?.fetchedAt ?? 0) - (cache[b.id]?.fetchedAt ?? 0));
}

/**
 * Merges one fetch result into a cache entry. A failure keeps the old items (so a flaky feed doesn't empty
 * the list) and records the error; `fetchedAt` moves on either way so a dead feed isn't retried every tick.
 */
export function merge(entry, result, now) {
  if (result.error) return { items: entry?.items ?? [], fetchedAt: now, error: result.error, okAt: entry?.okAt ?? 0 };
  return { items: result.items, fetchedAt: now, error: "", okAt: now };
}

/** The newest successful fetch among `sources`, or 0. */
export function lastUpdate(sources, cache) {
  let t = 0;
  for (const s of sources) t = Math.max(t, cache[s.id]?.okAt ?? 0);
  return t;
}

/** Sources whose last fetch failed. */
export function failed(sources, cache) {
  return sources.filter(s => cache[s.id]?.error);
}
