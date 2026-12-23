"""Inventory Mozilla release landings after a shared first-parent fork.

The report pairs records for human review. Neither a review identifier nor
a matching title proves that the change is still effective in the binary.
"""
import argparse
from collections import Counter
from dataclasses import dataclass
import json
from pathlib import Path
import re
import subprocess

from check_gecko_inputs import REVISION


@dataclass(frozen=True)
class Commit:
    sha: str
    tree: str
    parents: str
    subject: str
    body: str

    def reviews(self, label):
        return set(re.findall(
            rf"^{label} Revision: https://phabricator\.services\.mozilla\.com/(D\d+)\b",
            self.body, re.MULTILINE,
        ))

    def title(self):
        return re.split(r"\s+(?:r=|r\?|a=)", self.subject, maxsplit=1)[0].strip().rstrip(",;")


def history(repository, tip, limit):
    if not re.fullmatch("[a-f0-9]{40}", tip) or limit < 1:
        raise ValueError("Expected a full commit hash and positive limit")
    data = subprocess.check_output([
        "git", "--no-lazy-fetch", "-C", repository, "log", "--first-parent",
        f"--max-count={limit}", "-z", "--format=%H%x00%T%x00%P%x00%s%x00%b", tip, "--",
    ], encoding="utf8", errors="replace")
    fields = data.removesuffix("\0").split("\0")
    return [Commit(*fields[i:i + 5]) for i in range(0, len(fields), 5)]


def compare(pin, release):
    positions = {item.sha: i for i, item in enumerate(pin)}
    fork = next((i for i, item in enumerate(release) if item.sha in positions), None)
    if fork is None:
        raise ValueError("No shared first-parent commit in the supplied history. Check depth and limit.")
    base = release[fork].sha
    changes = pin[:positions[base]]
    reviews, titles, reversals = {}, {}, {}
    for item in reversed(changes):
        for target in re.findall(r"This reverts commit ([a-f0-9]{40})", item.body):
            reversals[target] = item.sha
        for review in item.reviews("Differential"):
            reviews[review] = item
        titles[item.title()] = item

    rows = []
    for index, item in enumerate(release[:fork]):
        row = {"release": item.sha, "subject": item.subject}
        original = item.reviews("Original")
        candidates = (original or item.reviews("Differential")) & reviews.keys()
        match = None
        if len(item.parents.split()) > 1:
            kind = "unchanged_merge" if item.tree == release[index + 1].tree else "changed_merge"
        elif item.subject.startswith('Revert "'):
            kind = "release_revert"
        elif re.match(r"^(?:No Bug[ ,:-]|Automatic version bump )", item.subject, re.I):
            kind = "unnumbered"
        elif len(candidates) == 1 and len(original) <= 1:
            review = next(iter(candidates))
            match = reviews[review]
            row["review"] = review
            kind = "original_review" if original else "shared_review"
        elif candidates:
            kind = "ambiguous"
        elif item.title() in titles:
            kind = "subject_only"
            match = titles[item.title()]
        else:
            kind = "unmatched"
        if match:
            row.update(pin=match.sha, pin_subject=match.subject)
            if not (set(re.findall(r"\b\d{7}\b", item.subject))
                    & set(re.findall(r"\b\d{7}\b", match.subject))):
                row["check_bug_numbers"] = True
            if match.sha in reversals:
                row["pin_revert"] = reversals[match.sha]
        rows.append(dict(row, kind=kind))
    return {
        "pin": pin[0].sha, "release": release[0].sha, "base": base,
        "pin_commits": len(changes), "release_commits": fork,
        "counts": Counter(row["kind"] for row in rows), "records": rows,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("repository", type=Path)
    parser.add_argument("release")
    parser.add_argument("--candidate", default=REVISION)
    parser.add_argument("--limit", type=int, default=20000)
    args = parser.parse_args()
    report = compare(history(args.repository, args.candidate, args.limit),
                     history(args.repository, args.release, args.limit))
    print(json.dumps(report, indent=2))
