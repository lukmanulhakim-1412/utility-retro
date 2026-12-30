// The built-in categories and feeds. Every feed here answered with fresh items when it was added (30 Dec 2026).
// A source: { id, name (full), label (short, shown on each row), lang, url, categories, filter?, kind?, full? }
//   filter: { <category>: "health" } keeps only matching items in that category (see model.js HEALTH).
//   kind:   "hn" turns the Hacker News description (links and counts) into "N points · M comments".
//   full:   the feed carries the whole article as HTML, so the reader can skip fetching the page.

export const CATEGORIES = [
  { id: "semua", label: "Semua" },
  { id: "nasional", label: "Nasional" },
  { id: "internasional", label: "Internasional" },
  { id: "olahraga", label: "Olahraga" },
  { id: "teknologi", label: "Teknologi" },
  { id: "developer", label: "Developer" },
  { id: "hiburan", label: "Hiburan" },
  { id: "sains", label: "Sains" },
  { id: "kesehatan", label: "Kesehatan" },
  { id: "gaya-hidup", label: "Gaya Hidup" },
];

export const ALL = "semua";

export const SOURCES = [
  { id: "cnn-nasional", name: "CNN Indonesia Nasional", label: "CNN ID", lang: "id", url: "https://www.cnnindonesia.com/nasional/rss", categories: ["nasional"] },
  { id: "antara", name: "ANTARA Terkini", label: "ANTARA", lang: "id", url: "https://www.antaranews.com/rss/terkini.xml", categories: ["nasional"] },
  { id: "cnbc-id", name: "CNBC Indonesia", label: "CNBC ID", lang: "id", url: "https://www.cnbcindonesia.com/news/rss", categories: ["nasional"] },
  { id: "bbc-world", name: "BBC World", label: "BBC", lang: "en", url: "https://feeds.bbci.co.uk/news/world/rss.xml", categories: ["internasional"] },
  { id: "cnn-olahraga", name: "CNN Indonesia Olahraga", label: "CNN ID", lang: "id", url: "https://www.cnnindonesia.com/olahraga/rss", categories: ["olahraga"] },
  { id: "bbc-sport", name: "BBC Sport", label: "BBC", lang: "en", url: "https://feeds.bbci.co.uk/sport/rss.xml", categories: ["olahraga"] },
  { id: "cnn-teknologi", name: "CNN Indonesia Teknologi", label: "CNN ID", lang: "id", url: "https://www.cnnindonesia.com/teknologi/rss", categories: ["teknologi"] },
  { id: "wired", name: "WIRED", label: "WIRED", lang: "en", url: "https://www.wired.com/feed/rss", categories: ["teknologi"] },
  { id: "verge", name: "The Verge", label: "Verge", lang: "en", url: "https://www.theverge.com/rss/index.xml", categories: ["teknologi"] },
  { id: "hn", name: "Hacker News", label: "HN", lang: "en", url: "https://hnrss.org/frontpage", categories: ["developer"], kind: "hn" },
  { id: "devto", name: "DEV Community", label: "dev.to", lang: "en", url: "https://dev.to/feed", categories: ["developer"], full: true },
  { id: "cnn-hiburan", name: "CNN Indonesia Hiburan", label: "CNN ID", lang: "id", url: "https://www.cnnindonesia.com/hiburan/rss", categories: ["hiburan"] },
  { id: "bbc-science", name: "BBC Science & Environment", label: "BBC", lang: "en", url: "https://feeds.bbci.co.uk/news/science_and_environment/rss.xml", categories: ["sains"] },
  { id: "bbc-health", name: "BBC Health", label: "BBC", lang: "en", url: "https://feeds.bbci.co.uk/news/health/rss.xml", categories: ["kesehatan"] },
  { id: "cnn-gayahidup", name: "CNN Indonesia Gaya Hidup", label: "CNN ID", lang: "id", url: "https://www.cnnindonesia.com/gaya-hidup/rss", categories: ["gaya-hidup", "kesehatan"], filter: { kesehatan: "health" } },
];
