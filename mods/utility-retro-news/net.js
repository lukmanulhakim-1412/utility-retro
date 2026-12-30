// One GET with a timeout and a size cap. Uses the shell's fetch() (no exec, no shell strings).
import { isWebUrl } from "./text.js";

const UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Safari/605.1.15";
export const FEED_ACCEPT = "application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, */*;q=0.5";
export const PAGE_ACCEPT = "text/html, application/xhtml+xml;q=0.9, */*;q=0.5";

/**
 * Resolves to { text, url } (url after redirects) or rejects with a short reason the UI can show:
 * "Timeout", "HTTP 404", "Gagal diakses", "Terlalu besar". `cx` is an AsyncContext (for its sleep).
 * fetch can't be aborted, so a timed-out response is simply ignored when it lands.
 */
export function getText(url, cx, { timeout = 10_000, maxBytes = 3_000_000, accept = FEED_ACCEPT } = {}) {
  if (!isWebUrl(url)) return Promise.reject(new Error("URL tidak valid"));
  const work = (async () => {
    let r;
    try { r = await fetch(url, { headers: { "User-Agent": UA, Accept: accept } }); }
    catch { throw new Error("Gagal diakses"); }
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const text = await r.text();
    if (text.length > maxBytes) throw new Error("Terlalu besar");
    return { text, url: r.url || url };
  })();
  const late = cx.sleep(timeout).then(() => { throw new Error("Timeout"); });
  return Promise.race([work, late]);
}

/** Runs `job` over `list` with at most `limit` at a time; never rejects (job errors are the job's business). */
export async function pool(list, limit, job) {
  let next = 0;
  const worker = async () => {
    while (next < list.length) {
      const i = next++;
      try { await job(list[i], i); } catch { /* reported by job */ }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
}
