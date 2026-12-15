"""Experimental major scores. Read only the local match/ratings archive.
python build-events.py --report PATH.csv [--write]
No changes to legacy worlds-strength.json or career ratings.
"""
from collections import Counter, defaultdict
from pathlib import Path
import argparse
import csv
import hashlib
import itertools
import json
import math
import runpy
import numpy as np

ROOT = Path(__file__).resolve().parent
SRC = ROOT.parent / 'badminton-singles-ratings'
# Share only archive identifiers and round normalization, never the old scoring functions.
archive = runpy.run_path(str(SRC/'worlds-strength.py'))
month = archive['mi']
REF = 200
FLOOR = -700
LOG = math.log(10)/400
DISC = ('MS','WS','MD','WD','XD')


def read(name):
    with (SRC/name).open(encoding='utf-8-sig') as f:
        yield from csv.DictReader(f)


def chance(gap):
    return 1/(1+np.exp(-LOG*gap))


def points(score):
    try:
        games = [tuple(map(int,g.split('-'))) for g in score.split()]
        x,y = sum(a for a,b in games),sum(b for a,b in games)
        return (x,y) if x+y else None
    except ValueError:
        return None


def structure(ms,ev,n,double):
    """Recover unlabelled round-robin groups by connected components."""
    groups = []
    for r in ms:
        if not (r['round'].startswith('Group') or
                (ev in ('OG','FIN') and r['round'] in ('R1','R2','R3'))):
            continue
        g = {r['team1'],r['team2']}
        for other in groups[:]:
            if g & other:
                groups.remove(other)
                g.update(other)
        groups.append(g)
    sizes = sorted(map(len,groups))
    advance = 2 if double or ev=='FIN' else 1
    if sizes:
        if sum(sizes)!=n or min(sizes)<advance or max(sizes)>6:
            raise ValueError((ev,sizes,n))
    slots = len(sizes)*advance if sizes else n
    return dict(groups=sizes,advance=advance if sizes else 0,byes=2**(slots-1).bit_length()-slots)


def seeded_order(size):
    """Seed 1 and 2 in opposite halves, then split each seed band."""
    seeds = [0]
    while len(seeds)<size:
        seeds = [k for i in seeds for k in (i,2*len(seeds)-1-i)]
    return np.asarray(seeds)


def elimination(x,rng,seeded=True):
    """Each row is a draw in strength order. Integrate the reference's own
    matches exactly conditional on the winners in the other subtrees.
    Index 1 is the reference, -1 a bye."""
    count,n = x.shape
    size = 2**(n-1).bit_length()
    order = np.tile(np.arange(size),(count,1))
    order[:,n:] = -1
    if seeded:
        # Keep top seeds apart. Do not move anyone across the bye cutoff.
        byes = size-n
        for lo,hi in [(2,4),(4,8),(8,n)]:
            for l,u in [(lo,min(hi,byes)),(max(lo,byes),hi)]:
                if min(u,n)>l:
                    order[:,l:min(u,n)] = rng.permuted(order[:,l:min(u,n)],axis=1)
    q = order[:,seeded_order(size)]
    draw = np.take_along_axis(x,q,axis=1)
    draw[q<0] = -1e6
    ref = x==REF_MARK
    on = np.take_along_axis(ref,q,axis=1) & (q>=0)
    draw[on] = REF
    wt = on.any(axis=1).astype(float)
    while draw.shape[1]>1:
        a,b = draw[:,::2],draw[:,1::2]
        ra,rb = on[:,::2],on[:,1::2]
        p = chance(np.clip(a-b,-10000,10000))
        wt *= np.where(ra,p,np.where(rb,1-p,1)).prod(1)
        draw = np.where(ra|(~rb & (rng.random(p.shape)<p)),a,b)
        on = ra|rb
    return wt


REF_MARK = 1e6


