#!/usr/bin/env python3
"""Packs the patch files a synth's project ships into a library for the preset lists (src/lib/presets/patchLibrary.ts):
one archive per folder, index.json with every name, CREDITS.txt with every author and licence.

  python3 -I tools/patch_library.py helm <clone of github.com/mtytel/helm>                 -> public/helm/patches/
  python3 -I tools/patch_library.py obxf <clone of github.com/surge-synthesizer/OB-Xf>     -> public/obxf/patches/

Surge's are packed with the same code by tools/surge-skins.py. A patch without a licence that lets it be passed on is
left out and named.
"""
import json
import re
import struct
import subprocess
import sys
import xml.etree.ElementTree as ET
import zipfile
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MAX_ARCHIVE = 450 * 1024  # a pick on a phone fetches one archive


def write_zip(target: Path, files: dict[str, bytes]) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(target, "w", zipfile.ZIP_DEFLATED) as out:
        for name in sorted(files):
            # A fixed date: the same files give the same archive
            out.writestr(zipfile.ZipInfo(name, (2020, 1, 1, 0, 0, 0)), files[name], zipfile.ZIP_DEFLATED)


def packed_size(data: bytes) -> int:
    return len(zlib.compress(data, 6)) + 120  # with the entry's headers


def pack_library(files: dict[str, bytes], target: Path, root: str) -> None:
    """One archive per first folder of the paths, in parts of at most MAX_ARCHIVE, and index.json: the names without a download."""
    folders: dict[str, list[str]] = {}
    for path in sorted(files, key=str.lower):
        folders.setdefault(path.split("/")[0], []).append(path)
    archives: list[tuple[str, list[str]]] = []
    for folder, paths in folders.items():
        parts: list[list[str]] = [[]]
        size = 0
        for path in paths:
            own = packed_size(files[path])
            if parts[-1] and size + own > MAX_ARCHIVE:
                parts.append([])
                size = 0
            parts[-1].append(path)
            size += own
        archives += [(f"{folder}.zip" if n == 0 else f"{folder}-{n + 1}.zip", part) for n, part in enumerate(parts)]
    for old in target.glob("*.zip"):
        old.unlink()
    for name, paths in archives:
        write_zip(target / name, {f"{root}/{path}": files[path] for path in paths})
    index = {"root": root, "archives": [{"file": name, "patches": [p.rsplit(".", 1)[0] for p in paths]} for name, paths in archives]}
    (target / "index.json").write_text(json.dumps(index, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
    sizes = [(target / name).stat().st_size for name, _ in archives]
    print(f"{len(files)} patches in {len(archives)} archives, {sum(sizes) // 1024} KB, the largest {max(sizes) // 1024} KB")


# ── Licences ──

CC_BY = "Creative Commons Attribution 4.0 (CC BY 4.0), https://creativecommons.org/licenses/by/4.0/"
GPL = "GNU General Public License, version 3 or later, https://www.gnu.org/licenses/gpl-3.0.txt"
CC0 = "CC0 / public domain, https://creativecommons.org/publicdomain/zero/1.0/"


def helm_terms(data: bytes) -> tuple[str, str | None]:
    """Author and licence of a .helm file, from its own fields."""
    patch = json.loads(data)
    text = patch.get("license", "")
    licence = CC_BY if "creativecommons.org/licenses/by/4.0" in text else GPL if re.search(r"GNU General Public License", text) else None
    return patch.get("author", "").strip(), licence


def obxf_terms(data: bytes) -> tuple[str, str | None]:
    """Author and licence of an OB-Xf .fxp, from the attributes of its XML."""
    at = data.index(b"VC2!")
    size = struct.unpack("<I", data[at + 4:at + 8])[0]
    patch = ET.fromstring(data[at + 8:at + 8 + size].split(b"\0")[0].decode("utf8"))
    return patch.get("author", "").strip(), CC0 if patch.get("license", "").strip() in ("CC0", "CC0 / Public Domain") else None


SYNTHS = {
    "helm": ("Helm", "https://github.com/mtytel/helm", "patches/Factory Presets", ".helm", helm_terms),
    "obxf": ("OB-Xf", "https://github.com/surge-synthesizer/OB-Xf", "assets/installer/Surge Synth Team/OB-Xf/Patches", ".fxp", obxf_terms),
}


def pack_synth(synth: str, clone: Path) -> None:
    name, url, folder, extension, terms = SYNTHS[synth]
    commit = subprocess.run(["git", "-C", str(clone), "rev-parse", "HEAD"], capture_output=True, text=True, check=True).stdout.strip()
    source = clone / folder
    files: dict[str, bytes] = {}
    credits: dict[tuple[str, str], list[str]] = {}
    for path in sorted(source.rglob(f"*{extension}")):
        data, patch = path.read_bytes(), path.relative_to(source).as_posix()
        author, licence = terms(data)
        if licence is None:
            print(f"left out, no licence: {patch}")
            continue
        files[patch] = data
        credits.setdefault((licence, author or "(no author in the file)"), []).append(patch.removesuffix(extension))
    target = ROOT / "public" / synth / "patches"
    pack_library(files, target, "patches")
    lines = [
        f"Factory patches of {name}", "",
        f"Source: {url}, commit {commit}, folder \"{folder}\".",
        "The files are unchanged; they are packed in one archive per folder. Author and licence are those each file names.", "",
    ]
    for (licence, author), patches in sorted(credits.items(), key=lambda entry: (entry[0][0], -len(entry[1]))):
        print(f"{len(patches):4} {author}: {licence.split(',')[0]}")
        lines += [f"{author} ({len(patches)}): {licence}", *(f"  {patch}" for patch in patches), ""]
    (target / "CREDITS.txt").write_text("\n".join(lines), encoding="utf8")


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in SYNTHS:
        sys.exit(__doc__)
    pack_synth(sys.argv[1], Path(sys.argv[2]))
