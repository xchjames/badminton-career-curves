"""Export causal block_core states, annual fits and reconstructed doubles draws."""
import argparse
import csv
from collections import Counter, defaultdict
from datetime import date, timedelta
from itertools import groupby
import json
from pathlib import Path
import runpy
import sys

HERE = Path(__file__).resolve().parent
LAB = HERE.parent / "doubles-performance-lab" / "round-01"
sys.path.insert(0, str(LAB))
from source import DISC, ROOT, P, collect, uid, names, sides, fit, dr, cr, read, sources
from covariance import Block
from replay import settle
from evaluate import CORE

EPOCH = date(1980, 1, 1)
FIRST = date(2018, 1, 1)
COLS = ["block_z" if k == "single_z" else k for k in CORE]


def rows(path):
    with path.open(encoding="utf-8-sig", newline="") as f:
        yield from csv.DictReader(f)


def save(path, value):
    path.write_text(json.dumps(value, separators=(",", ":"), allow_nan=False, ensure_ascii=False),
                    encoding="utf-8")


def day(t):
    return (t-EPOCH).days


def pair(team):
    return " / ".join(sorted(dr.players(team)))


def metadata():
    sex = {r["player"]: r["sex"] for r in rows(ROOT/"clean/doubles-players.csv")}
    nations = defaultdict(Counter)
    draws = runpy.run_path(str(ROOT/"build-sim-draws.py"))
    base = json.loads((HERE/"sim-draws.json").read_bytes())["events"]
    out = {}
    for d in DISC:
        groups = defaultdict(list)
        for i, r in enumerate(rows(ROOT/"clean"/f"{d.lower()}.csv")):
            for j in ("1","2"):
                for name,code in zip(dr.players(r["team"+j]), r["nation"+j].split(" / ")):
                    if code:
                        nations[name][code] += 1
            if r["date"]<str(FIRST) or r["winner"] not in ("1","2") or r["status"]=="invalid":
                continue
            kind = draws["kind_of"](r["tournament"])
            if not kind:
                continue
            r["team1"], r["team2"] = pair(r["team1"]), pair(r["team2"])
            r["winner"] = r["team"+r["winner"]]
            r["_i"] = i
            groups[kind,r["tournament"]].append(r)
        for (kind, name), batch in groups.items():
            start = date.fromisoformat(min(r["date"] for r in batch))
            e = next((e for e in base if e["kind"]==kind and
                      abs((date.fromisoformat(e["start"])-start).days)<=7), None)
            if not e:
                continue
            if kind=="oly":
                prelim = [r for r in batch if draws["GROUP_ROUND"].match(r["round"])]
                g = draws["groups_of"](prelim)
                x = dict(type="group", groups=g, adv=2,
                         champion=next((r["winner"] for r in batch if r["round"]=="Final"),""))
                if len(g)!=4 or not all(3<=len(teams)<=5 for teams in g):
                    continue
            else:
                x = draws["draw_for"](kind, batch)
            if not x:
                continue
            teams = [n for n in x.get("slots",[]) if n] or sum(x["groups"],[])
            roster = [n for team in teams for n in dr.players(team)]
            if len(set(roster))!=2*len(teams) or x["champion"] not in teams:
                print("Omitting ambiguous draw",d,name)
                continue
            x["start"] = min(e["start"], str(start))
            x["host"] = draws["host_of"](batch) or e["host"]
            x["level"] = cr.entry_level(next(r for r in batch if r["round"]=="Final"))
            out.setdefault(e["id"],{})[d] = x
    country = {n:c.most_common(1)[0][0] for n,c in nations.items()}
    for events in out.values():
        for draw in events.values():
            codes=draw["host"].split(" / ")
            if len(set(codes))==1:draw["host"]=codes[0]
    return sex,country,out


