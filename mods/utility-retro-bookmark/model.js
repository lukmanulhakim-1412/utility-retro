// Tools: pure data helpers (no herdr imports) so they can be tested with node.
// Data: { categories: string[], tools: [{ id, name, url, browser, profile, category }] }
// category "" means none (shown only under All).

export const BROWSERS = {
  default: { label: "Default browser", app: null, profiles: false },
  brave: { label: "Brave", app: "Brave Browser", profiles: "chromium", state: "Library/Application Support/BraveSoftware/Brave-Browser/Local State" },
  chrome: { label: "Chrome", app: "Google Chrome", profiles: "chromium", state: "Library/Application Support/Google/Chrome/Local State" },
  arc: { label: "Arc", app: "Arc", profiles: false },
  safari: { label: "Safari", app: "Safari", profiles: false },
  firefox: { label: "Firefox", app: "Firefox", profiles: "firefox" },
};
export const BROWSER_IDS = Object.keys(BROWSERS);
export const DEFAULT_CATEGORIES = ["Personal", "Work"];

export const SAMPLE_TOOLS = [
  { name: "GitHub", url: "https://github.com", browser: "default", profile: "", category: "Work" },
  { name: "AWS Console", url: "https://console.aws.amazon.com", browser: "default", profile: "", category: "Work" },
  { name: "Gmail", url: "https://mail.google.com", browser: "default", profile: "", category: "Personal" },
];

export const newId = () => `tl-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

// "github.com/x" -> "https://github.com/x". Returns "" when it is not a usable http(s) link.
export function normalizeUrl(input) {
  let s = String(input ?? "").trim();
  if (!s) return "";
  if (!/^[a-z][a-z0-9+.-]*:/i.test(s)) s = `https://${s}`;
  if (!/^https?:\/\/[^\s]+$/i.test(s)) return "";
  try { new URL(s); } catch { return ""; }
  return s;
}

export function domainOf(url) {
  try { return new URL(url).host.replace(/^www\./, ""); } catch { return String(url ?? ""); }
}

// A profile folder name is passed as one argument; refuse anything that looks like a flag or has control characters.
export const cleanProfile = p => {
  const s = String(p ?? "").replace(/[\u0000-\u001f]/g, "").trim();
  return s.startsWith("-") ? "" : s;
};

// Arguments for /usr/bin/open. Always an array (never a shell string). null when the link is not usable.
export function buildOpenArgs(tool) {
  const url = normalizeUrl(tool?.url);
  if (!url) return null;
  const b = BROWSERS[tool.browser] ?? BROWSERS.default;
  const profile = cleanProfile(tool.profile);
  if (!b.app) return [url];
  if (b.profiles === "chromium" && profile) return ["-na", b.app, "--args", `--profile-directory=${profile}`, url];
  if (b.profiles === "firefox" && profile) return ["-na", b.app, "--args", "-P", profile, url];
  return ["-a", b.app, url];
}

// Chromium browsers that are already running: start the app binary itself. It hands the link to the running
// instance, which opens a new tab in that profile's existing window. (`open -n` tends to make a new window.)
export function buildDirectLaunch(tool) {
  const url = normalizeUrl(tool?.url);
  const b = BROWSERS[tool?.browser];
  const profile = cleanProfile(tool?.profile);
  if (!url || !b || b.profiles !== "chromium" || !profile) return null;
  return { app: b.app, bin: `/Applications/${b.app}.app/Contents/MacOS/${b.app}`, args: [`--profile-directory=${profile}`, url] };
}

// The profile typed or saved may be a display name ("Work"); Chromium needs the folder ("Profile 1").
export function pickProfileDir(list, value) {
  const v = cleanProfile(value);
  if (!v || !Array.isArray(list)) return v;
  if (list.some(p => p.dir === v)) return v;
  const byName = list.find(p => p.name.toLowerCase() === v.toLowerCase());
  return byName ? byName.dir : v;
}

// Chromium "Local State": profile.info_cache maps folder name -> { name }.
export function parseLocalState(text) {
  try {
    const cache = JSON.parse(text)?.profile?.info_cache;
    if (!cache || typeof cache !== "object") return [];
    return Object.entries(cache)
      .map(([dir, v]) => ({ dir, name: String(v?.name ?? dir) }))
      .sort((a, b) => (a.dir === "Default" ? -1 : b.dir === "Default" ? 1 : a.dir.localeCompare(b.dir, undefined, { numeric: true })));
  } catch { return []; }
}

