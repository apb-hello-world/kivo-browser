"""Render the repository archive with the same headings as GitHub releases."""
import json
from release import ROOT, format_notes


def render():
    entries = json.loads((ROOT / "docs/updates.json").read_text(encoding="utf8"))
    sections = ["# Kivo changelog"]
    for entry in entries:
        label = entry["tag"].replace("-", " ", 1).capitalize()
        sections.append(format_notes({**entry, "title": label + " \u00b7 " + entry["title"]}))
    return "\n\n".join(sections) + "\n"


if __name__ == "__main__":
    (ROOT / "CHANGELOG.md").write_text(render(), encoding="utf8")
