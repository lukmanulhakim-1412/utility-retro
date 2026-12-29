import { R } from "./style.js";
import { personal } from "./personal.js";
import { View, div, image } from "gpui-kit";
import { h_flex, v_flex, ScrollHandle } from "gpui-base";
import { agents, checking, keys, layout, layoutOptions, openOverlay, props, run, setAgentOrder, spaces, theme, updates, window } from "herdr";
import { AgentList } from "./agents.js";
import { SidebarMenu, formatShortcut, icon } from "./menus.js";
import { SpaceList } from "./spaces.js";
import { SIDEBAR, DEFAULT_SIDEBAR_WIDTH, expanded, findNode, sidebarMode, rememberWidth, toggleSidebar } from "./sidebar.js";

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
// The layout's Clock option: "small" puts a one-line clock in this footer instead of the LCD block.
const smallClock = () => layoutOptions().clock === "small";

export default class SheetSide extends View {
  init(_props, cx) {
    const options = props();
    if (options?.menu) { this.menu = new SidebarMenu(options, cx); return; }
    this.part = options?.part ?? "spaces";
    const persist = !checking();
    if (this.part === "foot" && persist) {
      // The small clock shows minutes only: one redraw a minute, and none while it is off or the window is hidden.
      const tick = (cx) => {
        if (smallClock() && window()?.visible !== false) cx.notify();
        cx.timer.after(60000 - (Date.now() % 60000) + 50, tick);
      };
      cx.timer.after(60000 - (Date.now() % 60000) + 50, tick);
    }
    if (this.part === "spaces") {
      this.spaces = new SpaceList(cx, persist);
      this.agents = new AgentList(cx, persist);
      this.scroll = ScrollHandle.new();
    }
  }

