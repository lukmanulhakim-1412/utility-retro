// The catalog role: one skills.sh skill's dialog (props { role, on, row }):
// its SKILL.md from GitHub, a checklist of the tools on machine `on`, and
// Install.
//
// It reads for itself: SKILL.md once, and a scan of its machine when it opens
// and again whenever the machine's revision changes (a request finished), for
// the tool list, git, and whether the install would be an update. The checked
// tools start from those remembered for the machine (else defaultTargets).
// Install remembers them, hands the request to the panel and closes at once;
// it is disabled, with the reason beside it, while the machine is busy, while
// the dialog's scan runs or failed, and when the machine has no git.
//
// "Check skill" scans the skill's repository with SkillSpector (machine.check, always on this computer) and shows
// the report on the Check tab: SAFE, CAUTION or DANGEROUS, why, and where. It never installs, and Install does not
// depend on it. "Deep check (Claude)" adds a model's reading of the skill after a second, confirming click.

import { div, svg } from "gpui-kit";
import { h_flex, v_flex, Checkbox, Scrollbar } from "gpui-base";
import { closeOverlay, knownAgents, openOverlay, props, setShared, shared, theme } from "herdr";
import { MOD, TARGETS, catalog, channel, errorText, machine } from "./host.js";
import { DIALOG, SIZE, button, dialogCard, icon, iconButton, markdownView, spinner, tabButton, textSizes, toolMarkBox } from "./ui.js";
import { INSTALL_COMMAND } from "./check.js";
import { abandonJob, isRunning, jobKey, jobRev, jobState, resetJob, resumeJob, startDeepOnly, startJob, watchJob } from "./check-job.js";
import { checkPane, verdictColors } from "./check-view.js";
import { validSkillId, validSource } from "./catalog.js";
import { machineInSentence, plainName } from "./model.js";
import { catalogPreview, checklist, formatInstalls, installAction, startTargets, storeNote, withTargets } from "./view-model.js";
import { R, framed, overlay } from "./style.js";

const stringOr = (value) => (typeof value === "string" ? value : "");

export default class CatalogDialog {
  init(cx) {
    const p = props() ?? {};
    const row = p.row !== null && typeof p.row === "object" ? p.row : {};
    this.on = typeof p.on === "string" && p.on ? p.on : null; // null: this computer
    this.row = { source: stringOr(row.source), skillId: stringOr(row.skillId), installs: Number(row.installs) || 0 };
    this.row.name = plainName(row.name) || this.row.skillId;
    this.row.installable = validSource(this.row.source) && validSkillId(this.row.skillId);
    this.overlay = p.overlay;
    this.preview = null; // catalogPreview(...) once SKILL.md is fetched (or not)
    this.seen = {}; // the dialog's scan: { scan, skills } once one worked, { error } when the first failed
    this.checked = null; // the checked tool names, from the first good scan on
    this.programs = null; // knownAgents(), for the tool marks; [] if it failed
    this.rev = channel.rev(this.on); // the revision the latest scan was asked at
    this.reading = false;
    this.again = false; // a scan was asked for while one ran
    this.closed = false;
    this.props = { role: "catalog", on: p.on, row: p.row }; // to open the same dialog again
    this.key = jobKey(this.row.source, this.row.skillId);
    this.unwatch = watchJob(this.key); // the check outlives this dialog (check-job.js)
    cx.timer.after(100, () => resumeJob(this.key)); // a check whose dialog was dismissed starts again here (not inside init: an exec started there never answered)
    this.jobRev = -1;
    this.armed = false; // Deep check asked once, waiting for the second click
    this.closing = false; // closed by this dialog itself, not dismissed
    this.tab = jobState(this.key).status === "idle" ? "doc" : "check"; // "doc" (SKILL.md) or "check"
    this.handle = cx.focus_handle();
    this.checkHandle = cx.focus_handle();
    this.deepHandle = cx.focus_handle();
    this.footerCheckHandle = cx.focus_handle();
    this.handle.focus();
    cx.timer.every(300, (cx) => {
      if (this.closed || jobRev() === this.jobRev) return;
      this.jobRev = jobRev();
      cx.notify();
    });
    this.load(cx);
    cx.spawn(async (cx) => {
      let text = null;
      try {
        text = await catalog.content(this.row.source, this.row.skillId);
      } catch {
        // Preview unavailable; Install still works.
      }
      this.preview = catalogPreview(text);
      if (!this.closed) cx.notify();
    });
    cx.spawn(async (cx) => {
      let list = null;
      try {
        list = await knownAgents(); // this computer: the icons are its files
      } catch {
        // the two-letter badges stay
      }
      this.programs = Array.isArray(list) ? list : [];
      if (!this.closed) cx.notify();
    });
  }