def run(check, output=HERE, include_completed=False):
    manifest = json.loads((LAB/"inventory.json").read_text())
    if sources()!=manifest["hashes"]:
        raise ValueError("Doubles inputs differ from the validated snapshot")
    matches, good, _ = collect()
    ms = [m for m in matches if uid(m) in good]
    archive = ms
    if include_completed:
        from doubles_calendar import add_results
        ms = add_results(matches,good,ROOT,uid,names,check)
    output.mkdir(parents=True,exist_ok=True)
    sex,country,draws = metadata()

    if include_completed:
        sex['LIM Ji Yoon']='W'
        country['LIM Ji Yoon']='KOR'
        # Keep the same source names as clean/xd.csv. Resolve the three new
        # mixed pairs with missing metadata without guessing from name order.
        for name,known in [('K Khanal','Kshitiz Khanal'), ('R Sherchan','Rihanna Sherchan'),
                           ('Oscar Reuterhäll','Oscar Reuterhall')]:
            if sex[known] not in ('M','W') or sex[name] not in ('',sex[known]):
                raise ValueError(name)
            sex[name]=sex[known]
        for name,partner in [('Nathalie Wang','Oscar Reuterhäll'), ('Joep Strooper','Sterre Bang')]:
            expected={'M':'W','W':'M'}[sex[partner]]
            if sex[name] not in ('',expected) or not any(m.discipline=='XD' and
                    tuple(sorted((name,partner))) in sides(m) for m in ms):
                raise ValueError(name)
            sex[name]=expected
    people = {d:set() for d in DISC}
    for m in ms:
        people[m.discipline].update(names(m))
    for ev in draws.values():
        for d,x in ev.items():
            for team in x.get("slots") or sum(x["groups"],[]):
                if team:
                    people[d].update(dr.players(team))
    # Use a shared numeric ID internally, but separate skill histories per event.
    roster = sorted(set.union(*people.values()))
    ids = {p:i for i,p in enumerate(roster)}
    histories = defaultdict(list)
    matches_by_disc = defaultdict(list)
    model, block = dr.Engine(P), Block()
    for t, group in groupby(ms, key=lambda m:m.day):
        batch=list(group)
        settle(model,batch)
        block.update(batch)
        for d,n in sorted({(m.discipline,p) for m in batch for p in names(m)}):
            rating=model.ratings[d,n]
            mu,v,_=block.state[d,n]
            other,cov=block.links.get((d,n),(None,0))
            row=[day(t), round(rating.elo,5), round(rating.rd,5), round(rating.vol,9),
                 len(rating.played), round(mu,9), round(v,10), ids[other[1]] if other else -1, round(cov,10)]
            hist=histories[d,n]
            if t<=FIRST-timedelta(days=2):
                hist[:]=[row]
            else:
                hist.append(row)
        for m in batch:
            matches_by_disc[m.discipline].append([day(t),*[ids[n] for n in names(m)],int(m.outcome)])

    # Rebuild the annual head on pre-year features only. Archived block_core
    # predictions are used exclusively for independent browser parity tests.
    from covariance import simulate
    f=read(LAB/"features-2.csv")
    f["block_z"]=f.uid.map(simulate(archive,2))
    if f.block_z.isna().any():
        raise ValueError("Missing training features")
    reference={r["uid"]:float(r["block_core"]) for r in rows(LAB/"block-2.csv")}
    if check:
        check.mkdir(exist_ok=True,parents=True)
    for d in DISC:
        p=P[d]
        if p.man_weight!=.5 or p.pair_weight!=0 or p.cross_offset!=0:
            raise ValueError("Prediction formula changed")
        years={}
        for year in range(FIRST.year,ms[-1].day.year+1):
            train=f[(f.d==d)&(f.t<=date(year,1,1).toordinal()-2)]
            years[year]=dict(zip(COLS,fit(train[COLS].to_numpy(float),train.y.to_numpy(float),30).tolist()))
        individuals={}
        for n in sorted(people[d]):
            h=histories[d,n]
            foreign=[]
            if p.cross_rd:
                for o in (["XD"] if d=="WD" else ["MD","WD"]):
                    foreign.append([[r[0],r[1]] for r in histories[o,n] if not h or r[0]<h[0][0]])
            individuals[ids[n]]=[n,sex.get(n,""),country.get(n,""),h,foreign]
        obj=dict(d=d,version=1,years=years,players=individuals,matches=matches_by_disc[d],
                 start={lv:cr.start_elo(p,lv) for lv in ("standard","top","low","qual")},
                 rd=p.initial_rd,cross=p.cross_rd,period=p.period_days,slope=p.calibration_slope)
        save(output/f"sim-pairs-{d}.json",obj)
        print(d,len(individuals),len(matches_by_disc[d]),sum(d in x for x in draws.values()),
              "draws",max(m.day for m in ms if m.discipline==d),flush=True)
        if check:
            save(check/f"pairs-{d}.json",[[day(m.day),pair(m.names[0]),pair(m.names[1]),m.level,
                  m.home,m.outcome,reference[uid(m)]] for m in archive if m.discipline==d and uid(m) in reference])
    save(output/"sim-pairs-draws.json",draws)


if __name__=="__main__":
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check",type=Path)
    parser.add_argument("--output",type=Path,default=HERE)
    parser.add_argument("--completed-2026",action="store_true")
    args=parser.parse_args()
    run(args.check,args.output,args.completed_2026)