  button(t, id, glyph, label, action) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(R(7))
      .text_color(t.dim).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, 15));
  }

  // Retro rail button: square, 1px border, hard shadow.
  railButton(t, id, glyph, label, action) {
    return h_flex().id(id).size(26).flex_none().items_center().justify_center().rounded(R(0))
      .border_1().border_color(t.border).bg(t.surface ?? t.hover)
      .text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).cursor_pointer().tooltip(label)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(action).child(icon(glyph, 14));
  }

  search(t, mac, width) {
    const hint = formatShortcut(keys().find(k => k.section === "global" && k.action === "app.palette")?.keys, mac);
    return h_flex().id("sheet-search").h(28).flex_1().min_w(0).items_center().px(9).gap(8).rounded(R(7))
      .bg(t.hover).text_color(t.dim).hover(s => s.bg(t.selected).text_color(t.foreground)).cursor_pointer()
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click(() => run("app.palette"))
      .child(image("frame/welcome/herdr.png").size(16).rounded(R(4)).flex_none())
      .child(div().flex_1().min_w(0).truncate().text_size(12.5).child("Search or run"))
      .when(Boolean(hint) && width >= 210, el => el.child(div().flex_none().text_size(11).child(hint)));
  }

  top(t, narrow, mac, width) {
    const label = narrow ? "Expand sidebar" : sidebarMode() === "hide" ? "Hide sidebar" : "Fold sidebar";
    const toggle = this.railButton(t, "sheet-sidebar-toggle", "sidebar", label, toggleSidebar);
    const hasLights = mac && !window()?.fullscreen;
    if (narrow) {
      // The bottom expand button stays clear of the native title bar at any zoom.
      const rail = h_flex().size_full().justify_center();
      // On macOS the toggle sits in the spaces list (railToggle), below the window buttons.
      if (hasLights && window()?.titlebar === "none") return rail;
      return rail.pt(11).items_center().child(toggle);
    }

    // The window buttons take this row's left side, so the search field sits under them.
    // pt(11): the row's middle meets the tab labels' (46 - 35/2), one line across the top.
    if (hasLights) return h_flex().size_full().pt(11).pr(8).items_center().justify_end().child(toggle);
    return h_flex().size_full().pt(11).pl(10).pr(8).gap(3).items_center().child(this.search(t, mac, width)).child(toggle);
  }

  // "Agents 12": the window has no status row to count them. Grouped by space, no
  // "Needs you" group says how many need you, so the heading does.
  agentsTitle(t, name = "Agents") {
    const list = agents();
    const needs = list.filter(a => a.status === "blocked").length;
    return h_flex().gap(6).items_center().child(name)
      .when(list.length > 0, el => el.child(div().text_color(t.dim).opacity(0.8).child(String(list.length))))
      .when(needs > 0, el => el.child(div().text_color(t.ansi4 ?? t.blocked).child(`${needs} ${needs === 1 ? "needs" : "need"} you`)));
  }

  heading(t, title) {
    return h_flex().h(30).flex_none().px(8).items_center().justify_between()
      .text_size(11.5).font_medium().text_color(t.dim).child(title);
  }

  openMachines() {
    openOverlay({ mod: "utility-retro-side", kind: "popup", width: 220, height: 320, props: { menu: "machines" } });
  }

  machineButton(t, rail) {
    const machine = spaces().find(s => s.active)?.machine ?? null;
    const label = `Machines: ${machine ?? personal.localName}`;
    const make = rail ? this.railButton : this.button;
    return make.call(this, t, "sheet-machines", machine ? "server" : "monitor", label, () => this.openMachines());
  }

  footer(t, narrow) {
    const { app, mode } = updates();
    const dot = el => el.relative().when(Boolean(app.ready || (app.available && !(mode === "auto" && app.downloading))),
      el => el.child(div().absolute().top(3).right(3).size(5).rounded(R(999)).bg(t.accent)));
    const small = smallClock();
    const n = new Date();
    const h12 = n.getHours() % 12 || 12, ampm = n.getHours() >= 12 ? "PM" : "AM";
    const tip = `${DAYS[n.getDay()]}, ${n.getDate()} ${MONTHS[n.getMonth()]} ${n.getFullYear()}`;
    // Folded rail: clock, settings, machine. The footer block grows to fit and goes back when expanded.
    const want = narrow ? (small ? 118 : 70) : 32;
    const foot = findNode(layout(), "sidebar-footer");
    if (foot && foot.size?.px !== want && !checking()) run("layout.resize", { id: "sidebar-footer", px: want });
    if (narrow) return v_flex().size_full().items_center().justify_end().gap(6).pb(8)
      .when(small, el => el.child(v_flex().id("sheet-clock").items_center().text_size(12).line_height(1).text_color(t.accent).tooltip(tip)
        .child(div().child(pad(h12))).child(div().child(pad(n.getMinutes())))
        .child(div().mt(2).text_size(10).text_color(t.dim).child(ampm))))
      .child(dot(this.railButton(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))))
      .child(this.machineButton(t, true));

    // A hairline like the one over Agents: a long list ends here instead of running into the footer.
    return h_flex().size_full().pl(16).pr(8).items_center().justify_between().border_t(1).border_color(t.border)
      .child(small
        ? h_flex().id("sheet-clock").min_w(0).gap(8).items_center().text_size(12.5).tooltip(tip)
            .child(div().flex_none().text_color(t.accent).child(`${pad(h12)}:${pad(n.getMinutes())} ${ampm}`))
            .child(div().min_w(0).truncate().text_color(t.dim).child(`${DAYS[n.getDay()]} ${n.getDate()} ${MONTHS[n.getMonth()]}`))
        : div())
      .child(dot(this.button(t, "sheet-settings", "settings", "Settings", () => run("app.settings"))));
  }

  revealSpace() {
    if (this.spaces.activeAt >= 0) this.scroll.scroll_to_item(this.spaces.activeAt);
  }

  cancelSpaceDrag(cx) {
    if (this.spaces.pressed === null) return;
    this.spaces.pressed = this.spaces.over = null;
    cx.notify();
  }

  spaceList(t, narrow, mac, width) {
    const searchRow = mac && !narrow && !window()?.fullscreen;
    const allSpaces = spaces();
    this.spaces.agentInfo = narrow ? null : this.agents.bySpace(t);
    const spaceRows = this.spaces.rows(t, narrow, allSpaces);
    setAgentOrder(this.spaces.order);
    const active = allSpaces.find(s => s.active)?.id;
    if (active !== this.revealed || this.spaces.activeAt !== this.revealedAt || this.narrow !== narrow) {
      this.revealed = active;
      this.revealedAt = this.spaces.activeAt;
      this.narrow = narrow;
      this.revealSpace();
    }
    return v_flex().size_full().min_h(0).text_size(13)
      .on_window_mouse_move((e, cx) => {
        if (e.pressed_button !== "left") this.cancelSpaceDrag(cx);
      })
      .when(searchRow, el => el.child(h_flex().flex_none().px(8).child(this.search(t, mac, width))))
      .child(narrow
        ? v_flex().flex_none().items_center().gap(6).mt(mac ? 8 : 1).mb(6)
            .when(mac && window()?.titlebar === "none" && !window()?.fullscreen,
              el => el.child(this.railButton(t, "sheet-sidebar-toggle", "sidebar", "Expand sidebar", toggleSidebar)))
            .child(this.railButton(t, "sheet-new-space", "plus", "New space", () => run("space.new")))
        : this.heading(t, this.agentsTitle(t, "Spaces")).mt(1).mx(8)
            .child(h_flex().gap(2).items_center()
              .child(this.machineButton(t, false))
              .child(this.button(t, "sheet-new-space", "plus", "New space", () => run("space.new")))))
      .child(v_flex().id("sheet-spaces").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").track_scroll(this.scroll)
        .on_size_change((_size, cx) => {
          if (this.spaces.activeAt < 0) return;
          this.revealSpace();
          cx.notify();
        })
        .on_mouse_up("left", (_e, cx) => this.cancelSpaceDrag(cx))
        .children(spaceRows));
  }

  agentList(t, narrow) {
    const grouped = groupedBySpace();
    const sort = this.button(t, "sheet-agent-sort", grouped ? "layers" : "clock",
      `Sort agents: ${grouped ? "Grouped by space" : "Priority"}`,
      () => openOverlay({ mod: "agents", kind: "popup", width: 200, height: 140, props: { sortMenu: true } }));
    return v_flex().size_full().min_h(0).text_size(13)
      .when(!narrow, el => el.child(this.heading(t, this.agentsTitle(t)).mx(8).mt(6).child(sort)))
      .when(!narrow && agents().length === 0, el => el.child(div().px(16).text_size(12).line_height("18px").text_color(t.dim)
        .tooltip("Older versions and agents inside tmux may not report it.")
        .child("Agents show up here once they report their status.")))
      .child(v_flex().id("sheet-agents").flex_1().min_h(0).px(narrow ? 0 : 8)
        .overflow_y_scrollbar().mode("hover").children(this.agents.rows(t, narrow)))
      .when(narrow, el => el.child(h_flex().h(28).flex_none().items_center().justify_center()
        .child(div().id("sheet-agents-expand").text_color(t.dim).hover(s => s.text_color(t.foreground)).tooltip("Expand sidebar")
          .on_click(toggleSidebar).child("»"))));
  }

  render() {
    const t = theme();
    if (this.menu) return this.menu.render(t);
    const root = layout();
    const node = findNode(root, SIDEBAR.id);
    const width = node?.size?.px ?? DEFAULT_SIDEBAR_WIDTH;
    const narrow = !expanded(width);
    if (this.part === "top") rememberWidth(root, node);
    switch (this.part) {
      case "top": return this.top(t, narrow, window()?.platform === "macos", width);
      case "foot": return this.footer(t, narrow);
      case "agents": return this.agents ? this.agentList(t, narrow) : div().size_full();
      default: return this.spaces ? this.spaceList(t, narrow, window()?.platform === "macos", width) : div().size_full();
    }
  }
}
