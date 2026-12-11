#!/bin/sh
# Install the herdr-provider-menu mods on the machine that runs the herdr-app
# window. Usage (from a checkout of this repo):  sh scripts/p1-install.sh
# Idempotent: safe to re-run. File work only; needs python3.
# Two packages, four mods:
#   provider-menu/mods/provider-menu   the docked 280px panel
#   agent-menu/mods/agent-menu         the + popup with cc-switch submenus
#   agent-menu/mods/my-tabs            tabs clone wiring + to that popup
#   agent-menu/mods/provider-menu-tabs sheet-tabs clone wiring + to that popup
# Plus the layout work: a once-created main clone named after you (panel
# docked under the tab bar, which spans it; the sheet-era bar carries its
# own Providers button, tabs-era layouts get a reopen pill), the panel
# docked into your other personal layouts, and the alt-p / cmd-shift-b
# toggle key. Herdr reloads keys.json live.
set -eu

CFG="${HERDR_APP_HOME:-$HOME/.config/herdr-app}"
ROOT=$(CDPATH= cd -- "$(dirname -- "$0")/.." && pwd)
MODS="$CFG/mods"

echo "app home: $CFG"

# --- 1. copy the four mods (plain copy is the official install flow) ---------
# Both tab-bar forks always install (my-tabs = the tabs-era fork, frozen;
# provider-menu-tabs = the sheet-tabs-era fork): they are place:none inert
# unless a layout names them, so carrying both costs nothing and every
# layout's reference resolves on every machine.
for pair in "provider-menu/mods/provider-menu:herdr-provider-menu" "agent-menu/mods/agent-menu:herdr-provider-menu" "agent-menu/mods/my-tabs:herdr-provider-menu" "agent-menu/mods/provider-menu-tabs:agent-menu"; do
  m=${pair%%:*}
  mark=${pair##*:}
  name=${m##*/}
  if [ -d "$MODS/$name" ] && ! cmp -s "$ROOT/$m/main.js" "$MODS/$name/main.js"; then
    if grep -q "$mark" "$MODS/$name/main.js" 2>/dev/null; then
      echo "  [$name] updating (was an earlier copy of ours)"
    else
      echo "  [$name] name taken by a mod that is not ours — rename it first:" >&2
      echo "      mv '$MODS/$name' '$MODS/$name.old'" >&2
      exit 1
    fi
  fi
  mkdir -p "$MODS/$name"
  cp "$ROOT/$m"/* "$MODS/$name/"
done
grep -q "herdr-provider-menu" "$MODS/agent-menu/main.js" && echo "  agent-menu: ours ✓"
grep -q 'mod: "agent-menu"' "$MODS/my-tabs/main.js" && echo "  my-tabs opens agent-menu ✓"
grep -q 'mod: "agent-menu"' "$MODS/provider-menu-tabs/main.js" && echo "  provider-menu-tabs opens agent-menu ✓"
grep -q 'id("provider-menu")' "$MODS/provider-menu/main.js" && echo "  provider-menu: ours ✓"

# --- 2. layouts ---------------------------------------------------------------
# main-providers.json is GENERATED here from Herdr's own shipped main.json
# (the app keeps that pristine and refreshes it on every Herdr update), so
# `git pull && sh scripts/p1-install.sh` is the whole update story: no layout
# file ships in this repo, nothing to copy by hand, no drift.
# Never touch Herdr's shipped layouts (main/terminals/win98): an edited
# shipped file is moved aside by the app on next start as <name>-edited(-N)
# and proliferates copies. Personal layouts only get the panel + pill.
echo "layouts:"
python3 - "$CFG/layouts" <<'EOF'
import glob, json, os, subprocess, sys
d = sys.argv[1]
SHIPPED = {"main", "terminals", "win98"}          # herdr's own (src/window.rs LAYOUTS)
# A user-owned main clone: named after the person, created once, theirs from
# then on (the same contract as the my-tabs fork). Legacy installs under the
# product-y name "main-providers" migrate to it, tweaks and click state kept.
user = "".join(c for c in (os.environ.get("USER") or os.environ.get("LOGNAME") or "")
               if c.isalnum() or c in "-_") or "mine"
NAME = "main-" + user
LEGACY = "main-providers"
PANEL = {"id": "provider-menu-panel", "type": "block", "size": {"px": 280}, "min": 200,
         "content": {"mod": "provider-menu"}}
PILL = {"id": "provider-toggle", "type": "block", "size": {"px": 104},
        "content": {"mod": "provider-menu", "props": {"role": "toggle"}}}

def shared():
    try:
        return json.load(open(os.path.normpath(os.path.join(d, "..", "shared.json"))))
    except Exception:
        return {}
def save_shared(s):
    try:
        json.dump(s, open(os.path.normpath(os.path.join(d, "..", "shared.json")), "w"))
    except Exception:
        pass
def app_version():
    try:
        v = subprocess.run(["herdr-app", "--version"], capture_output=True, text=True, timeout=5)
        return (v.stdout or v.stderr).strip().splitlines()[-1] if v.returncode == 0 else ""
    except Exception:
        return ""

# lineage: the shipped layout a file descends from. App clones carry a
# cloned_from marker; files without one (hand-made, or the app's
# "<name>-edited" aside copies of main) are treated as main-shaped.
def lineage(path):
    try:
        return (json.load(open(path)).get("cloned_from") or {}).get("name") or ""
    except Exception:
        return "?"

# the app's own factory registry (installed.json, refreshed on every Herdr
# start): which layout names the current Herdr ships and each one's content
# fingerprint. Reading it instead of hardcoding names is what makes a
# factory rename visible here at all.
def installed_fps():
    try:
        rec = json.load(open(os.path.join(d, "..", "installed.json")))
        return {k[len("layout:"):]: (v or {}).get("json") for k, v in rec.items()
                if k.startswith("layout:") and isinstance(v, dict)}
    except Exception:
        return {}

# content.mod names of a layout, with the clones' deliberate fork
# substitutions (my-tabs -> tabs, provider-menu-tabs -> sheet-tabs) folded
# back so factory-vs-clone diffs stay honest.
def modset(n, acc):
    if isinstance(n, dict):
        c = n.get("content")
        if isinstance(c, dict) and isinstance(c.get("mod"), str):
            acc.add({"my-tabs": "tabs", "provider-menu-tabs": "sheet-tabs"}.get(c["mod"], c["mod"]))
        for ch in n.get("children", []):
            modset(ch, acc)
    elif isinstance(n, list):
        for ch in n:
            modset(ch, acc)

def body_spot(doc):
    # The work column's body row (factory id "work-body"): [left margin,
    # sheet area, right margin]. The panel slides in before the trailing
    # margin, inside the same insets as the Files/Changes column.
    def visit(n):
        if isinstance(n, dict):
            if n.get("id") == "work-body" and n.get("type") == "row" and isinstance(n.get("children"), list):
                return n
            for ch in n.get("children", []):
                hit = visit(ch)
                if hit is not None:
                    return hit
        elif isinstance(n, list):
            for ch in n:
                hit = visit(ch)
                if hit is not None:
                    return hit
        return None
    return visit(doc)

def in_body(body):
    return any(isinstance(ch, dict) and isinstance(ch.get("content"), dict)
               and ch["content"].get("mod") == "provider-menu" for ch in body.get("children", []))

def stamp_boundary(body):
    # The panel boundary gets the factory's own divider treatment (the
    # Files/Changes panel edge carries the same line): a visible border
    # with hover/active accent, which is also the drag affordance. The
    # factory marks its chrome rows non-resizable (work-body among them),
    # and a non-resizable row renders no drag handle — the divider line
    # paints, but there is no hover, no resize cursor, no drag. With the
    # panel docked the row owns a user boundary, so the clone turns the
    # flag back on.
    body.setdefault("divider", {"width": 1, "color": "border", "hover": "accent", "active": "accent"})
    body["resizable"] = True

def dock_into(doc):
    body = body_spot(doc)
    if body is None or in_body(body):
        return False
    stamp_boundary(body)
    kids = body["children"]
    at = len(kids)
    if at > 0 and isinstance(kids[-1], dict) and str(kids[-1].get("id", "")).endswith("-margin"):
        at -= 1
    kids.insert(at, json.loads(json.dumps(PANEL)))
    return True

def migrate_root_panel(doc):
    # 2026-12-08: layouts the earlier sheet shape docked as a root-level
    # third column move under the tab bar (the bar spans them again). Only
    # the installer's own block moves — a provider-menu panel with our id
    # sitting directly in the root's children — and only into a work-body
    # row; anything hand-made keeps its place.
    kids = doc.get("children") if isinstance(doc.get("children"), list) else []
    at = next((i for i, ch in enumerate(kids)
               if isinstance(ch, dict) and ch.get("id") == "provider-menu-panel"
               and isinstance(ch.get("content"), dict) and ch["content"].get("mod") == "provider-menu"), None)
    if at is None:
        return False
    panel = kids.pop(at)
    body = body_spot(doc)
    if body is None or in_body(body):
        kids.insert(at, panel)
        return False
    stamp_boundary(body)
    bk = body["children"]
    spot = len(bk) - (1 if bk and isinstance(bk[-1], dict) and str(bk[-1].get("id", "")).endswith("-margin") else 0)
    bk.insert(spot, panel)
    return True

def unwrap_pill(doc):
    # The pill row this installer wrapped around a provider-menu-tabs bar
    # comes out: the bar's own Providers button covers it. Only the exact
    # wrapped shape (a tabs-row holding the fork and the toggle pill) is
    # touched — hand-made rows keep.
    def visit(n):
        if isinstance(n, dict):
            kids = n.get("children")
            if isinstance(kids, list):
                for i, ch in enumerate(kids):
                    if (isinstance(ch, dict) and ch.get("id") == "tabs-row" and ch.get("type") == "row"
                            and isinstance(ch.get("children"), list) and len(ch["children"]) == 2
                            and isinstance(ch["children"][0], dict) and isinstance(ch["children"][0].get("content"), dict)
                            and ch["children"][0]["content"].get("mod") == "provider-menu-tabs"
                            and isinstance(ch["children"][1], dict) and isinstance(ch["children"][1].get("content"), dict)
                            and ch["children"][1]["content"].get("mod") == "provider-menu"
                            and (ch["children"][1].get("content").get("props") or {}).get("role") == "toggle"):
                        fork = ch["children"][0]
                        fork["size"] = {"px": (ch.get("size") or {}).get("px", 46)}
                        kids[i] = fork
                        return True
                for ch in kids:
                    if visit(ch):
                        return True
        elif isinstance(n, list):
            for ch in n:
                if visit(ch):
                    return True
        return False
    return visit(doc)

fps = installed_fps()
created = False

# the app keeps each layout's click state as .state/<layout-name>.json; the
# installer's own files (baselines + the managed manifest) take a namespaced
# subdir of their own, so a layout literally named managed or baseline-<x>
# cannot collide with them
app_state = os.path.join(d, ".state")
st = os.path.join(app_state, "installer")

# migrate the legacy name once
legacy_path = os.path.join(d, LEGACY + ".json")
name_path = os.path.join(d, NAME + ".json")
if NAME != LEGACY and os.path.exists(legacy_path) and not os.path.exists(name_path):
    os.rename(legacy_path, name_path)
    if os.path.exists(os.path.join(app_state, LEGACY + ".json")):
        os.rename(os.path.join(app_state, LEGACY + ".json"), os.path.join(app_state, NAME + ".json"))
    if os.path.exists(os.path.join(st, "baseline-" + LEGACY + ".json")):
        os.rename(os.path.join(st, "baseline-" + LEGACY + ".json"), os.path.join(st, "baseline-" + NAME + ".json"))
    s = shared()
    if s.get("layout") == LEGACY:
        s["layout"] = NAME
        save_shared(s)
    try:
        subprocess.run(["herdr-app", "do", "layout.switch", json.dumps({"name": NAME})],
                       capture_output=True, timeout=8)
    except Exception:
        pass
    print(f"  renamed {LEGACY} -> {NAME} (yours; tweaks and click state kept)")

cur = shared().get("layout") or "main"

# create the user-owned clone once (only when the person sits on shipped main,
# the one layout whose shape we know we fit; win98/terminals are left alone)
if cur == "main" and not os.path.exists(name_path):
    try:
        doc = json.load(open(os.path.join(d, "main.json")))
    except Exception:
        doc = None
        print("  cannot read the shipped main; assuming the pre-0.1.20 shape")
    if doc is not None:
        found = {}
        def locate(n, parent):
            if isinstance(n, dict):
                c = n.get("content")
                if (isinstance(c, dict) and c.get("mod") in ("tabs", "sheet-tabs") and n.get("type") == "block"):
                    found.setdefault(c["mod"], (parent, n))
                    return
                for ch in n.get("children", []):
                    locate(ch, n)
            elif isinstance(n, list):
                for ch in n:
                    locate(ch, parent)
        locate(doc, None)
        # the sheet shape wins if both ever appear (new factories ship only sheet-tabs,
        # pre-0.1.20 factories only tabs)
        pick = "sheet-tabs" if "sheet-tabs" in found else ("tabs" if "tabs" in found else None)
        if pick is None:
            print("  ! shipped main.json has no tabs or sheet-tabs block — no clone created")
        else:
            work_col, tabs_node = found[pick]
            if pick == "sheet-tabs":
                # sheet shape: the provider-menu-tabs fork replaces the
                # sheet-tabs block in place — the fork draws its own Providers
                # button in the bar (the same panelButton as Files/Changes),
                # so no pill row. The panel docks into the work-body row,
                # beside the Files/Changes column: under the bar, which spans
                # it again (2026-12-08 ruling; the root-level third column of
                # the first sheet clone is retired — re-running migrates it).
                bar_px = tabs_node.get("size", {}).get("px", 46)
                fork = json.loads(json.dumps(tabs_node))
                fork["content"]["mod"] = "provider-menu-tabs"
                fork["size"] = {"px": bar_px}
                work_col["children"] = [fork if ch is tabs_node else ch for ch in work_col.get("children", [])]
                if not dock_into(doc) and isinstance(doc.get("children"), list) and not any(
                        isinstance(ch, dict) and isinstance(ch.get("content"), dict) and ch["content"].get("mod") == "provider-menu"
                        for ch in doc["children"]):
                    doc["children"].append(json.loads(json.dumps(PANEL)))
            else:
                bar_px = tabs_node.get("size", {}).get("px", 42)
                work_col["children"] = [ch for ch in work_col.get("children", []) if ch is not tabs_node]
                tabs = json.loads(json.dumps(tabs_node))
                tabs["content"]["mod"] = "my-tabs"
                tabs["size"] = {"weight": 1}
                inner = next((ch for ch in work_col.get("children", [])
                              if isinstance(ch, dict) and ch.get("type") == "row"), None)
                pad, gap = 8, 8
                if inner is not None and ("padding" in inner or "gap" in inner):
                    pad, gap = inner.pop("padding", pad), inner.pop("gap", gap)
                shell = {"id": "shell", "type": "column", "children": [
                    {"id": "tabs-row", "type": "row", "size": {"px": bar_px},
                     "children": [tabs, json.loads(json.dumps(PILL))]},
                    {"id": "body", "type": "row", "padding": pad, "gap": gap,
                     "children": [work_col, json.loads(json.dumps(PANEL))]}]}
                doc["children"] = [shell if ch is work_col else ch for ch in doc.get("children", [])]
            cf = {"name": "main", "version": app_version()}
            if fps.get("main"):
                cf["base_fp"] = fps["main"]
            doc["cloned_from"] = cf
            json.dump(doc, open(name_path, "w"), indent=2)
            created = True
            try:
                os.makedirs(st, exist_ok=True)
                open(os.path.join(st, "baseline-" + NAME + ".json"), "wb").write(open(name_path, "rb").read())
            except Exception:
                pass
            print(f"  built {NAME}.json from the shipped main (created once — now yours)")
elif os.path.exists(name_path):
    print(f"  {NAME}.json exists — kept as yours (refresh: delete it and re-run)")

# factory-drift check: the clone records where it came from (name, version,
# the shipped fingerprint at build time). Re-resolve that against what the
# current Herdr ships and say what moved — a factory rename, real content
# drift, or a layout selection pointing nowhere. Detection and wording only;
# the clone stays the person's either way, and a fresh baseline is skipped.
factory = fps if fps else dict.fromkeys(SHIPPED)   # no registry yet: the known set
if os.path.exists(name_path) and not created:
    try:
        cf = json.load(open(name_path)).get("cloned_from") or {}
    except Exception:
        cf = {}
    fname = cf.get("name")
    if not fname:
        pass   # no lineage marker: not our clone, not ours to judge
    elif fname != "main":
        print(f"  ! {NAME}.json descends from the factory layout {fname!r}, not main — left as yours")
    elif fname not in factory:
        print(f"  ! the factory layout your clone came from ({fname!r}) is not shipped by this Herdr any more (ships: {', '.join(sorted(factory)) or 'none'})")
        print(f"    yours keeps working; to re-base on the new factory main: delete {name_path} and run this script again")
    else:
        base, now_fp = cf.get("base_fp"), fps.get("main")
        if base and now_fp and base != now_fp:
            gained = set()
            try:
                fm, cm = set(), set()
                modset(json.load(open(os.path.join(d, "main.json"))), fm)
                modset(json.load(open(name_path)), cm)
                gained = fm - cm
            except Exception:
                pass
            detail = "factory gained: " + ", ".join(sorted(gained)) if gained else "internal changes only"
            print(f"  ! the factory main changed since your clone was built (clone from v{cf.get('version') or '?'}; {detail})")
            print(f"    yours keeps working; to adopt the new factory shape: delete {name_path} and run this script again")
        elif not base:
            gained = set()
            try:
                fm, cm = set(), set()
                modset(json.load(open(os.path.join(d, "main.json"))), fm)
                modset(json.load(open(name_path)), cm)
                gained = fm - cm
            except Exception:
                pass
            extra = f"; factory gained: {', '.join(sorted(gained))}" if gained else ""
            print(f"  {NAME}.json was built before change tracking (clone from v{cf.get('version') or '?'}{extra})")
            print("    delete it and run this script again to re-base — drift checks start from the rebuild")
        else:
            print(f"  {NAME}.json matches its factory base — no drift")

# the selection pointer must resolve to a shipped layout or a real file;
# after a factory rename it can silently point at nothing.
sel = shared().get("layout")
if sel and sel != "main" and sel not in factory and not os.path.exists(os.path.join(d, sel + ".json")):
    print(f"  ! Herdr's layout selection points at {sel!r}, which resolves to nothing (renamed or removed?)")
    print("    pick one: herdr-app do layout.switch '{\"name\": \"main\"}' — or another layout under layouts/")

# personal layouts: add-only dock + pill. Skipped: herdr's own files, and
# clones of layouts we do not fit (win98 and friends carry their own look).
WIRE = {"tabs": "my-tabs", "sheet-tabs": "provider-menu-tabs"}
def walk(n):
    # per-block wiring (D5): each generation's stock bar becomes its own fork;
    # a layout's shape, structure and lineage are never touched.
    if isinstance(n, dict):
        c = n.get("content")
        if isinstance(c, dict) and c.get("mod") in WIRE:
            c["mod"] = WIRE[c["mod"]]
        for ch in n.get("children", []):
            walk(ch)
    elif isinstance(n, list):
        for ch in n:
            walk(ch)
def has(n, mod, role=None):
    if isinstance(n, dict):
        c = n.get("content")
        if isinstance(c, dict) and c.get("mod") == mod:
            if role is None or (c.get("props") or {}).get("role") == role:
                return True
        return any(has(ch, mod, role) for ch in n.get("children", []))
    if isinstance(n, list):
        return any(has(ch, mod, role) for ch in n)
    return False
def wrap_tabs(n):
    # Only the tabs-era fork gets a pill row: the sheet-era bar draws its own
    # Providers button, so a pill beside it would be a second control.
    if isinstance(n, dict):
        kids = n.get("children")
        if isinstance(kids, list):
            for i, ch in enumerate(kids):
                c = ch.get("content") if isinstance(ch, dict) else None
                if (isinstance(ch, dict) and ch.get("type") == "block"
                        and isinstance(c, dict) and c.get("mod") == "my-tabs"):
                    size = ch.get("size") or {"px": 42 if c.get("mod") == "my-tabs" else 46}
                    tabs = dict(ch)
                    tabs["size"] = {"weight": 1}
                    kids[i] = {"id": "tabs-row", "type": "row", "size": size,
                               "children": [tabs, json.loads(json.dumps(PILL))]}
                    return True
                if wrap_tabs(ch):
                    return True
    elif isinstance(n, list):
        for ch in n:
            if wrap_tabs(ch):
                return True
    return False
def has_id(n, i):
    if isinstance(n, dict):
        if n.get("id") == i:
            return True
        return any(has_id(ch, i) for ch in n.get("children", []))
    if isinstance(n, list):
        return any(has_id(ch, i) for ch in n)
    return False
# baselines whose layout is gone are stale — sweep them so a future layout
# of the same name starts clean (first-install case, not a re-arm)
if os.path.isdir(st):
    for f in sorted(glob.glob(os.path.join(st, "baseline-*.json"))):
        nm = os.path.basename(f)[len("baseline-"):-5]
        if not os.path.exists(os.path.join(d, nm + ".json")):
            try: os.remove(f)
            except Exception: pass

patched = docked = pilled = skipped = kept_wiring = 0
managed = []
for p in sorted(glob.glob(os.path.join(d, "*.json"))):
    base = os.path.basename(p)[:-5]
    if base in SHIPPED:
        continue
    lin = lineage(p)
    if lin in (SHIPPED - {"main"}):
        print(f"  skipped {base}.json — a {lin} layout with its own look; the panel targets the main window")
        skipped += 1
        continue
    try:
        doc = json.load(open(p))
    except Exception as e:
        print("  ?", os.path.basename(p), e)
        continue
    # the B12 ruling (2026-12-06, wired here): the per-block wiring re-runs
    # only when the file is byte-identical to what this installer last wrote
    # for it (the baseline). A layout the person edited keeps its wiring —
    # the add-only steps below still run (they only fill what is missing and
    # move only this installer's own blocks); the baseline stays frozen so
    # the skip is re-reported until the layout is deleted or restored.
    blp = os.path.join(st, "baseline-" + base + ".json")
    had_bl = os.path.exists(blp)
    try:
        unchanged = had_bl and open(p, "rb").read() == open(blp, "rb").read()
    except Exception:
        unchanged = False
    rewire = unchanged or not had_bl
    if had_bl and not unchanged:
        kept_wiring += 1
        print(f"  {base}.json: your edits are kept — the tab-bar wiring is not re-applied (delete the layout or restore it to re-arm the installer)")
    moved = migrate_root_panel(doc)
    unwrapped = unwrap_pill(doc)
    if rewire:
        walk(doc)
    if not has(doc, "provider-menu") and isinstance(doc.get("children"), list):
        if dock_into(doc):
            print(f"  docked provider-menu into {os.path.basename(p)}")
        else:
            doc["children"].append(json.loads(json.dumps(PANEL)))
            print(f"  docked provider-menu into {os.path.basename(p)} (root — no work-body row)")
        docked += 1
    if body_spot(doc) is not None and in_body(body_spot(doc)) and ("divider" not in body_spot(doc) or body_spot(doc).get("resizable") is not True):
        got_divider = "divider" not in body_spot(doc)
        stamp_boundary(body_spot(doc))
        print(f"  {os.path.basename(p)}: the panel boundary got the divider (drag affordance)" if got_divider
              else f"  {os.path.basename(p)}: the panel boundary became draggable (the row's resizable flag is on)")
    # The row's resizable flag turns every adjacent-pair divider in it into a
    # drag handle, and the trailing 8px margin after the panel made the
    # panel's RIGHT edge one too — a handle against the window edge, where
    # nothing useful can drag. Hide the margin: a hidden child drops out of
    # the divider walk (a last visible child has no divider after it), the
    # panel hugs the window edge, and the useful boundary — the panel's
    # left one, against the sheet — stays the only handle. Reversible: the
    # margin block stays in the file, hidden.
    body = body_spot(doc)
    if body is not None and in_body(body):
        kids = body.get("children", [])
        at = next((i for i, ch in enumerate(kids)
                   if isinstance(ch, dict) and ch.get("id") == "provider-menu-panel"), None)
        if at is not None and at + 1 < len(kids):
            nxt = kids[at + 1]
            if isinstance(nxt, dict) and str(nxt.get("id", "")).endswith("-margin") and nxt.get("hidden") is not True:
                nxt["hidden"] = True
                print(f"  {os.path.basename(p)}: the {nxt.get('id')} margin hides — the panel hugs the window edge, no drag handle on its right")
    if moved:
        print(f"  {os.path.basename(p)}: the panel moved under the tab bar (the bar spans it again)")
    if unwrapped:
        print(f"  {os.path.basename(p)}: the pill came out — the bar's own Providers button covers it")
    if has(doc, "provider-menu") and not has(doc, "provider-menu", "toggle") and not has(doc, "provider-menu-tabs") and wrap_tabs(doc):
        print(f"  added the reopen pill to {os.path.basename(p)}")
        pilled += 1
    json.dump(doc, open(p, "w"), indent=2)
    if rewire:
        try:
            os.makedirs(st, exist_ok=True)
            open(blp, "wb").write(open(p, "rb").read())
        except Exception:
            pass
    if has(doc, "my-tabs"):
        patched += 1
    if has_id(doc, "provider-menu-panel"):
        managed.append(base)
print(f"  {patched} personal layout(s) use my-tabs, {docked} docked, {pilled} pilled, {skipped} skipped, {kept_wiring} edited wiring kept this run")
# the managed manifest (建议 7): the sole handoff from the layout walk to the
# key section below — the binding lands exactly on what this loop recorded,
# and the rig reads this file to pin that exclusivity.
try:
    os.makedirs(st, exist_ok=True)
    json.dump(managed, open(os.path.join(st, "managed.json"), "w"))
except Exception as e:
    print(f"  ! could not write the managed manifest ({e}) — the key binding is skipped this run")

# --- the same toggle under a key ------------------------------------------------
# alt-p; cmd-shift-b on macOS, where alt is the option key and option+letter
# types a character. Bound in every personal layout that carries the panel
# under its fixed id (the command needs the id). Herdr reloads keys.json
# live, so the key works as soon as the script has run. An existing binding
# at the key is the person's and is never touched. Neither is a keys.json
# Herdr cannot load: it is left as it is and named below, since a rewrite
# would drop every binding in it (Herdr's own rule for an edited keys file).
key = "cmd-shift-b" if os.uname().sysname == "Darwin" else "alt-p"
VAL = "layout.toggle:provider-menu-panel"
kp = os.path.normpath(os.path.join(d, "..", "keys.json"))
keys = {}
problem = None
if os.path.exists(kp):
    try:
        keys = json.load(open(kp))
        if not isinstance(keys, dict):
            raise ValueError("not a JSON object")
    except Exception as e:
        problem = str(e) or e.__class__.__name__
        keys = {}
if problem is not None:
    print(f"  ! keys.json left untouched — Herdr cannot load it ({problem}); every binding in it is still there")
    print(f"    fix that error (Herdr writes keys.error when it rejects the file), then run this script again to bind {key}")
    print(f"    by hand instead: \"{key}\": \"{VAL}\" in a \"layout:<name>\" section")
else:
    moved = False
    leg = keys.get("layout:" + LEGACY)       # the package template's old section name
    if isinstance(leg, dict):
        for k in [k for k, v in leg.items() if v == VAL]:
            del leg[k]
            moved = True
        if not leg:
            del keys["layout:" + LEGACY]
    # the manifest is the only input here (建议 7): a handoff that is not a
    # clean list of names fails loudly and binds nothing, rather than
    # guessing at the set of layouts that carry the panel
    handoff = None
    try:
        handoff = json.load(open(os.path.join(st, "managed.json")))
        if not (isinstance(handoff, list) and all(isinstance(x, str) for x in handoff)):
            raise ValueError("not a list of layout names")
    except Exception as e:
        print(f"  ! the managed manifest is unreadable ({e}) — no key binding this run; re-run the installer — it rewrites the manifest right after the layouts section prints")
    if handoff is not None:
        bound = kept = 0
        for name in handoff:
            sec = keys.setdefault("layout:" + name, {})
            if not isinstance(sec, dict):
                print(f"  ! keys.json 'layout:{name}' is not an object — left alone")
                continue
            if key in sec and sec[key] != VAL:
                kept += 1
                continue
            if sec.get(key) != VAL:
                sec[key] = VAL
                bound += 1
        if bound or moved:
            json.dump(keys, open(kp, "w"), indent=2)
        msg = f"  key {key} -> {VAL}: bound in {bound} layout section(s)"
        if moved:
            msg += ", moved out of the old layout:main-providers section"
        if kept:
            msg += f", kept an existing binding of yours in {kept}"
        print(msg)
EOF

# --- 3. layout selection ------------------------------------------------------
# Sitting on shipped main -> switch to the user-owned clone (live if Herdr
# runs, else at next start). Other shipped layouts (win98, terminals) are a
# deliberate choice: the clone is ready but never switched to behind the
# person's back. Personal layouts keep the selection: the panel docks into them.
echo "layout selection:"
python3 - "$CFG" <<'EOF'
import json, os, subprocess, sys
cfg = sys.argv[1]
user = "".join(c for c in (os.environ.get("USER") or os.environ.get("LOGNAME") or "")
               if c.isalnum() or c in "-_") or "mine"
NAME = "main-" + user
try:
    cur = json.load(open(os.path.join(cfg, "shared.json"))).get("layout") or "main"
except Exception:
    cur = "main"
if cur == NAME:
    print(f"  already on {NAME}")
    sys.exit(0)
if cur not in ("main", "terminals", "win98"):
    print(f"  kept your layout {cur!r} — the panel is docked into it")
    sys.exit(0)
if cur != "main":
    print(f"  kept {cur} (a deliberate choice); {NAME} is ready — switch with:")
    print("    herdr-app do layout.switch '{\"name\": \"%s\"}'" % NAME)
    sys.exit(0)
try:
    ran = subprocess.run(["herdr-app", "do", "layout.switch", json.dumps({"name": NAME})],
                         capture_output=True, text=True, timeout=8)
except Exception:
    ran = None
if ran is not None and ran.returncode == 0:
    print(f"  switched {cur} -> {NAME} (live)")
else:
    try:
        p = os.path.join(cfg, "shared.json")
        d = json.load(open(p))
        d["layout"] = NAME
        json.dump(d, open(p, "w"))
        print(f"  {cur} -> {NAME} at next start (Herdr is not running)")
    except Exception as e:
        print(f"  ! could not switch off {cur}: {e} — switch by hand:")
        print("    herdr-app do layout.switch '{\"name\": \"%s\"}'" % NAME)
EOF
# --- 4. key check ---------------------------------------------------------------
# The toggle key needs all of these to hold; each is checked and the failing
# one is named: the binding sits in keys.json under a section for a layout
# that carries the panel, keys.json parses (Herdr writes keys.error when it
# does not), and the layout Herdr shows is one of those sections. Herdr
# reloads keys.json live, so no restart is involved anywhere below.
echo "key check:"
python3 - "$CFG" <<'EOF'
import glob, json, os, subprocess, sys
cfg = sys.argv[1]
KEY = "cmd-shift-b" if os.uname().sysname == "Darwin" else "alt-p"
VAL = "layout.toggle:provider-menu-panel"

def run(*a):
    try:
        r = subprocess.run(a, capture_output=True, text=True, timeout=8)
        return r if r.returncode == 0 else None
    except Exception:
        return None

shown = None
st = run("herdr-app", "status")
if st is not None:
    try:
        d = json.loads(st.stdout)
        shown = d.get("layout")
        for e in d.get("errors") or []:
            print(f"  ! Herdr reports: {e}")
    except Exception:
        pass
v = run("herdr-app", "--version")
ver = v.stdout.strip().splitlines()[-1] if v else "herdr-app CLI not on PATH"
print(f"  {ver}"
      + (f", showing layout {shown!r}" if shown else " — not running, file checks only"))

err = os.path.join(cfg, "keys.error")
if os.path.exists(err):
    print(f"  ! Herdr rejected keys.json: {open(err).read().strip()}")
try:
    keys = json.load(open(os.path.join(cfg, "keys.json")))
    if not isinstance(keys, dict):
        raise ValueError("not an object")
    keys_loaded = True
except Exception as e:
    keys = {}
    keys_loaded = False
    print(f"  ! keys.json does not parse: {e}")

def has_id(n, i):
    if isinstance(n, dict):
        if n.get("id") == i:
            return True
        return any(has_id(c, i) for c in n.get("children", []))
    if isinstance(n, list):
        return any(has_id(c, i) for c in n)
    return False

sections = []
for p in sorted(glob.glob(os.path.join(cfg, "layouts", "*.json"))):
    base = os.path.basename(p)[:-5]
    if base in ("main", "terminals", "win98"):
        continue
    try:
        doc = json.load(open(p))
    except Exception:
        continue
    if has_id(doc, "provider-menu-panel") and (keys.get("layout:" + base) or {}).get(KEY) == VAL:
        sections.append(base)
if not sections:
    if keys_loaded:
        print(f"  ! the {KEY} binding is missing from keys.json (run this script again)")
    else:
        print(f"  ! the {KEY} binding is not added while keys.json does not load: fix the file, then run this script again")
elif shown is not None and shown not in sections:
    print(f"  ! the binding covers {', '.join(sections)} but Herdr shows {shown!r} — switch with:")
    print("    herdr-app do layout.switch '{\"name\": \"%s\"}'" % sections[0])
else:
    print(f"  {KEY} is bound in {', '.join(sections)}; all checks pass — it should toggle the panel now")
    if os.uname().sysname == "Darwin":
        print(f"  still nothing? a mac shortcut may grab {KEY} first (System Settings > Keyboard > Keyboard Shortcuts),")
        print( "  or move the binding to another key in keys.json — Herdr reloads it live")
EOF
