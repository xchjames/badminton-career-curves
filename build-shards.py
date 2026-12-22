"""Split the big curve files so a page downloads only what it draws.

    python build-shards.py

Reads career-data.json and doubles-data.json, writes data/:
  MS.json, WS.json, MD-player.json, MD-team.json, ...   every player or pair of one
      event with all summary numbers and only the latest month of the curve
  MS/0.json ... MS/15.json   the same entries with full curves; bucket() says which file
  ranks.json                 which rank a score meant over the rally era, so that the player
                             and method pages need nobody else's curve
  sim-core.json              the simulator's players, without ratings of the older model
  sim-old-MS.json, -WS       those ratings and meetings, for months before 2018
  sim-recent-MS.json, ...    each discipline's current model with only the ratings needed
                             for dates in the last RECENT days ("from" is the first day)
  meta.json                  cut-off dates and the fingerprint of the source files

site.js reads these (Site.list, Site.full, Site.whole, Site.ranks). The two source files stay: the
older page, the builders and the tests read them.
"""
import hashlib
import json
import os
import shutil
from bisect import bisect_right
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / "data"
SHARDS = 16
RECENT = 400
SIM = {"MS": "sim-research-MS.json", "WS": "sim-research-WS.json", "MD": "sim-pairs-MD.json",
       "WD": "sim-pairs-WD.json", "XD": "sim-pairs-XD.json"}


def bucket(name):
    """FNV-1a over UTF-16 code units; site.js computes the same."""
    h = 0x811C9DC5
    raw = name.encode("utf-16-le")
    for i in range(0, len(raw), 2):
        h = ((h ^ (raw[i] | raw[i + 1] << 8)) * 0x01000193) & 0xFFFFFFFF
    return h % SHARDS


def fingerprint(path):
    return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()


def brief(entry):
    out = dict(entry)
    for basis in ("r", "w"):
        if basis in out:
            out[basis] = {**out[basis], "c": out[basis]["c"][-1:]}
    if "c" in out:
        out["c"] = out["c"][-1:]
    return out


def month(text):
    return int(text[:4]) * 12 + int(text[5:7]) - 1


def rank_table(curves, last):
    """The middle half of the ranks a score had, month by month from 2008-09.

    A month ranks everyone with a rating in the last 12 months and a match within 12
    months either side; months with fewer than 30 are skipped. Scores are whole numbers,
    so one entry per whole score is exact."""
    months = []
    curves = [[(month(row[0]), row[5]) for row in c] for c in curves]
    for m in range(month("2008-09"), last + 1):
        now = []
        for c in curves:
            past = [v for i, v in c if m - 12 <= i <= m]
            if past:
                now.append(past[-1])
        if len(now) >= 30:
            months.append(sorted(now))
    if not months:
        return None
    low, high = min(v[0] for v in months) - 1, max(v[-1] for v in months)
    pick = lambda ranks, q: ranks[int(q * (len(ranks) - 1) + 0.5)]
    best, worst = [], []
    for score in range(low, high + 1):
        ranks = sorted(1 + len(v) - bisect_right(v, score) for v in months)
        best.append(pick(ranks, 0.25))
        worst.append(pick(ranks, 0.75))
    return {"low": low, "best": best, "worst": worst}


def ranks(singles, doubles):
    out, factor = {}, {}
    last = max(month(p["last"]) for p in singles)
    for d in ("MS", "WS"):
        people = [p for p in singles if p["d"] == d]
        for basis in ("r", "w"):
            out[f"{d}-{basis}"] = rank_table([p[basis]["c"] for p in people], last)
            rows = [row for p in people for row in p[basis]["c"] if len(row) > 6]
            for era, fits in (("0", lambda m: m <= "2006-08"), ("1", lambda m: m >= "2008-08")):
                factor[f"{d}-{basis}-{era}"] = next((row[6] for row in rows if fits(row[0])), None)
    last = month(doubles["asOf"])
    for d in ("MD", "WD", "XD"):
        out[f"{d}-team"] = rank_table([t["c"] for t in doubles["teams"] if t["d"] == d], last)
        for sex in ("M", "W") if d == "XD" else ("",):
            out[f"{d}-player{sex}"] = rank_table(
                [p["c"] for p in doubles["players"] if p["d"] == d and (not sex or p["sex"] == sex)], last)
    return {"ranks": out, "factor": factor}


def since(rows, start):
    """The rows from `start` on and the one in force before it."""
    keep = next((i for i, r in enumerate(rows) if r[0] > start), len(rows))
    return rows[max(keep - 1, 0):]


def simulator(temp):
    old = json.loads((HERE / "sim-data.json").read_bytes())
    save(temp / "sim-core.json", {**{k: v for k, v in old.items() if k != "h2h"},
                                  "players": [{k: v for k, v in p.items() if k != "s"} for p in old["players"]]})
    for d in ("MS", "WS"):
        here = {str(i): p["s"] for i, p in enumerate(old["players"]) if p["d"] == d}
        save(temp / f"sim-old-{d}.json", {"s": here, "h2h": {k: v for k, v in old["h2h"].items()
                                                             if k.split(",")[0] in here}})
    for d, name in SIM.items():
        model = json.loads((HERE / name).read_bytes())
        if d in ("MS", "WS"):
            start = model["history"][-1][0] - RECENT
            model["states"] = {k: since(v, start) for k, v in model["states"].items()}
        else:
            start = model["matches"][-1][0] - RECENT
            model["players"] = {k: [n, sex, c, since(rows, start), [since(h, start) for h in other]]
                                for k, (n, sex, c, rows, other) in model["players"].items()}
        save(temp / f"sim-recent-{d}.json", {**model, "from": start})


def save(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main():
    singles = json.loads((HERE / "career-data.json").read_bytes())
    doubles = json.loads((HERE / "doubles-data.json").read_bytes())
    groups = {d: [p for p in singles if p["d"] == d] for d in ("MS", "WS")}
    for d in ("MD", "WD", "XD"):
        for kind, rows in (("player", doubles["players"]), ("team", doubles["teams"])):
            groups[f"{d}-{kind}"] = [p for p in rows if p["d"] == d]
    if sum(map(len, groups.values())) != len(singles) + len(doubles["players"]) + len(doubles["teams"]):
        raise SystemExit("An entry has an unknown discipline")
    temp = HERE / "data.new"
    shutil.rmtree(temp, ignore_errors=True)
    for name, rows in groups.items():
        save(temp / f"{name}.json", [brief(p) for p in rows])
        shards = [[] for _ in range(SHARDS)]
        for p in rows:
            shards[bucket(p["n"])].append(p)
        for i, part in enumerate(shards):
            save(temp / name / f"{i}.json", part)
    save(temp / "ranks.json", ranks(singles, doubles))
    simulator(temp)
    save(temp / "meta.json", {"asOf": doubles["asOf"], "shards": SHARDS,
                              "career": fingerprint(HERE / "career-data.json"),
                              "doubles": fingerprint(HERE / "doubles-data.json"),
                              "sim": {name: fingerprint(HERE / name) for name in ["sim-data.json", *SIM.values()]}})
    old = HERE / "data.old"
    shutil.rmtree(old, ignore_errors=True)
    if OUT.exists():
        os.replace(OUT, old)
    os.replace(temp, OUT)
    shutil.rmtree(old, ignore_errors=True)
    print(f"data/: {len(groups)} lists, {len(groups) * SHARDS} curve files")


if __name__ == "__main__":
    main()
