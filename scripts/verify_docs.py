"""Check final documentation links, required judging rows and diagram fences."""

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def main():
    paths = [ROOT / "README.md", *(ROOT / "docs").glob("*.md")]
    links = 0
    diagrams = 0
    for path in paths:
        text = path.read_text(encoding="utf-8")
        for link in re.findall(r"\]\(([^)]+)\)", text):
            if "://" in link or link.startswith(("#", "mailto:")):
                continue
            target = (path.parent / link.split("#")[0]).resolve()
            if not target.exists():
                raise SystemExit(f"Broken documentation link: {path.name}: {link}")
            links += 1
        if text.count("```") % 2:
            raise SystemExit(f"Unclosed code fence: {path}")
        diagrams += len(re.findall(r"```mermaid\n(?:flowchart|sequenceDiagram)", text))
    readme = (ROOT / "README.md").read_text(encoding="utf-8")
    assert len(re.findall(r"^\| (?:[1-9]|10) \|", readme, re.MULTILINE)) == 10
    assert diagrams >= 6
    print(
        f"PASS: {len(paths)} documentation files, {links} local links, ten judging rows, {diagrams} diagram blocks"
    )
    print(
        "Diagram fences/structure checked; this does not claim graphical Mermaid rendering."
    )


if __name__ == "__main__":
    main()
