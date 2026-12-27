"""Fast repository checks. No Gecko checkout, signing tools or profiles needed."""

import argparse
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

from mac_input import ROOT, browser_assets
from mac_suite import ARCHIVE_INPUTS, BROWSER_TESTS
from release import mac_script, release_notes


def check_assets():
    assets = browser_assets()
    build = (ROOT / "build.ps1").read_text(encoding="utf8")
    for source in (ROOT / "src").rglob("*"):
        if source.is_file() and source.suffix in {".js", ".mjs", ".css", ".svg", ".xhtml"}:
            if source.relative_to(ROOT).as_posix() != assets.get(source.name):
                raise ValueError(f"Expected src/<area>/<asset>: {source}")
    scripts = 0
    for name, path in assets.items():
        if not (ROOT / path).is_file():
            raise ValueError(f"Missing asset: {path}")
        if not re.search(r"(?<![\w.-])" + re.escape(name) + r"(?![\w.-])", build):
            raise ValueError(f"Register {name} in build.ps1")
        if name.endswith((".js", ".mjs")):
            subprocess.run(["node", "--check", path], cwd=ROOT, check=True)
            scripts += 1
    print(f"Checked {scripts} browser scripts and {len(assets)} asset mappings")


def check_mac_suite():
    names = set()
    for path in ARCHIVE_INPUTS:
        key = Path(path).name.casefold()
        if key in names or not (ROOT / path).is_file():
            raise ValueError(f"Duplicate or missing Mac input: {path}")
        names.add(key)
    local = mac_script(notarize=False).splitlines()
    signed = mac_script(notarize=True).splitlines()
    for test in BROWSER_TESTS:
        if not re.fullmatch(r"\w+_test\.py", test):
            raise ValueError(f"Invalid test filename: {test}")
        if test.casefold() not in names or local.count(f"python3 {test}") != 1:
            raise ValueError(f"Mac suite mismatch: {test}")
    if signed != local[:-1] + ["python3 mac_notary.py --submit", local[-1]]:
        raise ValueError("Unexpected difference between local and notarized test runs")
    print(f"Checked {len(BROWSER_TESTS)} Mac browser tests")


def check_release_tag():
    entries = json.loads((ROOT / "docs/updates.json").read_text(encoding="utf8"))
    tags = [entry["tag"] for entry in entries]
    if not tags or len(tags) != len(set(tags)):
        raise ValueError("Expected a nonempty changelog with unique release tags")
    release_notes(tags[0])
    print(f"Checked {len(tags)} release tags including {tags[0]}")


def check_guide_links():
    guides = (
        "README.md", "CONTRIBUTING.md", "tests/README.md", "docs/build.md",
        "docs/releases.md", "docs/code-quality.md", "docs/performance.md", "docs/security.md",
    )
    for name in guides:
        guide = ROOT / name
        for link in re.findall(r"\]\(([^)]+)\)", guide.read_text(encoding="utf8")):
            if link.startswith(("http:", "https:", "#", "mailto:")):
                continue
            target = (guide.parent / link.partition("#")[0]).resolve()
            if not target.is_relative_to(ROOT) or not target.exists():
                raise ValueError(f"Broken repository link in {name}: {link}")
    print(f"Checked local links in {len(guides)} contributor guides")


def run_node_tests():
    for script in ("release_test.mjs", "sync_merge_test.cjs", "sync_policy_test.mjs",
                   "container_policy_test.mjs", "canvas_geometry_test.mjs"):
        subprocess.run(["node", "tests/" + script], cwd=ROOT, check=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--tests", action="store_true", help="also run the standalone tests")
    args = parser.parse_args()
    if not shutil.which("node"):
        parser.error("Install Node.js and make sure node is on PATH.")
    check_assets()
    check_mac_suite()
    check_release_tag()
    check_guide_links()
    if args.tests:
        subprocess.run([sys.executable, "-B", "tests/gecko_review_test.py"], cwd=ROOT, check=True)
        run_node_tests()
