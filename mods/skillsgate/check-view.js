// The "Check" tab of the catalog dialog: what a SkillSpector check of a skill found. Drawing only; the dialog
// owns the state (`chk`) and the actions. `chk` is
//   { status: "idle" | "running" | "done" | "error", result, error, kind, armed,
//     deep: { status: "idle" | "running" | "done" | "error", error } }
// with `result` from check.js (parseReport / mergeDeep).

import { div } from "gpui-kit";
import { h_flex, v_flex, Scrollbar } from "gpui-base";
import { CAUTION, DANGEROUS, INSTALL_COMMAND, SAFE, groupReasons } from "./check.js";
import { SIZE, button, markdownView, spinner } from "./ui.js";
import { R } from "./style.js";

// A dangerous result is a muted brick red, as the tab bar's close button; the rest follow the theme.
export const DANGER_TEXT = "#c0705f";
export const DANGER_LINE = "#9c4a3c";

export function verdictColors(t, verdict) {
  if (verdict === SAFE) return { text: t.done, line: t.done };
  if (verdict === CAUTION) return { text: t.working, line: t.working };
  return { text: DANGER_TEXT, line: DANGER_LINE };
}

function severityColor(t, severity) {
  if (severity === "CRITICAL" || severity === "HIGH") return DANGER_TEXT;
  if (severity === "MEDIUM") return t.working;
  return t.muted;
}

const tag = (label, color, ts) =>
  div()
    .flex_none()
    .px(6)
    .h(SIZE.tag)
    .flex()
    .items_center()
    .rounded(R(4))
    .border_1()
    .border_color(color)
    .text_size(ts.micro)
    .font_semibold()
    .text_color(color)
    .child(label);

// The verdict as a square badge.
export function verdictBadge(verdict, t, ts) {
  const c = verdictColors(t, verdict);
  return div()
    .flex_none()
    .px(10)
    .h(26)
    .flex()
    .items_center()
    .rounded(R(4))
    .border_2()
    .border_color(c.line)
    .text_size(ts.base)
    .font_semibold()
    .text_color(c.text)
    .child(verdict);
}

const countsLine = (counts) =>
  [
    ["CRITICAL", "critical"],
    ["HIGH", "high"],
    ["MEDIUM", "medium"],
    ["LOW", "low"],
  ]
    .filter(([key]) => counts[key] > 0)
    .map(([key, word]) => `${counts[key]} ${word}`)
    .join(" · ");

function reasonCard(r, i, t, ts) {
  const where = r.file ? (r.line ? `${r.file}:${r.line}` : r.file) : "";
  return v_flex()
    .id(`sg-reason-${i}`)
    .gap(5)
    .px(12)
    .py(10)
    .rounded(R(6))
    .border_1()
    .border_color(t.border)
    .bg(t.raised)
    .child(
      h_flex()
        .min_w(0)
        .gap(8)
        .items_center()
        .child(tag(r.severity, severityColor(t, r.severity), ts))
        .when(r.source === "deep", (el) => el.child(tag("deep", t.accent, ts)))
        .child(div().min_w(0).truncate().font_semibold().child(r.pattern || r.category))
        .child(div().flex_1())
        .when(Boolean(where), (el) => el.child(div().flex_none().max_w(220).truncate().text_size(ts.tiny).text_color(t.muted).child(where))),
    )
    .when(Boolean(r.message), (el) => el.child(div().text_size(ts.small).text_color(t.muted).child(r.message)))
    .when(Boolean(r.evidence), (el) =>
      el.child(
        div()
          .px(8)
          .py(4)
          .rounded(R(4))
          .border_1()
          .border_color(t.border)
          .bg(t.background)
          .text_size(ts.tiny)
          .text_color(t.foreground)
          .child(r.evidence),
      ),
    )
    .when(Boolean(r.remediation), (el) => el.child(div().text_size(ts.tiny).text_color(t.dim).child(`Fix: ${r.remediation}`)));
}

function note(text, t, ts, color) {
  return div().text_size(ts.small).text_color(color ?? t.muted).child(text);
}

// h: { run(cx), deep(cx), copy(cx), handles: { run, deep } }
function deepRow(chk, t, ts, h) {
  const d = chk.deep;
  if (d.status === "running") {
    return v_flex()
      .gap(4)
      .child(h_flex().gap(8).items_center().text_size(ts.small).text_color(t.muted).child(spinner(t)).child("Deep check running with Claude. This can take a few minutes…"))
      .child(note("This window stays open until the check is done.", t, ts, t.dim));
  }
  const result = chk.result;
  return v_flex()
    .gap(6)
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .child(
          button(
            "sg-deep",
            chk.armed ? "Send files to Claude" : result.deep ? "Deep check again" : "Deep check (Claude)",
            (_e, cx) => h.deep(cx),
            t,
            ts,
            false,
            false,
            { handle: h.handles.deep, index: 2 },
          ),
        )
        .child(
          div()
            .flex_1()
            .min_w(0)
            .text_size(ts.tiny)
            .text_color(chk.armed ? t.working : t.dim)
            .child(
              chk.armed
                ? "Skill files will be sent to Anthropic through your Claude login and use your quota. Click again to run."
                : result.deep
                  ? "Includes a deep check by Claude."
                  : "Optional. A model reads the skill for what patterns miss.",
            ),
        ),
    )
    .when(d.status === "error" || Boolean(result.deepError), (el) => el.child(note(d.error ?? result.deepError, t, ts, DANGER_TEXT)));
}

