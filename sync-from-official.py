"""Copy the official page (badminton-analysis clone) into this experiment repo.

The official copy names badminton-analysis in its footer and chart corner; this repo
belongs to another account, so those marks are replaced and the two stay unlinked.
Data files are copied as they are.

Experiments kept here on top of the official page:
  doubles.html       the doubles page. Its first <style> block is replaced with the
                     singles page's, so both pages keep one look.
  doubles-data.json  copied from badminton-singles-ratings/reports (doubles-curves.py).
  index.html         gets a "双打（实验）" tab linking to doubles.html.

    python sync-from-official.py [path-to-official-clone]
"""

from pathlib import Path
import re
import shutil
import sys

HERE = Path(__file__).resolve().parent
OFFICIAL = Path(sys.argv[1]) if len(sys.argv) > 1 else HERE.parent / "badminton-analysis-career-curves"
RATINGS = HERE.parent / "badminton-singles-ratings"
COPIED = ["career-data.json", "basis-analysis.json"]
TAB = '<a href="#basis" id="t-basis">按回合与按胜负</a>'
PAGE_EDITS = [
    ("由 badminton-analysis 制作 · ", "实验版 · "),
    (">badminton-analysis.github.io</text>", ">xchjames.github.io</text>"),
    (">badminton-analysis.github.io/badminton-career-curves</text>",
     ">xchjames.github.io/badminton-career-curves</text>"),
    (TAB, TAB + '{nl}      <a href="doubles.html">双打（实验）</a>'),
]


def read(path):
    return path.open(encoding="utf-8", newline="").read()


for name in COPIED:
    shutil.copyfile(OFFICIAL / name, HERE / name)
page = read(OFFICIAL / "index.html")
nl = "\r\n" if "\r\n" in page else "\n"
for old, new in PAGE_EDITS:
    if page.count(old) != 1:
        sys.exit(f"index.html: expected one {old!r}, found {page.count(old)}")
    page = page.replace(old, new.replace("{nl}", nl))
if "badminton-analysis" in page:
    sys.exit("index.html still names badminton-analysis somewhere")
(HERE / "index.html").write_text(page, encoding="utf-8", newline="")

style = re.search(r"<style>.*?</style>", page, re.S).group(0)
doubles = read(HERE / "doubles.html")
doubles = re.sub(r"<style>.*?</style>", lambda _: style.replace(nl, "\n"), doubles, count=1, flags=re.S)
if "badminton-analysis" in doubles:
    sys.exit("doubles.html names badminton-analysis somewhere")
(HERE / "doubles.html").write_text(doubles, encoding="utf-8", newline="")
shutil.copyfile(RATINGS / "reports" / "doubles-data.json", HERE / "doubles-data.json")
print("synced", ", ".join(COPIED + ["index.html", "doubles.html", "doubles-data.json"]))
