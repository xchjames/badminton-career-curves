"""Run after refreshing the experimental site's JSON exports. No ratings are computed."""
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent


def read(name):
    return json.loads((HERE / name).read_text(encoding="utf-8"))


def month(s):
    return int(s[:4]) * 12 + int(s[5:7])


def leaders(rows, discipline, basis, latest):
    def compact(p):
        v = p[basis] if basis in ("w", "r") else p
        return {
            "n": p["n"], "last": p["last"][:7],
            "peakRel": v["peakRel"], "peakRelAt": v["peakRelAt"],
            "peakCut": v.get("peakCut", False),
            "c": [[r[0], r[5]] for r in v["c"]],
        }

    ranked = [compact(p) for p in rows if p["d"] == discipline]
    ranked.sort(key=lambda p: -p["peakRel"])
    active = [p for p in ranked if 0 <= month(latest) - month(p["last"]) < 12]
    active.sort(key=lambda p: -p["c"][-1][1])
    return {"latest": latest, "best": ranked[:10], "now": active[:10]}


def main():
    singles = read("career-data.json")
    doubles = read("doubles-data.json")
    latest = max(p["nowAt"] for p in read("players-index.json"))
    views = {
        d + b: leaders(singles, d, b, latest)
        for d in ("MS", "WS") for b in ("r", "w")
    }
    for d in ("MD", "WD", "XD"):
        views[d] = leaders(doubles["teams"], d, None, doubles["asOf"][:7])
    (HERE / "home-data.json").write_text(
        json.dumps(views, ensure_ascii=False, separators=(",", ":")), encoding="utf-8"
    )


if __name__ == "__main__":
    main()
