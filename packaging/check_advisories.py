"""Inventory public Mozilla advisory references in bounded, local commit histories.

This is triage evidence. A bug number in a commit subject does not establish
that a fix landed, remained in the tree or applies to the selected build.
"""
import argparse
import json
from pathlib import Path
import re
import subprocess

from check_gecko_inputs import REVISION


def references(pages):
    result = {}
    for path in pages:
        html = path.read_text(encoding="utf8")
        headings = re.split(r'<h4 id="(CVE-\d{4}-\d+)"', html)
        if len(headings) == 1:
            raise ValueError(f"No advisory entries found in {path}")
        for cve, section in zip(headings[1::2], headings[2::2]):
            numbers = re.findall(r'https://bugzilla.mozilla.org/show_bug.cgi\?id=(\d+)', section)
            if not numbers:
                raise ValueError(f"Review references manually for {cve}")
            for number in numbers:
                result.setdefault(number, set()).add(cve)
    return result


def matches(repository, revision, numbers, limit):
    if not re.fullmatch("[a-f0-9]{40}", revision):
        raise ValueError("Use the full commit hash")
    history = subprocess.check_output([
        "git", "--no-lazy-fetch", "-C", repository, "log", "-z", "--format=%H %s%n%b",
        f"--max-count={limit + 1}", revision, "--",
    ], encoding="utf8", errors="replace")
    hits = {number: [] for number in numbers}
    # Keep references in the body separate. A message can mention a
    # different ticket as context without implementing that ticket.
    mentions = {}
    records = history.rstrip("\0").split("\0") if history else []
    for record in records[:limit]:
        line, _, body = record.partition("\n")
        commit, _, subject = line.partition(" ")
        named = numbers.keys() & set(re.findall(r"\b\d{6,}\b", subject))
        mentioned = numbers.keys() & set(re.findall(r"\b\d{6,}\b", body))
        for number in mentioned - named:
            mentions.setdefault(number, []).append(commit)
        for number in named:
            backout = bool(re.search(r"back(?:ed)? ?out|revert", subject, re.I))
            reviews = sorted(set(re.findall(r"https://phabricator\.services\.mozilla\.com/(D\d+)\b", body)))
            hits[number].append({"commit": commit, "possible_backout": backout, "reviews": reviews})
    return hits, {
        "commits_read": min(limit, len(records)),
        "limited": len(records) > limit,
        "body_only": {k: mentions[k] for k in sorted(mentions) if not hits[k]},
    }


def shared_records(pin, release):
    """Show common history, including uplifts that cite the original review."""
    def ids(records):
        for entry in records:
            if not entry["possible_backout"]:
                yield entry["commit"]
                yield from entry["reviews"]

    return sorted(set(ids(pin)).intersection(ids(release)))


def compare(entries, pin, release):
    shared = shared_records(pin, release)
    # A reference may have multiple parts. A shared review for one part
    # should not hide a separate release-only landing for another.
    separate = [entry["commit"] for entry in release
                if not entry["possible_backout"] and entry["commit"] not in shared
                and not set(shared).intersection(entry["reviews"])]
    return {"entries": sorted(entries), "pin": pin, "release": release,
            "shared_records": shared, "release_commits_to_compare": separate}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", type=Path, help="Local Gecko history containing both commits")
    parser.add_argument("release", help="Mozilla release commit hash")
    parser.add_argument("pages", type=Path, nargs="+", help="Saved official Mozilla advisory HTML")
    parser.add_argument("--limit", type=int, default=45000, help="Maximum commits per history")
    parser.add_argument("--candidate", default=REVISION, help="Compare an alternate full commit without changing the pin")
    args = parser.parse_args()
    if args.limit < 1:
        parser.error("Use a positive commit count")
    refs = references(args.pages)
    pin, pin_scan = matches(args.repository, args.candidate, refs, args.limit)
    stable, release_scan = matches(args.repository, args.release, refs, args.limit)
    shallow = subprocess.check_output([
        "git", "-C", args.repository, "rev-parse", "--is-shallow-repository",
    ], text=True).strip() == "true"
    print(json.dumps({
        "pin": args.candidate, "configured_pin": REVISION, "release": args.release, "limit": args.limit,
        "history": {"shallow": shallow, "pin": pin_scan, "release": release_scan},
        "missing_pin": sorted(k for k in refs if not pin[k]),
        "missing_release": sorted(k for k in refs if not stable[k]),
        "references": {k: compare(refs[k], pin[k], stable[k]) for k in sorted(refs)},
    }, indent=2))


if __name__ == "__main__":
    main()
