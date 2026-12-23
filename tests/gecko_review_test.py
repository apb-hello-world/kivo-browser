"""Offline checks for evidence used in the Gecko release review."""
from pathlib import Path
import sys
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "packaging"))
from check_advisories import compare, matches
from check_gecko_branch import Commit, compare as compare_branch
from check_gecko_hooks import check_anchors


class GeckoReview(unittest.TestCase):
    def test_branch_requires_shared_first_parent(self):
        left = Commit("a", "tree", "", "One", "")
        right = Commit("b", "tree", "", "Two", "")
        with self.assertRaisesRegex(ValueError, "No shared first-parent"):
            compare_branch([left], [right])

    def test_promotion_is_only_unchanged_when_trees_match(self):
        base = Commit("a", "first", "", "Base", "")
        same = Commit("b", "first", "a other", "Promote", "")
        changed = Commit("c", "second", "b another", "Promote", "")
        report = compare_branch([base], [changed, same, base])
        self.assertEqual(report["counts"], {"unchanged_merge": 1, "changed_merge": 1})

    def test_branch_keeps_reverts_and_title_only_matches_visible(self):
        base = Commit("a", "tree", "", "Fork", "")
        review = " Revision: https://phabricator.services.mozilla.com/D123"
        change = Commit("b" * 40, "v2", "a", "Bug 1234567 - first r=x", "Differential" + review)
        revert = Commit("c", "tree", change.sha, 'Revert "first"', f"This reverts commit {change.sha}.")
        uplift = Commit("d", "v3", "a", "Bug 1234567 - first a=y", "Original" + review)
        title = Commit("e", "v4", "d", "Bug 1234567 - first a=z", "")
        extra = Commit("f", "v5", "e", "Bug 1234567 - another part", "")
        report = compare_branch([revert, change, base], [extra, title, uplift, base])
        self.assertEqual([row["kind"] for row in report["records"]],
                         ["unmatched", "subject_only", "original_review"])
        self.assertEqual(report["records"][-1]["pin_revert"], revert.sha)

    def test_truncated_history_and_body_mentions(self):
        history = (
            f"{'a' * 40} Bug 1234567 - change\nSee bug 2345678 for context\0"
            f"{'b' * 40} Bug 2345678 - older change\n\0"
        )
        with patch("check_advisories.subprocess.check_output", return_value=history):
            hits, scan = matches(".", "a" * 40, {"1234567": set(), "2345678": set()}, 1)
        self.assertTrue(scan["limited"])
        self.assertEqual(scan["commits_read"], 1)
        self.assertEqual(scan["body_only"], {"2345678": ["a" * 40]})
        self.assertEqual(hits["2345678"], [])

    def test_shared_review_does_not_cover_another_part(self):
        def record(commit, review, backout=False):
            return {"commit": commit, "reviews": [review], "possible_backout": backout}

        pin = [record("first", "D1"), record("reverted", "D2", True)]
        release = [record("uplift", "D1"), record("second", "D2")]
        report = compare([], pin, release)
        self.assertEqual(report["release_commits_to_compare"], ["second"])

    def test_hook_needs_unique_context(self):
        left = "a\nb\nc\nd\n"
        hooks = {"fixture": [(left, "", "")]}
        self.assertEqual(check_anchors(hooks, {"fixture": left}), {4: 1})
        for text in ("", left + left, "c\nd\n"):
            with self.subTest(text=text), self.assertRaises(ValueError):
                check_anchors(hooks, {"fixture": text})


if __name__ == "__main__":
    unittest.main()