def simulate(levels,layout,seed,draws=None):
    rng = np.random.default_rng(seed)
    field = sorted(levels,reverse=True)[:-1]
    field.insert(1,REF_MARK)
    groups = layout['groups']
    count = draws or (65536 if groups else 8192)
    if not groups:
        return float(elimination(np.tile(np.array(field,float),(count,1)),rng).mean())
    # Randomize entrants, retain one leading seed per group for the Olympics.
    # Finals use open groups as in the previous model.
    g = len(groups)
    entrants = np.tile(np.asarray(field,float),(count,1))
    seeded = g if g>2 else 0
    seed_rank = rng.permuted(np.tile(np.arange(seeded),(count,1)),axis=1)
    entrants[:,:seeded] = np.asarray(field)[seed_rank]
    entrants[:,seeded:] = rng.permuted(entrants[:,seeded:],axis=1)
    adv = layout['advance']
    winners = []
    start = seeded
    for j,size in enumerate(groups):
        end = start+size-int(bool(seeded))
        z = entrants[:,start:end]
        if seeded:
            z = np.column_stack([entrants[:,j],z])
        start = end
        v = np.where(z==REF_MARK,REF,z)
        wins = np.zeros_like(z)
        head = {}
        for u,k in itertools.combinations(range(size),2):
            won = rng.random(count)<chance(v[:,u]-v[:,k])
            head[u,k] = won
            wins[:,u] += won
            wins[:,k] += ~won
        # Head-to-head for two tied entrants, random order for larger ties.
        tied = (wins[:,:,None]==wins[:,None,:]).sum(2)
        order = wins+rng.random(wins.shape)*.25
        for (u,k),won in head.items():
            pair = (wins[:,u]==wins[:,k]) & (tied[:,u]==2)
            order[:,u] += .5*(pair & won)
            order[:,k] += .5*(pair & ~won)
        winners.append(np.take_along_axis(z,np.argsort(-order,axis=1)[:,:adv],axis=1))
    first = np.column_stack([z[:,0] for z in winners])
    if adv==2:
        # Group winners face runners-up from other groups.
        second = np.column_stack([z[:,1] for z in winners])
        perm = rng.permuted(np.tile(np.arange(g),(count,1)),axis=1)
        first = np.take_along_axis(first,perm,axis=1)
        second = np.take_along_axis(second,perm,axis=1)
        # Random derangement, one runner-up per other group.
        choices = np.asarray([p for p in itertools.permutations(range(g)) if all(i!=k for i,k in enumerate(p))])
        second = np.take_along_axis(second,choices[rng.integers(len(choices),size=count)],axis=1)
        bracket = np.empty((count,2*g))
        bracket[:,::2],bracket[:,1::2] = first,second
        result = bracket[:,np.argsort(seeded_order(2*g))]
    else:
        # Place the groups of seeds 1 and 2 in opposite halves.
        perm = np.argsort(seed_rank,axis=1)
        result = np.take_along_axis(first,perm,axis=1)
    return float(elimination(result,rng,seeded=adv==1).mean())


def calibrate(records):
    """Fit the logistic scale on prior completed matches only. A ridge
    centered at 1 anchors the raw Elo conversion when the format is rare."""
    if not records:
        return 1.,.001
    gap,win,num,den = np.array(records).T
    x = gap*LOG
    factor = 1.
    for _ in range(8):
        p = chance(factor*gap)
        factor += (x@(win-p)-150*(factor-1))/(x**2@(p*(1-p))+150)
    # Expected share of points for a given standardized gap.
    prior = 1e9
    slope = (num.sum()+.001*prior)/(den.sum()+prior)/factor
    return float(factor),float(np.clip(slope,.0002,.003))


def update_records(history,r,gap):
    if r['status']!='complete' or r['winner'] not in ('1','2') or abs(gap)>1200:
        return
    pts = points(r['score']) if r.get('score_detail')!='result_only' else None
    num = den = 0.
    if pts:
        a,b = pts
        logit = math.log(max(.5,a)/max(.5,b))
        num,den = (a+b)*gap*logit,(a+b)*gap**2
    history[r['format']].append((gap,int(r['winner']=='1'),num,den))


def performance(games,slope):
    if len(games)<3:
        return None
    lo,hi = -2000.,4000.
    for _ in range(48):
        v = (lo+hi)/2
        expected = sum((a+b)/(1+math.exp(-slope*(v-u))) for u,a,b in games)
        if expected<sum(a for u,a,b in games):
            lo = v
        else:
            hi = v
    return round((lo+hi)/2,3)


def retirement_weight(score,fmt):
    # Effective share of a best-of-three match, capped below a completed win.
    pts = points(score)
    if not pts:
        return 0.
    target = int(fmt.split('-')[-1]) if fmt.split('-')[-1].isdigit() else 21
    typical = target*(4 if target==7 else 2.5)
    return min(.95,max(pts)/typical)


