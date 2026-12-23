"""Offline comparison of original downloads against the reviewed Mozilla CI builds."""
import argparse
import hashlib
import json
import stat
import subprocess
from pathlib import Path


# Review these against public/build/target.checksums for the exact Taskcluster
# tasks when changing Gecko. Several builds can share the same source revision.
REVISION = "7126cdcb52a1a16f49217e9fbaab8791fe364406"
WINDOWS = {
    "target.zip": (
        "0e4a497202ee0445666d9d58170fdde782f7f6974e8ea86cf0b211c056626950"
        "22fd7091089b85a0c85c6f6d98672c2e7666bed0c03ac9b022137cc93dc6174e"
    ),
    "target.common.tests.tar.zst": (
        "8754b49dbc97d188a1a88c04b853d301b25418e7f66e419d09b74cddb9402506"
        "fec802446a0ba4ebbdb147a76ebb9e43f39d19ec1b10d7f0be00d1b29f63a509"
    ),
}
MAC = {
    "target.dmg": (
        "4d7e85e9f110a73170fad80727b1d18f65e39bb1f1e4cb0ce297a38d9f56f624"
        "52553b180d91de010e2d18d95dab85d8983326ad07b674a2709222bc0bd16e9c"
    ),
}


# Measured on the read-only mount of the target.dmg pinned above.
MAC_APP_SHA256 = "0f5736e31353160c9bb11f35eb4fc0b82ae101a4324a1f8b3ab523ebbcaaa3b5"
BUILD_ID = "20261223161742"
SOURCE_STAMP = "7d0ab767e875f1f8f2d307905cea039bc348491d"
WINDOWS_TASK = "dksGu-bYROSiTV9kUDVxHQ"
TASKS = {
    WINDOWS_TASK: ("x86_64-pc-mingw32", WINDOWS),
    "BigXyls3Rrqf1nVpVIQEog": ("aarch64-apple-darwin", MAC),
}


def verify_tasks(directory):
    """Cross-check saved Mozilla task records. Never derive trust pins from them."""
    groups = set()
    for task_id, (architecture, downloads) in TASKS.items():
        def read(suffix):
            return (directory / f"{task_id}.{suffix}").read_text(encoding="utf8")

        task = json.loads(read("task"))
        status = json.loads(read("status"))["status"]
        target = json.loads(read("target.json"))
        env = task["payload"]["env"]
        if status["taskId"] != task_id or status["state"] != "completed":
            raise ValueError(f"Missing successful task status for {task_id}")
        if (env["GECKO_HEAD_REPOSITORY"] != "https://github.com/mozilla-firefox/firefox"
                or env["GECKO_HEAD_REV"] != REVISION or env["MOZ_BUILD_DATE"] != BUILD_ID):
            raise ValueError(f"Unexpected source or build ID for {task_id}")
        if (target["target"] != architecture or target["buildid"] != BUILD_ID
                or target["moz_source_stamp"] != SOURCE_STAMP
                or target["moz_source_repo"] != "https://hg.mozilla.org/mozilla-central"):
            raise ValueError(f"Unexpected build metadata for {task_id}")
        groups.add(task["taskGroupId"])
        rows = [line.split() for line in read("target.checksums").splitlines()]
        for name, expected in downloads.items():
            found = [r[0] for r in rows if len(r) == 4 and r[1] == "sha512" and r[3] == name]
            if found != [expected]:
                raise ValueError(f"Missing, duplicate or changed digest for {task_id}/{name}")
    if len(groups) != 1 or not all(groups):
        raise ValueError("Expected a common Mozilla task group")
    print(f"PASS both Mozilla tasks match Gecko {REVISION}, build {BUILD_ID} and all download pins")


def verify_revision(checkout):
    actual = subprocess.check_output(
        ["git", "-C", checkout, "rev-parse", "HEAD"], text=True
    ).strip()
    if actual != REVISION:
        raise ValueError(f"Review Gecko revision {actual} before updating the pinned inputs")


def file_digest(path, algorithm):
    digest = hashlib.new(algorithm)
    with path.open("rb") as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b""):
            digest.update(chunk)
    return digest.digest()


def mac_tree_digest(app):
    """Bind the exact file layout, executable flags and bytes before rebranding."""
    if app.is_symlink() or not app.is_dir():
        raise ValueError("Expected a real Firefox application directory")
    result = hashlib.sha256()
    for path in sorted(app.rglob("*")):
        mode = path.lstat().st_mode
        if stat.S_ISDIR(mode):
            continue
        if not stat.S_ISREG(mode):
            raise ValueError("Unexpected non-regular entry in the Mac application")
        result.update(path.relative_to(app).as_posix().encode("utf-8") + b"\0")
        result.update(b"x" if mode & 0o111 else b"-")
        content = file_digest(path, "sha256")
        result.update(content)
    return result.hexdigest()


def verify_mac_app(app):
    if mac_tree_digest(app) != MAC_APP_SHA256:
        raise ValueError("Mac Firefox bundle differs from the reviewed Mozilla image")
    print("PASS Mac Firefox input matches the reviewed application tree")


def verify(path, name, expected):
    if file_digest(path, "sha512").hex() != expected:
        raise ValueError(f"Unexpected SHA-512 for {name}. Review the upstream build.")
    print(f"PASS {name} matches reviewed Mozilla CI checksum")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    inputs = parser.add_mutually_exclusive_group(required=True)
    inputs.add_argument("--windows", nargs=2, type=Path, metavar=("ZIP", "TESTS"))
    inputs.add_argument("--mac", type=Path, metavar="DMG")
    inputs.add_argument("--mac-app", type=Path, metavar="APP")
    inputs.add_argument("--tasks", type=Path, metavar="DIRECTORY", help="Saved Taskcluster records for both platforms")
    inputs.add_argument("--windows-task", type=Path, metavar="CHECKOUT",
                        help="Print the reviewed task for this source revision")
    args = parser.parse_args()
    if args.windows_task:
        try:
            verify_revision(args.windows_task)
        except ValueError as error:
            parser.error(str(error))
        print(WINDOWS_TASK)
        return
    if args.tasks:
        try:
            verify_tasks(args.tasks)
        except (OSError, KeyError, TypeError, ValueError) as error:
            parser.error(str(error))
        return
    if args.mac_app:
        try:
            verify_mac_app(args.mac_app)
        except (OSError, ValueError) as error:
            parser.error(str(error))
        return
    expected = WINDOWS if args.windows else MAC
    for path, (name, checksum) in zip(args.windows or [args.mac], expected.items()):
        try:
            verify(path, name, checksum)
        except (OSError, ValueError) as error:
            parser.error(str(error))


if __name__ == "__main__":
    main()
