#!/usr/bin/env python3
"""Rebuild every public/amiga-adf template with third-party/amiga-adf/build_adf.py into a SCRATCH dir.

  python3 tools/adf-rebuild-all.py --out DIR [--only KEY] [--failed]

Copies public/amiga-adf/manifest.json to DIR/manifest.json (public/ is never written), derives the
build_adf.py arguments from each manifest entry (target, slot sizes, companion rows, player, native) and
its provenWith module, and runs build_adf.py --publish DIR --publish-name KEY. One verdict row per key is
written to DIR/rebuild-verdicts.json as each finishes; finished OK rows are skipped (resumable).
Module path: files named provenWith.name under public/data/songs, test-data, third-party whose size is
provenWith.bytes; several with identical content -> first sorted; differing content -> AMBIGUOUS row.
Companion templates stage from the module's original directory (siblings are the companions), or from a temp
dir with their one companion when several songs share the directory; others from a temp dir holding only the module. Exit 1 if any row is not OK (OK = rc 0 and authorSlot + scrollSlot).
"""
import argparse, hashlib, json, os, shutil, subprocess, sys, tempfile, time

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public", "amiga-adf")
BUILD = os.path.join(ROOT, "third-party", "amiga-adf", "build_adf.py")
SEARCH = [os.path.join(ROOT, d) for d in ("public/data/songs", "test-data", "third-party")]
DEFAULT_SLOT = 224 * 1024  # build_adf.SLOT_BYTES
NATIVE_KEYS = {"Protracker4": "pt4"}  # shortcut: only native template today; read build_adf.NATIVE if more appear


def find_modules(names):
    hits = {n: [] for n in names}
    for root in SEARCH:
        for d, dirs, files in os.walk(root):
            dirs[:] = [x for x in dirs if x not in ("node_modules", ".git", "build")]
            for f in files:
                if f in hits:
                    hits[f].append(os.path.join(d, f))
    return hits


def pick(entry, cands):
    ok = sorted(p for p in cands if os.path.getsize(p) == entry["provenWith"]["bytes"])
    if not ok:
        return None, cands
    if len({hashlib.sha256(open(p, "rb").read()).hexdigest() for p in ok}) > 1:
        return None, ok
    return ok[0], ok


def single_companion(module, e):
    """The one SMP.* sibling a single-companion template stages, or None to stage from the module's own dir.
    Song dirs hold several songs of a format, and the stager takes every SMP.* file it finds there."""
    if "companionSlot" not in e or "companionTable" in e:
        return None
    d, name = os.path.split(module)
    smp = [f for f in sorted(os.listdir(d)) if f.lower().startswith("smp.")]
    own = [f for f in smp if f[4:].lower() == name.partition(".")[2].lower()]
    # A song without its own sample file plays from the shared SMP.set (Maximum Effect jingles).
    fit = own or [f for f in smp if f.lower() == "smp.set"] or [f for f in smp if os.path.getsize(os.path.join(d, f)) <= e["companionSlot"]["maxBytes"]]
    return os.path.join(d, fit[0]) if len(smp) > 1 and len(fit) == 1 else None


def args_for(key, e, module):
    a = ["--module", module, "--publish-name", key, "--target", e["target"]]
    if key in NATIVE_KEYS:
        return a + ["--native", NATIVE_KEYS[key]]
    a += ["--player", e.get("player", key)]
    # build_adf's default slot is smaller for companion templates, so those always pass theirs.
    if e["moduleSlot"]["maxBytes"] != DEFAULT_SLOT or "companionSlot" in e:
        a += ["--slot-bytes", str(e["moduleSlot"]["maxBytes"])]
    if "companionSlot" in e:
        a += ["--companion-slot-bytes", str(e["companionSlot"]["maxBytes"])]
        if "companionTable" in e:
            a += ["--file-table-entries", str(e["companionTable"]["entries"])]
    return a


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", required=True, help="scratch dir (never inside public/)")
    ap.add_argument("--only", help="template key")
    ap.add_argument("--failed", action="store_true", help="re-run only rows that are not OK")
    a = ap.parse_args()
    out = os.path.realpath(a.out)
    if out == os.path.realpath(os.path.join(ROOT, "public")) or out.startswith(os.path.realpath(os.path.join(ROOT, "public")) + os.sep):
        sys.exit("refusing: --out is inside public/")
    os.makedirs(out, exist_ok=True)
    man_copy = os.path.join(out, "manifest.json")
    if not os.path.exists(man_copy):
        shutil.copyfile(os.path.join(PUB, "manifest.json"), man_copy)
    src = json.load(open(os.path.join(PUB, "manifest.json")))["templates"]
    src.pop("AmigaHybrid", None)  # not a build_adf.py disk: tools/amiga-hybrid-disk.py --publish
    vpath = os.path.join(out, "rebuild-verdicts.json")
    rows = json.load(open(vpath)) if os.path.exists(vpath) else {}
    keys = [a.only] if a.only else list(src)
    if a.only and a.only not in src:
        sys.exit("unknown template " + a.only)
    hits = find_modules({src[k]["provenWith"]["name"] for k in keys})
    for key in keys:
        old = rows.get(key, {}).get("verdict")
        if old == "OK" and not a.only:
            continue
        if a.failed and old == "OK":
            continue
        e = src[key]
        t0 = time.time()
        row = {"key": key}
        module, cands = pick(e, hits[e["provenWith"]["name"]])
        if module is None:
            row.update(verdict="AMBIGUOUS" if cands else "MISSING", rc=None, candidates=cands)
        else:
            tmp = None
            comp = single_companion(module, e)
            if "companionSlot" not in e or comp:
                tmp = tempfile.mkdtemp(prefix="adfmod-")
                for f in filter(None, (module, comp)):
                    shutil.copyfile(f, os.path.join(tmp, os.path.basename(f)))
                module = os.path.join(tmp, os.path.basename(module))
            cmd = [sys.executable, BUILD, "--out", os.path.join(out, "build", key), "--publish", out] + args_for(key, e, module)
            r = subprocess.run(["nice", "-n", "19"] + cmd, capture_output=True, text=True)
            if tmp:
                shutil.rmtree(tmp, ignore_errors=True)
            new = json.load(open(man_copy))["templates"].get(key, {}) if r.returncode == 0 else {}
            slots = "authorSlot" in new and "scrollSlot" in new
            row.update(rc=r.returncode, hasAuthorSlot="authorSlot" in new, hasScrollSlot="scrollSlot" in new,
                       verdict="OK" if r.returncode == 0 and slots else "FAIL", module=module if not tmp else cands[0],
                       errorTail="" if r.returncode == 0 and slots else (r.stdout + r.stderr)[-600:])
        row["seconds"] = round(time.time() - t0, 1)
        rows[key] = row
        json.dump(rows, open(vpath, "w"), indent=1)  # per-template write: resumable
        print(json.dumps({k: v for k, v in row.items() if k != "candidates"}), flush=True)
    bad = [k for k in keys if rows.get(k, {}).get("verdict") != "OK"]
    print("not OK: %d %s" % (len(bad), bad))
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
