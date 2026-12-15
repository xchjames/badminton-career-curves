"""Export the frozen lag-2 singles experiment without touching the production model."""
import argparse
from collections import defaultdict
from datetime import date
from itertools import groupby
import json
import re
from pathlib import Path
import sys
from unittest.mock import patch
from types import SimpleNamespace

HERE = Path(__file__).resolve().parent
LAB = HERE.parent / "singles-performance-lab"
MULTI = LAB / "iteration-04"
RUN = MULTI / "lag2"
sys.path.insert(0, str(MULTI))
import profiles
import data
import engine
import learn
from challenger import POOL, qualify
import pandas as pd

EPOCH = date(1980, 1, 1).toordinal()
FIRST = date(2018, 1, 1).toordinal()
SCALE = 10**8


def encode(values):
    return [round(x*SCALE) for x in values]


def write(path, obj):
    path.write_text(json.dumps(obj, ensure_ascii=False, allow_nan=False,
                               separators=(",", ":")), encoding="utf-8")


def build(d, matches, index, audit, predictions, manifest, check):
    eligible = [m for m in matches if m.d == d and m.eligible and m.t <= profiles.END-2]
    names = sorted({n for m in eligible for n in (m.a, m.b)})
    ids = {n: i for i, n in enumerate(names)}
    events = {e: i+1 for i, e in enumerate(sorted({m.event for m in eligible}))}
    # The first pass supplies the same D-2 priors as training. Engine.update
    # separately advances the posterior on the day of play for later release.
    with patch.object(engine, 'START_FEATURES', 0):
        rows, _ = engine.replay(eligible, profiles.END)
    frame = pd.DataFrame(r for r in rows if r['t'] >= engine.START_FEATURES)
    features = {r["uid"]: r for r in rows}
    e = engine.Engine()
    book = profiles.Book()
    states = defaultdict(list)
    history = []
    for t, group in groupby(eligible, key=lambda m: m.t):
        batch = list(group)
        e.update(t, batch)
        for m in batch:
            book.release(m, features_as_row(features[m.uid]), profiles.games(m, index))
            z = book.players[m.a][-1]
            rec = e.pairs[tuple(sorted([m.a, m.b]))]
            base = rec[-1][1] * (1 if m.a < m.b else -1)
            history.append([t-EPOCH, ids[m.a], ids[m.b], m.n, events[m.event], z[3],
                            int(z[6]), m.y, *encode([base, z[4], z[5], *z[7:14]])])
        for name in sorted({n for m in batch for n in (m.a, m.b)}):
            row = [t-EPOCH, *encode(x for pair in e.state[name][1] for x in pair)]
            if t <= FIRST-2:
                states[ids[name]] = [row]
            else:
                states[ids[name]].append(row)

    years = {}
    for item in audit["heads"]:
        if item["mode"] != "full" or item["d"] != d:
            continue
        year = item["year"]
        cutoff = date(year, 1, 1).toordinal()-2
        if item["cutoff"] != data.iso(cutoff) or item["last"] > item["cutoff"]:
            raise ValueError("unsafe training cutoff")
        train = frame[frame.t <= cutoff]
        weights = {}
        for model in POOL:
            cols, penalty = learn.CANDIDATES[model]
            beta = learn.fit(train[cols].to_numpy(float), train.y.to_numpy(float), penalty)
            weights[model] = dict(zip(cols, beta.tolist()))
        book.annual(year, 2)
        if book.ledger[-1] not in audit["graph"][d]:
            raise ValueError("graph provenance mismatch")
        years[year] = dict(base=weights, full=item["weights"], through=item["last"],
                          network={ids[n]: encode(v) for n, v in book.vectors.items()})
    filters = [[k, sd, drift, shock**2 + dict(points=4/90, winner=2.8, share=0)[kind]]
               for k, kind, sd, drift, shock, _ in engine.FILTERS]
    out = dict(version=1, discipline=d, scale=SCALE, lag=2, epoch=data.iso(EPOCH),
               asof=manifest["asof"], last=data.iso(e.last), filters=filters,
               names=names, history=history, states=states, years=years)
    if check:
        cases = [[int(r["t"])-EPOCH, r["a"], r["b"], int(r["home"]), events[r["event"]],
                  qualify(r["rnd"]), float(r["full"]), int(r["y"]), float(r["fixed"])]
                 for r in predictions if r["d"] == d and r["eligible"] == "True"]
        write(check / f"check-{d}.json", cases)
    return out


def features_as_row(r):
    return SimpleNamespace(raw=r["raw"], skill=r["skill"])


def freeze_draw_cases(folder):
    """Compare the two user-facing options on the same completed main-draw matches."""
    draws = json.loads((HERE / "sim-draws.json").read_text(encoding="utf-8"))["events"]
    patterns = {"oly": "olympic games", "wc": "world championships",
                "wtf": "finals", "ae": "all england"}
    result = []
    for d in ("MS", "WS"):
        rows = [r for r in data.read(data.ROOT/"clean"/f"{d.lower()}.csv")
                if "2024-01-01" <= r["date"] < "2026-12-01" and r["status"] == "complete"
                and not r["round"].startswith("Q ") and r["winner"] in ("1", "2")]
        for e in draws:
            if not ("2024-01-01" <= e["start"] < "2026-12-01") or d not in e:
                continue
            x = e[d]
            names = set(x.get("slots") or [n for group in x["groups"] for n in group])
            start = date.fromisoformat(e["start"])
            matches = [r for r in rows if 0 <= (date.fromisoformat(r["date"])-start).days <= 15
                       and r["team1"] in names and r["team2"] in names
                       and re.search(patterns[e["kind"]], r["tournament"], re.I)]
            if len({r["tournament"] for r in matches}) != 1:
                raise ValueError(("ambiguous tournament", e["id"], d))
            result.extend([d, e["id"], r["team1"], r["team2"], int(r["winner"] == "1")]
                          for r in matches)
    write(folder/"draw-check.json", result)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", type=Path, help="Directory for private parity-test cases")
    parser.add_argument("--output", type=Path, default=HERE)
    args = parser.parse_args()
    if args.check:
        args.check.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((RUN/"manifest.json").read_text())
    inputs = [data.ROOT/f for f in data.INPUTS] + [LAB/f for f in
              ("engine.py", "learn.py", "data.py", "challenger.py")] + [MULTI/"profiles.py", MULTI/"run.py"]
    for path in inputs:
        if data.digest(path) != manifest["hashes"][path.name]:
            raise ValueError(f"Revalidate the research snapshot before exporting {path.name}")
    if manifest["lag"] != 2 or data.LAG != 2 or manifest["asof"] != data.iso(profiles.END):
        raise ValueError("invalid snapshot")
    audit = json.loads((RUN/"training.json").read_text())
    matches, inventory = data.load()
    if inventory != manifest["inventory"]:
        raise ValueError("input coverage changed")
    if args.check:
        freeze_draw_cases(args.check)
    predictions = list(data.read(RUN/"predictions.csv"))
    index = profiles.game_index()
    args.output.mkdir(parents=True, exist_ok=True)
    for d in ("MS", "WS"):
        result = build(d, matches, index, audit, predictions, manifest, args.check)
        path = args.output/f"sim-research-{d}.json"
        write(path, result)
        print(d, len(result["history"]), result["last"], path.stat().st_size, flush=True)


if __name__ == "__main__":
    main()
