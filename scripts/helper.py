#!/usr/bin/env python3
"""Small JSON helpers for sync.sh, install.sh and uninstall.sh (Python 3 standard library only).

  helper.py keys-extract <live keys.json> <out keys.json>
  helper.py keys-merge   <repo keys.json> <home keys.json> <record.json>   (asks on conflicts)
  helper.py keys-unmerge <home keys.json> <record.json>     (removes only keys the install added)
  helper.py settings-extract <live settings.json> <out settings.example.json>
  helper.py settings-merge   <settings.example.json> <home settings.json> <record.json>
  helper.py settings-unmerge <home settings.json> <record.json>
  helper.py privacy <repo folder>
"""
import json, os, re, sys

LAYOUT = "utility-retro"
# Keys that belong to this setup: sections of its mods, and global keys that open them.
OWN_SECTION = re.compile(r"^mod:(utility-retro-[\w-]+|agent-usage|file-editor|editor-links|git-panel|git-diff)(\s|$)")
OWN_ACTION = re.compile(r"^mod\.open:(utility-retro-[\w-]+|agent-usage|file-editor|git-panel|git-diff)$")


def load(path, default=None):
    if not os.path.exists(path):
        return default
    with open(path, encoding="utf-8") as f:
        return json.load(f)


def save(path, data):
    tmp = path + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(data, f, indent=2, ensure_ascii=False)
        f.write("\n")
    os.replace(tmp, path)


def keys_extract(live, out):
    data = load(live, {})
    own = {}
    for section, binds in data.items():
        if OWN_SECTION.match(section):
            own[section] = binds
        elif isinstance(binds, dict):
            picked = {k: v for k, v in binds.items() if isinstance(v, str) and OWN_ACTION.match(v)}
            if picked:
                own[section] = picked
    save(out, own)


def ask(question):
    if not sys.stdin.isatty():
        return False
    try:
        return input(question + " [y/N] ").strip().lower() in ("y", "yes")
    except EOFError:
        return False


def keys_merge(repo, home, record):
    ours = load(repo, {})
    done = load(record, {}) or {}
    theirs = load(home, None)
    if theirs is None:
        print("  keys.json: none yet, so nothing is merged. Herdr writes its defaults on start;")
        print("  run install.sh again after the first start to add this layout's keys.")
        return
    added = kept = replaced = 0
    for section, binds in ours.items():
        target = theirs.setdefault(section, {})
        for key, action in binds.items():
            if key not in target:
                target[key] = action; added += 1
                done.setdefault(section, {})[key] = action
            elif target[key] == action:
                continue
            elif ask(f"  [{section}] {key} is bound to {target[key]!r}. Replace it with {action!r}?"):
                done.setdefault("replaced", {}).setdefault(section, {})[key] = target[key]
                target[key] = action; replaced += 1
                done.setdefault(section, {})[key] = action
            else:
                kept += 1
                print(f"  kept your {key} in [{section}] ({target[key]!r}); {action!r} is not bound")
    save(home, theirs)
    save(record, done)
    print(f"  keys.json: {added} added, {replaced} replaced, {kept} kept as they were")


def keys_unmerge(home, record):
    done = load(record, None)
    theirs = load(home, None)
    if theirs is None or not done:
        return
    old = done.pop("replaced", {})
    removed = restored = 0
    for section, binds in done.items():
        target = theirs.get(section)
        if not isinstance(target, dict):
            continue
        for key, action in binds.items():
            if target.get(key) != action:
                continue  # changed since the install: yours now
            if key in old.get(section, {}):
                target[key] = old[section][key]; restored += 1
            else:
                del target[key]; removed += 1
        if not target and section.startswith("mod:"):
            del theirs[section]
    save(home, theirs)
    print(f"  keys.json: {removed} keys removed, {restored} put back as they were")


def settings_extract(live, out):
    data = load(live, {})
    block = (data.get("layouts") or {}).get(LAYOUT, {})
    save(out, {"layouts": {LAYOUT: block}})


