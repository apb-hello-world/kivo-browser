"""Pack Gecko's resource trees after branding and before generating the NSIS manifest."""
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile


def resource(path):
    # Match mozpack.packager.formats.OmniJarSubFormatter for Kivo's allowlist.
    top = path.parts[0]
    if top == "chrome":
        return path.parts[1] != "icons"
    if top == "components":
        return path.suffix in (".js", ".xpt", ".manifest")
    if top == "res":
        return path.parts[1] not in ("cursors", "touchbar", "MainMenu.nib")
    if top == "defaults":
        return path.name != "channel-prefs.js"
    return top in {"chrome.manifest", "greprefs.js", "modules", "moz-src",
                   "actors", "dictionaries", "hyphenation", "localization",
                   "default.locale", "contentaccessible"}


def pack(base: Path):
    paths = sorted(p.relative_to(base) for p in base.rglob("*")
                   if p.is_file() and resource(p.relative_to(base)))
    if Path("chrome.manifest") not in paths or any(
            p.suffix.lower() in (".dll", ".exe") for p in paths):
        raise ValueError("Unexpected Gecko archive inventory")
    target = base / "omni.ja"
    with ZipFile(target, "x", ZIP_DEFLATED, compresslevel=5) as archive:
        for path in paths:
            archive.write(base / path, path.as_posix())
    with ZipFile(target) as archive:
        if archive.testzip() is not None or len(archive.infolist()) != len(paths):
            raise ValueError("Invalid Gecko resource archive")
    # Only the new, private staging tree is modified. Keep native files and
    # any directories that still have loose resources.
    parents = set()
    for path in paths:
        (base / path).unlink()
        parents.update(path.parents)
    for path in sorted(parents, key=lambda p: -len(p.parts)):
        if path.parts and not any((base / path).iterdir()):
            (base / path).rmdir()
