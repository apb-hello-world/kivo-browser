"""Collect reviewed Kivo assets and insertion-only Gecko hooks on Windows."""

import json
from pathlib import Path
import re
import subprocess
import zipfile

from browser_defaults import render_preferences
from check_gecko_inputs import verify_revision
from mac_suite import ARCHIVE_INPUTS

ROOT = Path(__file__).resolve().parents[1]


def gecko(*args):
    return subprocess.check_output(
        ["git", "-C", ROOT / "firefox", *args], text=True, encoding="utf8"
    )


def browser_assets():
    """Gecko flattens the feature directories into one chrome namespace."""
    sources = {
        "kivo-star.svg": "branding/star.svg",
        "kivo-mark.svg": "branding/kivo.svg",
        "kivo.svg": "branding/kivo.svg",
    }
    seen = set(sources)
    for source in sorted((ROOT / "src").glob("*/*")):
        if not source.is_file():
            continue
        key = source.name.casefold()
        if key in seen:
            raise ValueError(f"Duplicate browser asset: {source.name}")
        seen.add(key)
        sources[source.name] = source.relative_to(ROOT).as_posix()
    return sources


def insertions(name, original, diff):
    """Anchor inserted lines to four surrounding upstream lines on each side."""
    changes = []
    for part in re.split(r"^@@ ", diff, flags=re.MULTILINE)[1:]:
        header, *lines = part.splitlines(keepends=True)
        # One in-line insertion in the UI media directive. Accept only this
        # exact delta and retain the same anchor checks as whole-line hooks.
        one = re.match(r"-(\d+) \+\d+ ", header)
        directive = "media-src chrome: moz-src: resource:"
        if name == "browser/base/content/browser.xhtml" and one and len(lines) == 2:
            at = int(one[1]) - 1
            line = original[at]
            if line.count(directive) == 1 and lines == ["-" + line, "+" + line.replace(directive, directive + " blob:")]:
                left, right = line.split(directive)
                changes.append(["".join(original[max(0, at-3):at]) + left + directive,
                                right + "".join(original[at+1:at+4]), " blob:"])
                continue
        match = re.match(r"-(\d+),0 ", header)
        if not match or not lines or any(not line.startswith("+") for line in lines):
            raise ValueError(f"Expected an insertion-only hook in {name}: {header.strip()}")
        at = int(match[1])
        changes.append([
            "".join(original[max(0, at - 4):at]),
            "".join(original[at:at + 4]),
            "".join(line[1:] for line in lines),
        ])
    if not changes:
        raise ValueError(f"No insertion hooks found in {name}")
    return changes


def collect_hooks():
    verify_revision(ROOT / "firefox")
    hooks = {}
    assets = []
    for name in gecko("diff", "HEAD", "--name-only", "browser").splitlines():
        diff = gecko("diff", "-U0", "HEAD", "--", name)
        if name == "browser/base/jar.mn":
            assets = re.findall(r"^\+\s+content/browser/([\w.-]+) ", diff, re.MULTILINE)
            continue
        key = Path(name).name
        if key in hooks:
            raise ValueError(f"Ambiguous Gecko hook basename: {key}")
        original = gecko("show", "HEAD:" + name).splitlines(keepends=True)
        hooks[key] = insertions(name, original, diff)

    if not assets or len(set(assets)) != len(assets):
        raise ValueError("Missing or duplicate browser assets in jar.mn")
    return hooks, assets


def build_archive():
    hooks, assets = collect_hooks()
    sources = browser_assets()
    subprocess.run(
        ["git", "ls-files", "--error-unmatch", "--", *(sources[name] for name in assets)],
        cwd=ROOT, stdout=subprocess.DEVNULL, check=True,
    )
    with zipfile.ZipFile(ROOT / "dist/kivo-mac.zip", "w", zipfile.ZIP_DEFLATED) as archive:
        for name in assets:
            archive.write(ROOT / sources[name], "assets/" + name)
        archive.writestr("hooks.json", json.dumps(hooks))
        archive.writestr("prefs.js", render_preferences())
        for path in ARCHIVE_INPUTS:
            archive.write(ROOT / path, Path(path).name)
        print(len(archive.namelist()), "members", len(hooks), "hooks", list(hooks))


if __name__ == "__main__":
    build_archive()