def settings_merge(example, home, record):
    ours = load(example, {})
    theirs = load(home, {}) or {}
    layouts = theirs.setdefault("layouts", {})
    if LAYOUT in layouts:
        print("  settings.json: layout options already there, left as they are")
        return
    layouts[LAYOUT] = ours.get("layouts", {}).get(LAYOUT, {})
    save(home, theirs)
    save(record, {"added": True})
    print("  settings.json: layout options added")


def settings_unmerge(home, record):
    if not (load(record, {}) or {}).get("added"):
        return
    theirs = load(home, None)
    if not theirs or LAYOUT not in (theirs.get("layouts") or {}):
        return
    del theirs["layouts"][LAYOUT]
    if not theirs["layouts"]:
        del theirs["layouts"]
    save(home, theirs)
    print("  settings.json: layout options removed")


# Things that must never reach the public repo. (pattern, files allowed to contain it)
# Generic checks live here. Your own words (names, hosts, machines) go in a file outside the repo,
# one regular expression per line: $HERDR_APP_HOME/.utility-retro-private (see load_private()).
PRIVATE = [
    (r"/Users/(?!me\b|x\b|<|\.\.\.|\w*\s)[A-Za-z]", ()),
    (r"/home/(?!me\b|x\b|vscode/|end/|<|\.\.\.)[a-z][\w-]*/", ()),
    (r"gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|sk-[A-Za-z0-9_-]{20,}|AKIA[0-9A-Z]{16}|xox[abp]-[A-Za-z0-9-]{10,}", ()),
    (r"-----BEGIN [A-Z ]*PRIVATE KEY-----", ()),
    (r"gemini:\s*true|notifier:\s*true", ()),
]
# Files where an everyday word can match a private one (an icon named after a framework, a word list).
ALLOW_ANY = ("mods/agent-usage/alias.js", "mods/utility-retro-files/icon-map.js")


def load_private():
    home = os.environ.get("HERDR_APP_HOME") or os.path.expanduser("~/.config/herdr-app")
    path = os.path.join(home, ".utility-retro-private")
    if not os.path.exists(path):
        return []
    out = []
    for line in open(path, encoding="utf-8"):
        line = line.strip()
        if line and not line.startswith("#"):
            out.append((line, ALLOW_ANY))
    return out


PRIVATE_PATHS = [".kiro", "data", "layouts/.state", "shared.json", "view.json", "tools/herdr-notifier"]
EXTRA = []
WINDOWS_USERS = re.compile(r"[A-Za-z]:/Users|/c/Users|C:\\\\Users")


def privacy(root):
    global EXTRA
    EXTRA = load_private()
    bad = []
    for p in PRIVATE_PATHS:
        if os.path.exists(os.path.join(root, p)):
            bad.append(f"{p}: must not be in the repo")
    for dirpath, dirs, files in os.walk(root):
        dirs[:] = [d for d in dirs if d != ".git"]
        for f in files:
            path = os.path.join(dirpath, f)
            rel = os.path.relpath(path, root)
            if rel == "scripts/helper.py" or f.endswith((".png", ".ttf", ".otf")):
                continue
            try:
                text = open(path, encoding="utf-8").read()
            except (UnicodeDecodeError, OSError):
                continue
            for n, line in enumerate(text.splitlines(), 1):
                clean = WINDOWS_USERS.sub("", line)
                for pattern, allowed in PRIVATE + EXTRA:
                    if rel in allowed:
                        continue
                    if re.search(pattern, clean):
                        bad.append(f"{rel}:{n}: {line.strip()[:120]}")
    if bad:
        print("privacy check FAILED:")
        print("\n".join("  " + b for b in bad))
        sys.exit(1)
    print("privacy check passed")


if __name__ == "__main__":
    cmd, *args = sys.argv[1:] or ["help"]
    fn = {"keys-extract": keys_extract, "keys-merge": keys_merge, "keys-unmerge": keys_unmerge,
          "settings-extract": settings_extract, "settings-merge": settings_merge,
          "settings-unmerge": settings_unmerge, "privacy": privacy}.get(cmd)
    if not fn:
        print(__doc__); sys.exit(2)
    fn(*args)