  // The check being on or off the screen: the job store has the state, so it survives a dismissed dialog.
  get chk() {
    return { ...jobState(this.key), armed: this.armed };
  }

  // A running check keeps this window open (X, Cancel and Esc do nothing until it ends).
  busy() {
    return isRunning(jobState(this.key));
  }

  close() {
    if (this.closed || this.busy()) return;
    this.closing = true;
    this.closed = true;
    this.unwatch();
    closeOverlay(this.overlay);
  }

  // Herdr calls this when the dialog goes away. Closed by a click beside it or another route that skips close():
  // if a check is still running, open the dialog again with the same skill; it picks the state up from the job
  // store. If that does not work, check-job.js sends a notification when the check ends.
  async dismissed() {
    const wasOpen = !this.closed;
    this.closed = true;
    this.unwatch();
    if (this.closing || !wasOpen || !this.busy()) return;
    abandonJob(this.key);
    try {
      openOverlay(overlay({ mod: MOD, kind: "dialog", frame: "none", width: DIALOG.width, height: DIALOG.height, props: this.props }));
    } catch {
      // the notification at the end of the check is the fallback
    }
  }

  // Scans the machine; asked for while a scan runs, it scans once more after
  // it. A failed scan after a good one keeps the good one. It may be called
  // from render: the work begins after the frame.
  load(cx) {
    if (this.reading) {
      this.again = true;
      return;
    }
    this.reading = true;
    cx.spawn(async (cx) => {
      await cx.sleep(0);
      do {
        this.again = false;
        let r;
        try {
          r = await machine.scan(this.on);
        } catch (error) {
          r = { ok: false, error: errorText(error) };
        }
        if (this.closed) return;
        if (r.ok) {
          this.seen = { scan: r.scan, skills: r.skills };
          if (!this.checked) this.checked = new Set(startTargets(shared(TARGETS), this.on, r.scan, r.skills));
        } else if (!this.seen.scan) {
          this.seen = { error: r.error };
        }
      } while (this.again);
      this.reading = false;
      cx.notify();
    });
  }

  action() {
    const a = installAction({ on: this.on, row: this.row, read: this.seen, busy: channel.textAt(this.on) });
    if (this.busy() && !a.reason) return { ...a, reason: "Waiting for the check to finish…", working: true };
    return a;
  }

  toggle(name, checked, cx) {
    if (!this.checked) return;
    const next = new Set(this.checked);
    if (checked) next.add(name);
    else next.delete(name);
    this.checked = next;
    cx.notify();
  }

  // Remembers the checked tools for this machine, hands the install to the
  // panel and closes. Only the tools the checklist lists are sent, and
  // `replace` is the decision that drew the button's label and the replace
  // line.
  install() {
    if (this.closed) return; // a second click before the dialog went away
    const action = this.action();
    if (action.reason) return;
    const tools = checklist(this.seen.scan, this.checked)
      .filter((r) => r.checked)
      .map((r) => r.name);
    setShared(TARGETS, withTargets(shared(TARGETS), this.on, tools));
    const { source, skillId, name } = this.row;
    channel.request({ op: "install", on: this.on, source, skillId, name, tools, replace: action.replace });
    this.close();
  }

  // Starts the static check (Check), or the static check followed by the deep one (Deep check): that one asks twice,
  // because it sends the skill's files to Anthropic. Both keep running if this dialog goes away.
  runCheck(cx, deep = false) {
    const { source, skillId, name, installable } = this.row;
    if (this.closed || !installable || this.busy()) return;
    if (deep && !this.armed) return this.arm(cx);
    this.armed = false;
    this.tab = "check";
    startJob(this.key, { source, skillId, name, deep });
    cx.notify();
  }

  // The deep check on a finished static one.
  runDeep(cx) {
    const { source, skillId, name } = this.row;
    if (this.closed || this.chk.status !== "done" || this.busy()) return;
    if (!this.armed) return this.arm(cx);
    this.armed = false;
    startDeepOnly(this.key, { source, skillId, name, deep: true });
    cx.notify();
  }

  // The first click on a deep check only asks (for 8 s).
  arm(cx) {
    this.armed = true;
    cx.notify();
    cx.timer.after(8000, (cx) => {
      if (this.closed || !this.armed) return;
      this.armed = false;
      cx.notify();
    });
  }