def award(row,levels,slope):
    games = []
    costs = []
    weights = []
    for i,((name,_,rd,*ret),score) in enumerate(zip(row['beat'],row['beatSc'])):
        v = levels.get(name)
        pts = points(score)
        weight = retirement_weight(score,row['format']) if ret else 1.
        weights.append(round(weight,3))
        if v is not None:
            costs.append((i,-math.log(chance(REF-v))*weight))
            if pts and not ret:
                games.append((v,*pts))
        row['beat'][i] = [name,None if v is None else round(v),rd,*ret]
    for i,(name,_,rd,score) in enumerate(row['lost']):
        v = levels.get(name)
        row['lost'][i][1] = None if v is None else round(v)
        if v is not None and points(score):
            games.append((v,*points(score)))
    row['weights'] = weights
    row['perfN'] = len(games)
    row['perf'] = performance(games,slope) if row['format'] in ('rally-21','sideout-15','sideout-11') else None
    # Keep the four most difficult wins as a secondary comparison, including
    # fractional retirements. Repeated opponents count as separate matches.
    row['hard'] = [i for i,_ in sorted(costs,key=lambda x:-x[1])[:4]]
    row['knownWins'] = len(costs)
    row['path4'] = round(math.exp(-sum(c for i,c in costs if i in row['hard'])),6)
    late = all(v is not None for _,v,rd,*_ in row['beat'] if rd in ('QF','SF','F'))
    ok = late and len(costs)>=min(4,len(row['beat'])) and len(costs)>=3
    row['path'] = round(math.exp(-sum(c for _,c in costs)),8) if ok else None


def rank(rows):
    for key,prefix,high in [('chanceM','midx',False),('path','rpidx',False),('perf','perfIdx',True)]:
        for era in (None,'ra','so'):
            name = prefix+('All' if era is None else '')
            group = [r for r in rows if era is None or r['era']==era]
            good = sorted((r for r in group if r[key] is not None),key=lambda r:r[key],reverse=high)
            for r in group:
                r[name] = None
            i = 0
            for _,ties in itertools.groupby(good,key=lambda r:r[key]):
                block = list(ties)
                val = round(100*(1-(i+(len(block)-1)/2)/max(1,len(good)-1)))
                for r in block:
                    r[name] = val
                i += len(block)


def event_score(d,row,ms,level,pool,base,beta,slope,cal_n,report):
    names = sorted({r[k] for r in ms for k in ('team1','team2')})
    assert len(names)==row['n']
    def scaled(n):
        raw = level(n)
        return (raw-base)*beta if raw is not None else None
    levels = {n:scaled(n) for n in names}
    top = sorted((n for n in names if levels[n] is not None),key=lambda n:-levels[n])
    row['top8'] = [[n,round(levels[n])] for n in top[:8]]
    row['cover'] = len(top)
    row['depth'] = round(np.mean([levels[n] for n in top[:8]])) if top else None
    row['calN'] = cal_n
    row['scale'] = round(beta,5)
    row['pool'] = len(pool)
    row['champLv'] = round(levels[row['champ']]) if levels.get(row['champ']) is not None else None
    key = lambda n: tuple(sorted(n.split(' / ')))
    present = {key(x) for x in names}
    row['miss'] = [n for v,n in pool[:10] if key(n) not in present]
    row['att'] = min(10,len(pool))-len(row['miss'])
    quarter = {m[k] for m in ms for k in ('team1','team2') if archive['rnd'](m['round'],row['ev']) in ('F','SF','QF')}
    row['qfK'] = sum(levels[n] is not None for n in quarter)
    row['thin'] = len(top)<min(32,.75*len(names)) or len(pool)<20 or row['disrupted']
    ok = len(pool)>=10 and (len(top)>=min(32,.75*len(names)) or (len(top)>=16 and len(top)>=.5*len(names)))
    layout = structure(ms,row['ev'],len(names),d.endswith('D'))
    row['layout'] = layout
    seed = int.from_bytes(hashlib.sha256(f"{d}-{row['ev']}-{row['y']}".encode()).digest()[:8],'big')
    vals = [FLOOR if levels[n] is None else levels[n] for n in names]
    row['chanceM'] = round(simulate(vals,layout,seed),8) if ok else None
    award(row,levels,slope)
    if len(pool)<10:
        row['path'] = row['perf'] = None
    for r in ms:
        a,b = levels[r['team1']],levels[r['team2']]
        if r['status']=='complete' and a is not None and b is not None and a!=b and r['winner'] in ('1','2'):
            gap = abs(a-b)
            report.append((d,row['y'],row['ev'],row['format'],int((a>b)==(r['winner']=='1')),
                           chance(gap/beta),chance(gap),cal_n))
    for k in ('idx','idxAll','pidx','pidxAll','chance'):
        row.pop(k,None)