function report(chk, t, ts, h) {
  const r = chk.result;
  const c = verdictColors(t, r.verdict);
  const groups = groupReasons(r.reasons);
  const summary = v_flex()
    .gap(8)
    .px(14)
    .py(12)
    .rounded(R(6))
    .border_2()
    .border_color(c.line)
    .child(
      h_flex()
        .gap(10)
        .items_center()
        .child(verdictBadge(r.verdict, t, ts))
        .child(div().text_size(ts.small).text_color(t.muted).child(r.score === null ? "" : `Risk ${r.score}/100`))
        .child(div().flex_1())
        .child(div().text_size(ts.small).text_color(t.muted).child(countsLine(r.counts))),
    )
    .child(div().text_color(t.foreground).child(r.summary));
  return v_flex()
    .gap(12)
    .child(summary)
    .when(r.verdict === CAUTION && !r.incomplete && r.reasons.length > 0, (el) =>
      el.child(note("Nothing here is proven harmful, but read each finding below before you install.", t, ts)),
    )
    .child(deepRow(chk, t, ts, h))
    .children(
      groups.map((g, gi) =>
        v_flex()
          .gap(6)
          .child(
            h_flex()
              .gap(8)
              .items_center()
              .child(div().text_size(ts.tiny).font_semibold().text_color(t.dim).child(g.category.toUpperCase()))
              .child(div().text_size(ts.tiny).text_color(t.dim).child(`${g.items.length}`)),
          )
          .children(g.items.map((item, i) => reasonCard(item, gi * 100 + i, t, ts))),
      ),
    )
    .when(r.hidden > 0, (el) => el.child(note(`${r.hidden} more finding${r.hidden === 1 ? "" : "s"} not shown.`, t, ts)))
    .child(
      note(
        "A static scan by SkillSpector (NVIDIA). It looks for known risky patterns and cannot prove a skill is safe. Dependency names and versions are looked up at osv.dev.",
        t,
        ts,
        t.dim,
      ),
    );
}

// The tab's content, scrollable. h: { run, deep, copy, handles }
export function checkPane(chk, t, ts, h) {
  let content;
  if (chk.status === "idle") {
    const option = (id, label, onClick, text, color, focus) =>
      v_flex()
        .gap(6)
        .px(14)
        .py(12)
        .rounded(R(6))
        .border_1()
        .border_color(t.border)
        .bg(t.raised)
        .child(h_flex().child(button(id, label, onClick, t, ts, false, false, focus)))
        .child(div().text_size(ts.small).text_color(color ?? t.muted).child(text));
    content = [
      div().text_color(t.foreground).child("How do you want to check this skill?"),
      note("The skill's repository is downloaded to a temporary folder, scanned and deleted. Nothing is installed or run.", t, ts),
      option(
        "sg-check-static",
        "Check",
        (_e, cx) => h.run(cx),
        "A static scan by SkillSpector. Takes a few seconds. No skill content is sent to any model.",
        null,
        { handle: h.handles.run, index: 1 },
      ),
      option(
        "sg-check-deep-first",
        chk.armed ? "Send files to Claude" : "Deep check (Claude)",
        (_e, cx) => h.deep(cx),
        chk.armed
          ? "Skill files will be sent to Anthropic through your Claude login and use your quota. Click again to run."
          : "The static scan plus a reading by Claude. Takes a few minutes. Skill files are sent to Anthropic through your Claude login and use your quota.",
        chk.armed ? t.working : null,
        { handle: h.handles.deep, index: 2 },
      ),
    ];
  } else if (chk.status === "running") {
    content = [
      h_flex().gap(8).items_center().text_color(t.muted).child(spinner(t)).child("Scanning with SkillSpector…"),
      note("This window stays open until the check is done, so the result is not lost.", t, ts, t.dim),
    ];
  } else if (chk.status === "error") {
    content = [div().text_color(DANGER_TEXT).child(chk.error)];
    if (chk.kind === "missing") {
      content.push(
        note("Install it once, then press Check skill again:", t, ts),
        markdownView("sg-check-install", `\`\`\`\n${INSTALL_COMMAND}\n\`\`\``),
        h_flex().child(button("sg-check-copy", "Copy command", (_e, cx) => h.copy(cx), t, ts)),
        note("It needs Python 3.13 and pipx. Nothing is installed by this mod.", t, ts, t.dim),
      );
    }
  } else {
    content = [report(chk, t, ts, h)];
  }
  const body = v_flex().id("sg-check-body").absolute().inset_0().overflow_y_scroll().px(20).py(16).gap(12).children(content);
  return div()
    .flex_1()
    .min_w(0)
    .min_h(0)
    .relative()
    .child(body)
    .child(Scrollbar.vertical("sg-check-body").absolute().inset_0());
}
