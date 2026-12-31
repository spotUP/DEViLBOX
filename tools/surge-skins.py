#!/usr/bin/env python3
"""Packs skins of the Surge XT editor for the page: one zip per skin, skin.xml at its root.

  python3 -I tools/surge-skins.py dark                 the dark skin of Surge itself -> public/surge/skins/ (in git)
  python3 -I tools/surge-skins.py user <zip folder>    downloaded skin archives -> public/surge/user-skins/, with CREDITS.txt
  python3 -I tools/surge-skins.py patches              the factory patches of Surge itself -> public/surge/patches/ (in git):
                                                       one archive per folder and index.json with the names

The archives are those of release "skin-library" of surge-synthesizer/surge-extra-content. They carry no licence, so
every skin is shown with its maker. The two Royal Surge skins (97 MB, large pictures) stay out of git.
"""
import html
import json
import re
import sys
import zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parent.parent
FOLDER = ".surge-skin"
KINDS = {".xml", ".svg", ".png", ".ttf"}
sys.path.insert(0, str(ROOT / "tools"))  # -I leaves the script's own folder out
from patch_library import pack_library, write_zip  # noqa: E402

MAX_BYTES = 200 * 1024 * 1024  # one archive unpacked; the largest known one is 52 MB


def skins_of(archive: Path) -> dict[str, dict[str, bytes]]:
    """The skins of an archive by folder name. Refuses the archive when a path leaves its folder."""
    skins: dict[str, dict[str, bytes]] = {}
    with zipfile.ZipFile(archive) as z:
        if sum(i.file_size for i in z.infolist()) > MAX_BYTES:
            raise ValueError(f"{archive.name}: larger than {MAX_BYTES} bytes unpacked")
        for info in z.infolist():
            path = PurePosixPath(info.filename)
            if path.is_absolute() or ".." in path.parts or "\\" in info.filename:
                raise ValueError(f"{archive.name}: path refused: {info.filename!r}")
            at = next((i for i, part in enumerate(path.parts) if part.endswith(FOLDER)), None)
            if info.is_dir() or at is None or path.suffix.lower() not in KINDS or "__MACOSX" in path.parts:
                continue
            skins.setdefault(path.parts[at], {})["/".join(path.parts[at + 1:])] = z.read(info)
    return {name: files for name, files in skins.items() if "skin.xml" in files}


def attributes_of(xml: str) -> dict[str, str]:
    """The attributes of <surge-skin>. Some skin.xml are no well-formed XML; Surge's own reader takes them."""
    tag = re.search(r"<surge-skin\b[^>]*>", xml)
    return {k: html.unescape(v) for k, v in re.findall(r'([\w-]+)\s*=\s*"([^"]*)"', tag.group(0) if tag else "")}


def pack_user(folder: Path) -> None:
    target = ROOT / "public/surge/user-skins"
    index = []
    for archive in sorted(folder.glob("*.zip")):
        if archive.name.startswith("_"):
            continue  # _previews.zip holds pictures only
        for folder_name, files in skins_of(archive).items():
            head = attributes_of(files["skin.xml"].decode("utf8", "replace"))
            name, category = head.get("name", folder_name.removesuffix(FOLDER)), head.get("category", "")
            if category and category != name and archive.stem.lower() in category.lower():
                name = f"{category} {name}"  # "Teal" alone says nothing
            skin_id = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
            write_zip(target / f"{skin_id}.zip", files)
            index.append({"id": skin_id, "name": name, "author": head.get("author", "")})
    index.sort(key=lambda s: s["name"].lower())
    assert len({s["id"] for s in index}) == len(index), "two skins with one name"
    (target / "index.json").write_text(json.dumps(index, indent=1) + "\n", encoding="utf8")
    write_credits(target)
    print(f"{len(index)} skins: " + ", ".join(s["name"] for s in index))


def write_credits(target: Path) -> None:
    lines = [
        "Looks of the Surge XT editor made by users",
        "",
        "Source: release 'skin-library' of https://github.com/surge-synthesizer/surge-extra-content",
        "The archives there state no licence. All rights stay with the makers named here.",
        "",
    ]
    for skin in json.loads((target / "index.json").read_text(encoding="utf8")):
        with zipfile.ZipFile(target / f"{skin['id']}.zip") as z:
            url = attributes_of(z.read("skin.xml").decode("utf8", "replace")).get("authorURL", "")
        lines.append(f"{skin['name']} by {skin['author']}" + (f", {url}" if url else ""))
    (target / "CREDITS.txt").write_text("\n".join(lines) + "\n", encoding="utf8")


def pack_dark() -> None:
    source = ROOT / "third-party/surge-xt/resources/data/skins/dark-mode.surge-skin"
    files = {p.relative_to(source).as_posix(): p.read_bytes() for p in source.rglob("*") if p.suffix.lower() in KINDS}
    write_zip(ROOT / "public/surge/skins/dark-mode.zip", files)


PATCH_ROOT = "patches_factory"


def factory_patches() -> dict[str, bytes]:
    """Every factory patch by its path under PATCH_ROOT, from Surge's source, else from the archives already packed."""
    source = ROOT / "third-party/surge-xt/resources/data" / PATCH_ROOT
    if source.is_dir():
        return {p.relative_to(source).as_posix(): p.read_bytes() for p in source.rglob("*.fxp")}
    files: dict[str, bytes] = {}
    for archive in sorted((ROOT / "public/surge/patches").glob("*.zip")):
        with zipfile.ZipFile(archive) as z:
            for info in z.infolist():
                if info.filename.endswith(".fxp"):
                    files[info.filename.removeprefix(PATCH_ROOT + "/")] = z.read(info)
    return files


if __name__ == "__main__":
    if sys.argv[1:] == ["dark"]:
        pack_dark()
    elif sys.argv[1:] == ["patches"]:
        pack_library(factory_patches(), ROOT / "public/surge/patches", PATCH_ROOT)
    elif len(sys.argv) == 3 and sys.argv[1] == "user":
        pack_user(Path(sys.argv[2]))
    else:
        sys.exit(__doc__)