def build(d,rows,db,report):
    dbl = d.endswith('D')
    updates = defaultdict(dict)
    if dbl:
        for p in db['players']:
            if p['d']==d:
                for z in p['c']:
                    updates[month(z[0])][p['n']] = z[3]
    else:
        for z in read('reports/career-curves.csv'):
            if z['discipline']==d:
                updates[month(z['month'])][z['player']] = float(z['live'])
    calendar = defaultdict(list)
    events = defaultdict(list)
    members = {}
    for r in read(archive['FILES'][d]):
        if not r['team1'] or not r['team2']:
            continue
        for k in ('team1','team2'):
            members[r[k]] = tuple(sorted((r[k+'_p1'],r[k+'_p2']))) if dbl else (r[k],)
        calendar[month(r['date'])].append(r)
        if r['round']=='3/4' or r['round'].startswith('Q Qual'):
            continue
        ev = next((k for k,v in archive['EVENTS'].items() if v[2](r['tournament'],r['tier'])),None)
        if ev:
            events[ev,archive['season'](ev,r['date'])].append(r)
    schedule = defaultdict(list)
    for row in rows:
        ms = events[row['ev'],row['y']]
        start = min(r['date'] for r in ms)
        schedule[month(start)].append((row,ms))
        row['start'] = start
        if row['ev']=='OG' and row['y']>=2012:
            for z in row['beat']+row['lost']:
                if z[2] in ('R1','R2','R3'):
                    z[2] = 'G'
    current,active = {},{}
    appearances,pair_count = Counter(),Counter()
    history = defaultdict(list)
    sizes = {}
    for t in range(min(calendar),max(calendar)+1):
        # Only updates through the prior calendar month are visible at this point.
        def level(n):
            ps = members[n]
            if any(p not in current or t-current[p][0]>18 or appearances[p]<5 for p in ps):
                return None
            return sum(current[p][1] for p in ps)/len(ps)
        eligible = [(last,n) for ps,(last,n) in active.items() if t-last<=18 and pair_count[ps]>=5]
        sizes[t] = sum(t-last<=12 for last,n in eligible)
        for row,ms in schedule[t]:
            # If participation collapses, avoid normalizing returning players
            # against a depleted field. Keep attendance on its 12-month window.
            pool,extended = [],[]
            for last,n in eligible:
                v = level(n)
                if v is not None:
                    extended.append((v,n))
                    if t-last<=12:
                        pool.append((v,n))
            pool.sort(reverse=True)
            row['disrupted'] = sizes[t]<.6*sizes.get(t-12,0)
            use = sorted(extended,reverse=True) if row['disrupted'] else pool
            base = float(np.mean([x[0] for x in use[:20]])) if use else 1500.
            records = history[row['format']]
            beta,slope = calibrate(records)
            event_score(d,row,ms,level,pool,base,beta,slope,len(records),report)
        for r in calendar[t]:
            a,b = level(r['team1']),level(r['team2'])
            if a is not None and b is not None:
                update_records(history,r,a-b)
        for r in calendar[t]:
            if r['status'] not in ('complete','retired'):
                continue
            for side in ('team1','team2'):
                n = r[side]
                ps = members[n]
                appearances.update(ps)
                active[ps] = t,n
                pair_count[ps] += 1
        current.update({p:(t,v) for p,v in updates[t].items()})
    rank(rows)
    print(d,len(rows),*(sum(r[k] is not None for r in rows) for k in ('midx','rpidx','perfIdx')),flush=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--report',type=Path)
    parser.add_argument('--write',action='store_true')
    args = parser.parse_args()
    template = json.loads((ROOT/'worlds-strength.json').read_bytes())
    db = json.loads((SRC/'reports/doubles-all.json').read_bytes())
    data = {k:template[k] for k in ('events','ref','pathN',*DISC)}
    data['version'] = 2
    report = []
    for d in DISC:
        build(d,data[d],db,report)
    # Canonical pair links even when the order in the match file differs.
    teams = json.loads((ROOT/'doubles-data.json').read_bytes())['teams']
    data['pairPages'] = {}
    for d in DISC[2:]:
        names = set()
        for r in data[d]:
            names.update([r['champ'],*r['miss']])
            names.update(z[0] for k in ('beat','lost','top8') for z in r[k])
        known = {frozenset(t['n'].split(' / ')):t['n'] for t in teams if t['d']==d}
        data['pairPages'][d] = {n:known[frozenset(n.split(' / '))] for n in sorted(names)
                                if frozenset(n.split(' / ')) in known}
    if args.report:
        with args.report.open('w',encoding='utf-8',newline='') as f:
            writer = csv.writer(f)
            writer.writerow('group year event format won raw calibrated priorMatches'.split())
            writer.writerows(report)
    if args.write:
        (ROOT/'major-scores.json').write_text(json.dumps(data,ensure_ascii=False,
            separators=(',',':'),allow_nan=False),encoding='utf-8')


if __name__=='__main__':
    main()
