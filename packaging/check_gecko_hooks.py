"""Check current insertion anchors against a reviewed Firefox Windows ZIP."""
import argparse
from pathlib import Path
import sys
import zipfile

from check_gecko_inputs import verify
from mac_input import ROOT, collect_hooks


def check_anchors(hooks, resources):
    counts = {}
    for name, changes in hooks.items():
        text = resources[name]
        for before, after, _ in changes:
            # Require at least three consecutive, unique lines on one side.
            # The packaged Mac builder can also handle shorter contexts.
            for length in (4, 3):
                left = before.splitlines(True)[-length:]
                right = after.splitlines(True)[:length]
                if any(len(lines) == length and "".join(lines).strip()
                       and text.count("".join(lines)) == 1 for lines in (left, right)):
                    counts[length] = counts.get(length, 0) + 1
                    break
            else:
                raise ValueError(f"Review insertion in {name} near {after[:80]!r}")
    return counts


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("sha512", help="Reviewed target.zip SHA-512 from Mozilla")
    args = parser.parse_args()
    verify(args.archive, "target.zip", args.sha512.lower())
    hooks, _ = collect_hooks()
    # Firefox optimizes the ZIP directory layout in omni.ja. Read it with
    # the pinned checkout's reader, without running code from the candidate.
    sys.path.insert(0, str(ROOT / "firefox/python/mozbuild"))
    from mozpack.mozjar import JarReader

    resources = {}
    with zipfile.ZipFile(args.archive) as archive:
        for path in ("firefox/omni.ja", "firefox/browser/omni.ja"):
            jar = JarReader(data=archive.read(path))
            for entry in jar.entries:
                name = Path(entry).name
                if name not in hooks or entry.startswith(("jsloader/", "jssubloader/")):
                    continue
                if name in resources:
                    raise ValueError(f"Ambiguous packaged resource {name}")
                resources[name] = jar[entry].read().decode().replace("\r\n", "\n")
    if missing := hooks.keys() - resources.keys():
        raise ValueError(f"Missing packaged resources: {sorted(missing)}")
    counts = check_anchors(hooks, resources)
    print(f"Matched {sum(counts.values())} insertions in {len(hooks)} files by context length: {counts}")


if __name__ == "__main__":
    main()