  // The footer button: show the choices (a finished or failed check is cleared first).
  showChoices(cx) {
    if (this.closed || this.busy()) return;
    resetJob(this.key);
    this.armed = false;
    this.tab = "check";
    cx.notify();
  }

  // Esc closes the dialog.
  onKey(e, cx) {
    if (e.key !== "escape") return;
    this.close(); // does nothing while a check runs
    cx.stop_propagation();
  }

  render(cx) {
    return framed(theme(), this.renderBody(cx));
  }

  renderBody(cx) {
    const t = theme();
    const ts = textSizes();
    const rev = channel.rev(this.on);
    if (rev !== this.rev) {
      this.rev = rev;
      this.load(cx);
    }
    const action = this.action();
    return dialogCard("sg-catalog", this.handle, (e, cx) => this.onKey(e, cx), t, ts)
      .child(this.header(t, ts))
      .child(h_flex().flex_1().min_h(0).items_stretch().child(this.previewPane(t, ts)).child(this.toolPane(t, ts)))
      .child(this.footer(action, t, ts));
  }

  // The name, owner/repo and the installs.
  header(t, ts) {
    const { name, source, installs } = this.row;
    return h_flex()
      .h(SIZE.dialogHeader)
      .flex_none()
      .pl(20)
      .pr(12)
      .gap(12)
      .items_center()
      .border_b(1)
      .border_color(t.border)
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(3)
          .child(div().truncate().text_size(ts.title).font_semibold().child(name))
          .child(
            h_flex()
              .min_w(0)
              .gap(6)
              .text_size(ts.small)
              .text_color(t.muted)
              .child(div().min_w(0).truncate().child(source))
              .child(div().flex_none().text_color(t.dim).child("·"))
              .child(div().flex_none().child(`${formatInstalls(installs)} installs`)),
          ),
      )
      .child(this.busy() ? div().size(SIZE.control).flex_none().opacity(0.35).child(iconButton("sg-catalog-close", "close", () => {}, t)) : iconButton("sg-catalog-close", "close", () => this.close(), t));
  }

  // SKILL.md as the catalog has it: the description, then the body rendered
  // without its frontmatter.
  previewPane(t, ts) {
    const preview = this.preview;
    const body = v_flex()
      .id("sg-catalog-doc")
      .absolute()
      .inset_0()
      .overflow_y_scroll()
      .px(20)
      .py(16)
      .gap(14)
      .when(!preview, (el) => el.child(div().text_color(t.dim).child("Loading preview…")))
      .when(Boolean(preview?.message), (el) => el.child(div().text_size(ts.small).text_color(t.muted).child(preview.message)))
      .when(Boolean(preview?.description), (el) => el.child(div().text_color(t.muted).child(preview.description)))
      .when(Boolean(preview?.body?.trim()), (el) => el.child(markdownView("sg-catalog-md", preview.body)));
    const doc = div().flex_1().min_w(0).min_h(0).relative().child(body).child(Scrollbar.vertical("sg-catalog-doc").absolute().inset_0());
    return v_flex()
      .flex_1()
      .min_w(0)
      .min_h(0)
      .child(this.tabs(t, ts))
      .child(
        this.tab === "check"
          ? checkPane(this.chk, t, ts, {
              run: (cx) => this.runCheck(cx, false),
              deep: (cx) => (this.chk.status === "idle" ? this.runCheck(cx, true) : this.runDeep(cx)),
              copy: (cx) => cx.write_to_clipboard(INSTALL_COMMAND),
              handles: { run: this.checkHandle, deep: this.deepHandle },
            })
          : doc,
      );
  }

  // SKILL.md | Check, the Check tab carrying the verdict once there is one.
  tabs(t, ts) {
    const result = this.chk.status === "done" ? this.chk.result : null;
    const label = result
      ? h_flex().gap(8).items_center().child("Check").child(div().text_size(ts.micro).font_semibold().text_color(verdictColors(t, result.verdict).text).child(result.verdict))
      : "Check";
    return h_flex()
      .flex_none()
      .gap(4)
      .px(12)
      .py(8)
      .border_b(1)
      .border_color(t.border)
      .child(tabButton("sg-catalog-tab-doc", "SKILL.md", this.tab === "doc", (_e, cx) => { this.tab = "doc"; cx.notify(); }, t, ts))
      .child(tabButton("sg-catalog-tab-check", label, this.tab === "check", (_e, cx) => { this.tab = "check"; cx.notify(); }, t, ts));
  }

  // The machine's detected tools to add the skill to, and a line saying the
  // shared store always gets it.
  toolPane(t, ts) {
    const scan = this.seen.scan;
    const rows = scan ? checklist(scan, this.checked) : [];
    let empty = null;
    if (!scan) empty = this.seen.error ? "Can't list the tools." : "Loading…";
    else if (!rows.length) empty = `No other tools found on ${machineInSentence(this.on)}.`;
    const list = v_flex()
      .id("sg-catalog-tools")
      .absolute()
      .inset_0()
      .overflow_y_scroll()
      .px(8)
      .pb(8)
      .gap(2)
      .when(Boolean(empty), (el) => el.child(div().px(8).py(6).text_size(ts.small).text_color(t.dim).child(empty)))
      .children(rows.map((row) => this.toolRow(row, t, ts)));
    return v_flex()
      .w(SIZE.checklistWidth)
      .flex_none()
      .min_h(0)
      .border_l(1)
      .border_color(t.border)
      .child(div().flex_none().px(16).pt(14).pb(6).text_size(ts.tiny).font_semibold().text_color(t.dim).child("ADD TO TOOLS"))
      .child(div().flex_1().min_h(0).relative().child(list).child(Scrollbar.vertical("sg-catalog-tools").absolute().inset_0()))
      .child(
        div()
          .flex_none()
          .px(16)
          .py(12)
          .border_t(1)
          .border_color(t.border)
          .text_size(ts.small)
          .text_color(t.muted)
          .child(storeNote(scan)),
      );
  }

  // The whole row is the checkbox.
  toolRow(row, t, ts) {
    const box = div()
      .size(SIZE.checkBox)
      .flex_none()
      .flex()
      .items_center()
      .justify_center()
      .rounded(R(4))
      .border_1()
      .border_color(row.checked ? t.accent : t.input)
      .bg(row.checked ? t.accent : t.background)
      .text_color(t.accent_foreground)
      .when(row.checked, (el) => el.child(svg(icon("check")).size(SIZE.tinyIcon)));
    return Checkbox.new(`sg-catalog-tool-${row.name}`)
      .checked(row.checked)
      .on_change((checked, cx) => this.toggle(row.name, checked, cx))
      .h(SIZE.checkRow)
      .flex_none()
      .flex()
      .items_center()
      .gap(10)
      .px(8)
      .rounded(R(8))
      .cursor_pointer()
      .hover((s) => s.bg(t.hover))
      .child(box)
      .child(toolMarkBox(this.programs, row, t, ts))
      .child(div().flex_1().min_w(0).truncate().child(row.label));
  }

  // Check skill / Check again; dimmed while a check runs or when the skill can't be fetched from GitHub.
  checkButton(t, ts) {
    const { status } = this.chk;
    const label = this.busy() ? "Checking…" : status === "idle" ? "Check skill…" : "Check again…";
    return button("sg-catalog-check", label, (_e, cx) => this.showChoices(cx), t, ts, false, this.busy() || !this.row.installable, {
      handle: this.footerCheckHandle,
      index: 3,
    });
  }

  // At the left, why Install is disabled and what an install would replace;
  // Cancel and Install at the right. The replace line wraps when it is alone.
  footer(action, t, ts) {
    const reason = h_flex()
      .min_w(0)
      .gap(8)
      .items_center()
      .text_color(t.muted)
      .when(action.working, (el) => el.child(spinner(t)))
      .child(div().min_w(0).truncate().child(action.reason ?? ""));
    const note = div()
      .min_w(0)
      .text_color(t.blocked)
      .when(Boolean(action.reason), (el) => el.truncate())
      .child(action.note ?? "");
    return h_flex()
      .h(SIZE.dialogFooter)
      .flex_none()
      .px(16)
      .gap(12)
      .items_center()
      .border_t(1)
      .border_color(t.border)
      .child(
        v_flex()
          .flex_1()
          .min_w(0)
          .gap(2)
          .justify_center()
          .text_size(ts.small)
          .when(Boolean(action.reason), (el) => el.child(reason))
          .when(Boolean(action.note), (el) => el.child(note)),
      )
      .child(this.checkButton(t, ts))
      .child(button("sg-catalog-cancel", "Cancel", () => this.close(), t, ts, false, this.busy()))
      .child(button("sg-catalog-install", action.label, () => this.install(), t, ts, true, Boolean(action.reason)));
  }
}
