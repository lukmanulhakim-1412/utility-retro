import assert from "node:assert/strict";
import { normalizeUrl, buildOpenArgs, buildDirectLaunch, pickProfileDir, cleanProfiles, profileLabel, profilesFor, applyProfiles, parseLocalState, filterTools, applyCategories, moveItem, cleanData, validateTool, saveTool, removeTool, defaultData, domainOf } from "./model.js";

assert.equal(normalizeUrl("github.com/x"), "https://github.com/x");
assert.equal(normalizeUrl("javascript:alert(1)"), "");
assert.equal(normalizeUrl("file:///etc/passwd"), "");
assert.equal(normalizeUrl("has space.com"), "");
assert.equal(normalizeUrl(""), "");
assert.equal(domainOf("https://www.example.com/a"), "example.com");

assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "brave", profile: "Profile 1" }),
  ["-na", "Brave Browser", "--args", "--profile-directory=Profile 1", "https://a.io"]);
assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "brave", profile: "" }), ["-a", "Brave Browser", "https://a.io"]);
assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "brave", profile: "--evil" }), ["-a", "Brave Browser", "https://a.io"]);
assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "default" }), ["https://a.io"]);
assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "safari", profile: "x" }), ["-a", "Safari", "https://a.io"]);
assert.deepEqual(buildOpenArgs({ url: "https://a.io", browser: "firefox", profile: "work" }), ["-na", "Firefox", "--args", "-P", "work", "https://a.io"]);
assert.equal(buildOpenArgs({ url: "nope nope", browser: "brave" }), null);
assert.deepEqual(buildDirectLaunch({ url: "https://a.io", browser: "brave", profile: "Profile 1" }),
  { app: "Brave Browser", bin: "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser", args: ["--profile-directory=Profile 1", "https://a.io"] });
assert.equal(buildDirectLaunch({ url: "https://a.io", browser: "safari", profile: "x" }), null);
assert.equal(buildDirectLaunch({ url: "https://a.io", browser: "brave", profile: "" }), null);
const plist = [{ dir: "Default", name: "Person 1" }, { dir: "Profile 1", name: "Work" }];
assert.equal(pickProfileDir(plist, "work"), "Profile 1");
assert.equal(pickProfileDir(plist, "Profile 1"), "Profile 1");
assert.equal(pickProfileDir(plist, "Other"), "Other");
assert.equal(pickProfileDir(null, "Work"), "Work");

const state = JSON.stringify({ profile: { info_cache: { "Profile 2": { name: "Kantor" }, Default: { name: "Pribadi" }, "Profile 10": { name: "X" } } } });
assert.deepEqual(parseLocalState(state).map(p => p.dir), ["Default", "Profile 2", "Profile 10"]);
assert.deepEqual(parseLocalState("not json"), []);

const d = cleanData({ categories: ["A", "A", " B "], tools: [
  { id: "1", name: "x", url: "x.com", category: "A" }, { id: "1", name: "dup", url: "y.com" }, { name: "", url: "z.com" }, { name: "bad", url: "ftp://z" } ] });
assert.deepEqual(d.categories, ["A", "B"]);
assert.equal(d.tools.length, 1);
assert.equal(d.tools[0].url, "https://x.com");
assert.equal(filterTools(d.tools, "all").length, 1);
assert.equal(filterTools(d.tools, "B").length, 0);

assert.equal(validateTool({ name: "", url: "a.com", browser: "brave" }, []), "Name can't be empty");
assert.equal(validateTool({ name: "n", url: "bad url", browser: "brave" }, []), "Link must be a valid http(s) address");
assert.equal(validateTool({ name: "n", url: "a.com", browser: "brave", category: "Z" }, ["A"]), "Unknown category");
assert.equal(validateTool({ name: "n", url: "a.com", browser: "brave", category: "A" }, ["A"]), null);

let data = { categories: ["A", "B"], tools: [{ id: "1", name: "n", url: "https://a.com", browser: "brave", profile: "", category: "A" }] };
data = saveTool(data, { id: "2", name: "m", url: "b.com", browser: "arc", category: "B" });
assert.equal(data.tools.length, 2);
data = saveTool(data, { id: "2", name: "m2", url: "b.com", browser: "arc", category: "B" });
assert.equal(data.tools.length, 2);
assert.equal(data.tools[1].name, "m2");
data = removeTool(data, "1");
assert.equal(data.tools.length, 1);

const renamed = applyCategories({ categories: ["A", "B"], tools: [{ ...data.tools[0], category: "B" }] }, ["A", "C"], [{ from: "B", to: "C" }]);
assert.equal(renamed.tools[0].category, "C");
const dropped = applyCategories({ categories: ["A", "B"], tools: [{ ...data.tools[0], category: "B" }] }, ["A"]);
assert.equal(dropped.tools[0].category, "");

assert.deepEqual(moveItem(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
assert.deepEqual(moveItem(["a", "b", "c"], 0, -1), ["a", "b", "c"]);
assert.equal(defaultData().tools.length, 3);
assert.equal(defaultData().profiles.length, 2);
assert.equal(cleanData({ tools: [] }).profiles.length, 2);
assert.equal(cleanData({ profiles: [] }).profiles.length, 0);
const pf = cleanProfiles([{ name: "Work", dir: "Profile 1", browser: "brave" }, { name: "Dup", dir: "Profile 1", browser: "brave" }, { name: "", dir: "x" }, { name: "Bad", dir: "--x" }]);
assert.equal(pf.length, 1);
const pd = { profiles: pf };
assert.equal(profileLabel(pd, { browser: "brave", profile: "Profile 1" }), "Work");
assert.equal(profileLabel(pd, { browser: "brave", profile: "Profile 9" }), "Profile 9");
assert.equal(profileLabel(pd, { browser: "brave", profile: "" }), "");
assert.equal(profilesFor(pd, "chrome").length, 0);
assert.equal(applyProfiles({ tools: [] }, [{ name: "A", dir: "Default" }]).profiles[0].browser, "brave");
assert.equal(applyCategories({ categories: [], tools: [], profiles: pf }, ["A"]).profiles.length, 1);
console.log("tools model: ok");
