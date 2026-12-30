// Which sources are on: the built-in ones plus the person's own feeds (pure).
// Stored in shared("utility-retro-news.config") as { disabled: [sourceId], custom: [{ id, name, url, category }] }
// so the panel redraws as soon as the sources dialog changes it.
import { CATEGORIES, SOURCES, ALL } from "./sources.js";
import { isWebUrl, hash, squash } from "./text.js";

export const CONFIG_KEY = "utility-retro-news.config";
export const MAX_CUSTOM = 30;
export const NAME_MAX = 24;
export const CATEGORY_MAX = 20;

const BUILTIN_IDS = new Set(SOURCES.map(s => s.id));

/** A clean config from whatever is stored (missing, old or hand-edited). */
export function normalize(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const custom = [];
  const urls = new Set(SOURCES.map(s => urlKey(s.url)));
  for (const c of Array.isArray(r.custom) ? r.custom : []) {
    if (!c || typeof c !== "object") continue;
    const url = typeof c.url === "string" ? c.url.trim() : "";
    const name = squash(String(c.name ?? "")).slice(0, NAME_MAX);
    const category = squash(String(c.category ?? "")).slice(0, CATEGORY_MAX);
    if (!/^https:\/\//i.test(url) || !isWebUrl(url) || !name || !category || urls.has(urlKey(url))) continue;
    urls.add(urlKey(url));
    custom.push({ id: typeof c.id === "string" && c.id.startsWith("u-") ? c.id : `u-${hash(url)}`, name, url, category });
    if (custom.length >= MAX_CUSTOM) break;
  }
  const ids = new Set([...BUILTIN_IDS, ...custom.map(c => c.id)]);
  const disabled = [...new Set((Array.isArray(r.disabled) ? r.disabled : []).filter(id => typeof id === "string" && ids.has(id)))];
  return { disabled, custom };
}

/** Compares feed URLs loosely: scheme, "www." and a trailing slash don't make a different feed. */
export function urlKey(u) {
  return String(u ?? "").trim().replace(/^https?:\/\//i, "").replace(/^www\./i, "").replace(/\/+$/, "").replace(/^([^/]+)/, h => h.toLowerCase());
}

/** The category id for a typed name: a built-in one when the name matches it, else "c-<slug>". */
export function categoryId(name) {
  const n = squash(name).toLowerCase();
  const builtin = CATEGORIES.find(c => c.id !== ALL && (c.label.toLowerCase() === n || c.id === n));
  if (builtin) return builtin.id;
  const slug = n.replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return `c-${slug || hash(n)}`;
}

/** The person's feeds as sources. */
export function customSources(config) {
  return config.custom.map(c => ({
    id: c.id, name: c.name, label: c.name.length > 14 ? `${c.name.slice(0, 13)}…` : c.name,
    lang: "", url: c.url, categories: [categoryId(c.category)], custom: true, categoryName: c.category,
  }));
}

export const allSources = config => [...SOURCES, ...customSources(config)];

export function activeSources(config) {
  const off = new Set(config.disabled);
  return allSources(config).filter(s => !off.has(s.id));
}

/** Every category a source can be filed under: the built-in ones, then the person's in the order made. */
export function categoryOptions(config) {
  const out = CATEGORIES.filter(c => c.id !== ALL).map(c => ({ ...c }));
  const have = new Set(out.map(c => c.id));
  for (const c of config.custom) {
    const id = categoryId(c.category);
    if (!have.has(id)) { have.add(id); out.push({ id, label: c.category, custom: true }); }
  }
  return out;
}

/** The chips: "All", then each category that has at least one active source. */
export function categories(config) {
  const active = activeSources(config);
  if (!active.length) return [];
  const used = new Set(active.flatMap(s => s.categories));
  return [CATEGORIES[0], ...categoryOptions(config).filter(c => used.has(c.id))];
}

/** Checks a new feed's fields (not the network). Returns { error } or { source }. */
export function validateSource(input, config) {
  const url = String(input?.url ?? "").trim();
  const name = squash(String(input?.name ?? ""));
  const category = squash(String(input?.category ?? ""));
  if (!url) return { error: "Enter the feed URL" };
  if (!/^https:\/\//i.test(url)) return { error: "The URL must start with https://" };
  if (!isWebUrl(url)) return { error: "Not a valid URL" };
  if (allSources(config).some(s => urlKey(s.url) === urlKey(url))) return { error: "This source is already added" };
  if (!name) return { error: "Enter a name" };
  if (name.length > NAME_MAX) return { error: `Name: ${NAME_MAX} characters at most` };
  if (!category) return { error: "Pick or enter a category" };
  if (category.length > CATEGORY_MAX) return { error: `Category: ${CATEGORY_MAX} characters at most` };
  if (category.toLowerCase() === CATEGORIES[0].label.toLowerCase()) return { error: "That category name is taken" };
  if (config.custom.length >= MAX_CUSTOM) return { error: `${MAX_CUSTOM} of your own sources at most` };
  // Use the built-in spelling when the name is a built-in category typed differently ("technology", or the old "teknologi").
  const builtin = CATEGORIES.find(c => c.id === categoryId(category));
  return { source: { id: `u-${hash(url)}`, name, url, category: builtin ? builtin.label : category } };
}

export const addSource = (config, source) => ({ ...config, custom: [...config.custom, source] });

export const removeSource = (config, id) => ({
  disabled: config.disabled.filter(d => d !== id),
  custom: config.custom.filter(c => c.id !== id),
});

export function toggleSource(config, id, on) {
  const disabled = config.disabled.filter(d => d !== id);
  if (!on) disabled.push(id);
  return { ...config, disabled };
}

/** A short string that changes when the set of active sources changes (for cheap comparisons). */
export const signature = config => activeSources(config).map(s => `${s.id}=${s.url}`).join("|");
