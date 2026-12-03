"""Copy the official page (badminton-analysis clone) into this experiment repo.

The official copy names badminton-analysis in its footer and chart corner; this repo
belongs to another account, so those marks are replaced and the two stay unlinked.
Data files are copied as they are.

    python sync-from-official.py [path-to-official-clone]
"""

from pathlib import Path
import shutil
import sys

HERE = Path(__file__).resolve().parent
OFFICIAL = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / "badminton-analysis-career-curves"
COPIED = ["career-data.json", "basis-analysis.json"]
PAGE_EDITS = [
    ("由 badminton-analysis 制作 · ", "实验版 · "),
    (">badminton-analysis.github.io</text>", ">xchjames.github.io</text>"),
    (">badminton-analysis.github.io/badminton-career-curves</text>",
     ">xchjames.github.io/badminton-career-curves</text>"),
]

for name in COPIED:
    shutil.copyfile(OFFICIAL / name, HERE / name)
page = (OFFICIAL / "index.html").open(encoding="utf-8", newline="").read()
for old, new in PAGE_EDITS:
    if page.count(old) != 1:
        sys.exit(f"index.html: expected one {old!r}, found {page.count(old)}")
    page = page.replace(old, new)
if "badminton-analysis" in page:
    sys.exit("index.html still names badminton-analysis somewhere")
(HERE / "index.html").write_text(page, encoding="utf-8", newline="")
print("synced", ", ".join(COPIED + ["index.html"]))