function cleanTool(t) {
  if (!t || typeof t !== "object") return null;
  const url = normalizeUrl(t.url), name = String(t.name ?? "").trim();
  if (!url || !name) return null;
  return {
    id: typeof t.id === "string" && t.id ? t.id : newId(), name, url,
    browser: BROWSER_IDS.includes(t.browser) ? t.browser : "default",
    profile: cleanProfile(t.profile), profileName: String(t.profileName ?? "").trim(), category: typeof t.category === "string" ? t.category : "",
  };
}

export const DEFAULT_PROFILES = [
  { name: "Person 1", dir: "Default", browser: "brave" },
  { name: "Work", dir: "Profile 1", browser: "brave" },
];

// A saved profile: display name + the folder (Chromium) or profile name (Firefox) the browser is started with.
export function cleanProfileEntry(p) {
  const name = String(p?.name ?? "").trim(), dir = cleanProfile(p?.dir);
  const browser = ["brave", "chrome", "firefox"].includes(p?.browser) ? p.browser : "brave";
  return name && dir ? { name, dir, browser } : null;
}

export function cleanProfiles(list) {
  const seen = new Set();
  return (Array.isArray(list) ? list : []).map(cleanProfileEntry)
    .filter(p => p && !seen.has(`${p.browser}/${p.dir}`) && seen.add(`${p.browser}/${p.dir}`));
}

// Profiles saved for one browser.
export const profilesFor = (data, browser) => (data?.profiles ?? []).filter(p => p.browser === browser);

// What to show for a tool's profile: the saved name, else the folder.
export function profileLabel(data, tool) {
  if (!tool?.profile) return "";
  return profilesFor(data, tool.browser).find(p => p.dir === tool.profile)?.name || tool.profileName || tool.profile;
}

export function applyProfiles(data, profiles) {
  return { ...data, profiles: cleanProfiles(profiles) };
}

export function defaultData() {
  return { categories: [...DEFAULT_CATEGORIES], tools: SAMPLE_TOOLS.map(t => ({ ...t, id: newId() })), profiles: DEFAULT_PROFILES.map(p => ({ ...p })) };
}

export function cleanData(raw) {
  const cats = Array.isArray(raw?.categories) ? raw.categories.map(c => String(c).trim()).filter(Boolean) : [];
  const categories = [...new Set(cats)];
  const seen = new Set();
  const tools = (Array.isArray(raw?.tools) ? raw.tools : []).map(cleanTool).filter(t => t && !seen.has(t.id) && seen.add(t.id));
  // Data saved before profiles existed gets the two starter profiles.
  const profiles = Array.isArray(raw?.profiles) ? cleanProfiles(raw.profiles) : DEFAULT_PROFILES.map(p => ({ ...p }));
  return { categories, tools, profiles };
}

// null when valid, otherwise a message.
export function validateTool(t, categories) {
  if (!String(t?.name ?? "").trim()) return "Name can't be empty";
  if (!normalizeUrl(t?.url)) return "Link must be a valid http(s) address";
  if (!BROWSER_IDS.includes(t.browser)) return "Choose a browser";
  if (t.category && !categories.includes(t.category)) return "Unknown category";
  return null;
}

export const filterTools = (tools, category) => (category === "all" ? tools : tools.filter(t => t.category === category));

export function saveTool(data, t) {
  const clean = cleanTool(t);
  if (!clean) return data;
  const exists = data.tools.some(x => x.id === clean.id);
  return { ...data, tools: exists ? data.tools.map(x => (x.id === clean.id ? clean : x)) : [...data.tools, clean] };
}

export const removeTool = (data, id) => ({ ...data, tools: data.tools.filter(t => t.id !== id) });

// Replaces the category list. A category that was renamed (same index, new name) carries its tools over; one that
// disappeared leaves its tools without a category. `renames` is [{from, to}].
export function applyCategories(data, categories, renames = []) {
  const list = [...new Set(categories.map(c => String(c).trim()).filter(Boolean))];
  const map = new Map(renames.map(r => [r.from, r.to]));
  const tools = data.tools.map(t => {
    const next = map.has(t.category) ? map.get(t.category) : t.category;
    return { ...t, category: list.includes(next) ? next : "" };
  });
  return { ...data, categories: list, tools };
}

export function moveItem(list, index, delta) {
  const to = index + delta;
  if (index < 0 || index >= list.length || to < 0 || to >= list.length) return list;
  const next = [...list];
  [next[index], next[to]] = [next[to], next[index]];
  return next;
}
