// News: the right-hand panel (layout block "news"), plus its two dialogs from the same folder:
//   props { view: "reader", item }  -> one article as Markdown (reader.js)
//   props { view: "sources" }       -> turn sources on/off, add or remove your own feeds (manage.js)
// Network: fetch() to the feeds in sources.js, the feeds you add, and the article pages you open.
// Links open with the system browser (cx.open_url, http/https only). Nothing else runs outside the mod.
import { View } from "gpui-kit";
import { props } from "herdr";
import { Panel } from "./panel.js";
import { Reader } from "./reader.js";
import { Manage } from "./manage.js";

const VIEWS = { reader: Reader, sources: Manage };

export default class News extends View {
  init(_props, cx) {
    const Kind = VIEWS[props()?.view] ?? Panel;
    this.view = new Kind();
    this.view.init(cx);
  }

  close() { this.view?.close?.(); }

  render(cx) { return this.view.render(cx); }
}
