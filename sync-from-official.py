"""Copy the official page (badminton-analysis clone) into this experiment repo.

The official copy names badminton-analysis in its footer and chart corner; this repo
belongs to another account, so those marks are replaced and the two stay unlinked.
Data files are copied as they are.

Experiments kept here on top of the official page:
  doubles.html       the doubles page. Its first <style> block is replaced with the
                     singles page's, so both pages keep one look. Once site-v2 has
                     its own doubles.html (a redirect: doubles now live in the player
                     and compare pages), that copy replaces it.
  doubles-data.json  copied from badminton-singles-ratings/reports (doubles-curves.py).
  index.html         gets a 单打生涯 / 双打生涯 / 比赛模拟 switch above its tabs, so
                     the three pages sit one level above each one's own tabs;
                     doubles.html carries the same switch (hand-written there). The
                     switch's CSS goes into the first <style> block, which
                     doubles.html then copies.
  career-projection.json  the player page's typical path by age and the injury list,
                     from badminton-singles-ratings/site (fit-career-projection.py);
                     copied when the source has it, since the official clone does not.
  doubles-projection.json  the same typical path for doubles players
                     (fit-doubles-projection.py), copied when the source has it.
  bwf-ranking.json   the BWF world ranking top 20 (import-bwf-ranking.py), shown beside
                     the active lists, copied when there.
  worlds-strength.json  the 大赛含金量 tab's data (worlds-strength.py), also copied
                     only when the source has it; without it the tab stays hidden.
  simulate.html,     the match simulator, with sim-engine.js, sim-data.json,
  sim-engine.js,     sim-meet.json and sim-draws.json, copied from
  sim-data.json,     badminton-singles-ratings/site (sim-draws.json is built there
  sim-meet.json,     by build-sim-draws.py, the other two by build-sim-data.py).
  sim-draws.json     It carries the same switch.
  method.html        maintained here for the experimental rankings and doubles curves.
  site-v2 pages      the redesign (index.html, player.html, curves.html, events.html,
                     site.css, site.js, ...), copied from
                     badminton-singles-ratings/site-v2, with names-zh.json and
                     players-index.json from its site/ (build-site-index.py).
                     site-config.js is this repo's own and is never overwritten.
                     The new index.html replaces the official page, which is kept
                     as classic.html; the old addresses lead there.
                     With site-v2/sim-skin.css, simulate.html is put in the new
                     look here: the site's top bar replaces its page switch, and
                     site.css and sim-skin.css load after its own styles.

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
COPIED_IF_THERE = ["career-projection.json", "worlds-strength.json", "doubles-projection.json", "bwf-ranking.json"]
SIMULATOR = ["simulate.html", "sim-engine.js", "sim-data.json", "sim-meet.json", "sim-draws.json"]
PAGE_EDITS = [
    ("由 badminton-analysis 制作 · ", "实验版 · "),
    (">badminton-analysis.github.io</text>", ">xchjames.github.io</text>"),
    (">badminton-analysis.github.io/badminton-career-curves</text>",
     ">xchjames.github.io/badminton-career-curves</text>"),
]
# The bilingual page (lang-tagged pairs) also has an English footer.
OPTIONAL_EDITS = [
    ("Made by badminton-analysis · ", "Experimental · "),
]
# Site switch, first thing in the header. The Chinese-only page gets plain labels.
DISCS = {
    True: '<nav class="discs" aria-label="页面" data-en-aria="Pages"><a href="index.html" aria-current="page">'
          '<span lang="zh-CN">单打生涯</span><span lang="en">Singles careers</span></a><a href="doubles.html">'
          '<span lang="zh-CN">双打生涯</span><span lang="en">Doubles careers</span></a><a href="simulate.html">'
          '<span lang="zh-CN">比赛模拟</span><span lang="en">Match simulator</span></a></nav>',
    False: '<nav class="discs" aria-label="页面"><a href="index.html" aria-current="page">单打生涯</a>'
           '<a href="doubles.html">双打生涯</a><a href="simulate.html">比赛模拟</a></nav>',
}
DISCS_CSS = """/* Singles careers, doubles careers, the simulator: the top level of the site, above each page's own tabs. */
.discs { display: flex; width: max-content; max-width: 100%; gap: 4px; margin: 0 0 16px; padding: 4px; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; }
.discs a { padding: 6px 18px; border-radius: 7px; color: var(--muted); text-decoration: none; font: 600 0.95rem var(--display); white-space: nowrap; }
.discs a:hover { color: var(--fg); }
.discs a[aria-current="page"] { background: var(--accent); color: var(--panel); }
.discs a:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; }
@media (max-width: 560px) { .discs { width: 100%; } .discs a { flex: 1; padding: 8px 4px; text-align: center; } }
"""


def read(path):
    return path.open(encoding="utf-8", newline="").read()


for name in COPIED:
    shutil.copyfile(OFFICIAL / name, HERE / name)
for name in COPIED_IF_THERE:
    if (OFFICIAL / name).exists():
        shutil.copyfile(OFFICIAL / name, HERE / name)
        COPIED.append(name)
page = read(OFFICIAL / "index.html")
nl = "\r\n" if "\r\n" in page else "\n"
for old, new in PAGE_EDITS:
    if page.count(old) != 1:
        sys.exit(f"index.html: expected one {old!r}, found {page.count(old)}")
    page = page.replace(old, new.replace("{nl}", nl))
for old, new in OPTIONAL_EDITS:
    if page.count(old) > 1:
        sys.exit(f"index.html: expected at most one {old!r}, found {page.count(old)}")
    page = page.replace(old, new.replace("{nl}", nl))
for marker in ("<header>", "</style>"):
    if marker not in page:
        sys.exit(f"index.html: no {marker}")
if page.count("<header>") != 1:
    sys.exit("index.html: expected one <header>")
page = page.replace("<header>", "<header>{nl}    ".replace("{nl}", nl) + DISCS['lang="en"' in page], 1)
page = page.replace("</style>", DISCS_CSS.replace("\n", nl) + "</style>", 1)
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
for name in SIMULATOR:
    text = (RATINGS / "site" / name).read_bytes()
    if b"badminton-analysis" in text:
        sys.exit(f"{name} names badminton-analysis somewhere")
    (HERE / name).write_bytes(text)
V2 = RATINGS / "site-v2"
CONFIG = """window.SITE_CONFIG = {
  creditZh: "实验版",
  creditEn: "Experimental",
};
"""
v2 = []
if V2.is_dir():
    # The old single page stays reachable as classic.html until every part of it has a
    # new page; the new index.html sends its old addresses there.
    (HERE / "classic.html").write_text(page, encoding="utf-8", newline="")
    v2.append("classic.html")
    for path in sorted(V2.rglob("*")):
        rel = path.relative_to(V2).as_posix()
        if not path.is_file() or rel in {"site-config.js", "method.html"}:
            continue
        text = path.read_bytes()
        if b"badminton-analysis" in text:
            sys.exit(f"site-v2/{rel} names badminton-analysis somewhere")
        (HERE / rel).parent.mkdir(parents=True, exist_ok=True)
        (HERE / rel).write_bytes(text)
        v2.append(rel)
    if (V2 / "sim-skin.css").exists():
        # The simulator in the new look: its page switch and web fonts go, the site's top
        # bar comes in, and site.css plus sim-skin.css load after its own styles.
        sim = read(HERE / "simulate.html")
        snl = "\r\n" if "\r\n" in sim else "\n"
        sim = re.sub(r'<link rel="preconnect" href="https://fonts\.googleapis\.com">\r?\n', "", sim)
        sim = re.sub(r'<link rel="stylesheet" href="https://fonts\.googleapis\.com[^"]*">\r?\n', "", sim)
        nav = r'[ \t]*<nav class="discs".*?</nav>\r?\n'
        if (len(re.findall(nav, sim)) != 1 or "</style>" not in sim or sim.count("<body>") != 1
                or sim.count('<script src="sim-engine.js"></script>') != 1):
            sys.exit("simulate.html: page switch, <body> or sim-engine.js not where expected")
        sim = re.sub(nav, "", sim, count=1)
        sim = sim.replace("</style>", "</style>" + snl + '<link rel="stylesheet" href="site.css">' + snl +
                          '<link rel="stylesheet" href="sim-skin.css">', 1)
        sim = sim.replace("<body>", "<body>" + snl + '<header id="top"></header>', 1)
        sim = sim.replace('<script src="sim-engine.js"></script>', '<script src="site-config.js"></script>' + snl +
                          '<script src="site.js"></script>' + snl + '<script>Site.header("simulate");</script>' + snl +
                          '<script src="sim-engine.js"></script>', 1)
        (HERE / "simulate.html").write_text(sim, encoding="utf-8", newline="")
    for name in ["names-zh.json", "players-index.json", "doubles-index.json"]:
        shutil.copyfile(RATINGS / "site" / name, HERE / name)
        v2.append(name)
    if not (HERE / "site-config.js").exists():
        (HERE / "site-config.js").write_text(CONFIG, encoding="utf-8")
print("synced", ", ".join(COPIED + ["index.html", "doubles.html", "doubles-data.json"] + SIMULATOR + v2))
