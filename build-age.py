"""Fit the experimental player page on its own singles and stable doubles data.
Run python build-age.py --check <output.csv> for rolling validation, --write to refresh.
Requires numpy. Existing reference coefficients are kept for older clients.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path
import numpy as np

ROOT = Path(__file__).resolve().parent
AGES = np.arange(17, 37)
GROUPS = ['MS','WS','MD','WD','XDM','XDW','MDpair','WDpair','XDpair']
# Month, age, live level, trend, missing trend, months played, later levels.
T, AGE, LEVEL, TREND, MISSING, ACTIVE, FUT = range(7)


def month(s):
    return int(s[:4])*12 + (int(s[5:7]) if len(s) >= 7 else 7) - 1


def sample(players, basis, years, reference=False):
    out = []
    for p in players:
        if not p.get('b'):
            continue
        birth = month(p['b'])
        rows = p.get(basis, p)['c']
        values = {month(r[0]): (r[9] if len(r) > 9 else r[5]+(r[3]-r[1])*r[6], r[5]) for r in rows}
        if not values:
            continue
        first = min(values) + 24
        # Use observed match months. No requirement that the career extends
        # beyond the anchor. Space observations by at least six months.
        dates = range(first, max(values)+1) if reference else sorted(values)
        for t in dates:
            if t < first or (reference and t % 6):
                continue
            now = [values[u][0] for u in range(t-3,t+1) if u in values]
            if not now:
                continue
            level = sum(now)/len(now)
            if level < -1000:
                continue
            before = [values[u][0] for u in range(t-12,t-5) if u in values]
            trend = max(-200,min(200,level-sum(before)/len(before))) if before else 0
            activity = sum(u in values for u in range(t-11,t+1))
            row = [t,(t-birth)/12,level,trend,int(not before),activity]
            for h in range(1,years+1):
                end = t+12*h
                row.append(next((values[u][1] for u in range(end,end-10,-1) if u in values),np.nan))
            out.append(row)
            if not reference:
                first = t+6
    return np.asarray(out)


def features(a, cap, stop):
    age = np.clip(a[:,AGE],17,36)
    # Linear interpolation of adjacent age coefficients, with curvature penalty.
    slots = np.maximum(0,1-abs(age[:,None]-AGES))
    v = np.minimum(a[:,LEVEL],cap)/100
    z = np.clip((age-25)/6,-1,1)
    year = np.minimum(a[:,T],stop)/12
    # Smooth secular drift and a separate transition proxy, not a causal
    # rules coefficient. No extrapolation of unobserved new scoring formats.
    time = np.clip((year-2006)/20,-1,1)
    era = np.clip((year-2006)/2,-.5,.5)
    return np.column_stack([slots,v,np.maximum(v,0),a[:,TREND]/100,a[:,MISSING],
                            (a[:,ACTIVE]-6)/6,time,time*z,era,era*z])


def fit(a, h, stop, activity=False, dynamic=True):
    target = a[:,FUT+h-1]
    if activity:
        y = np.isfinite(target).astype(float)
    else:
        keep = np.isfinite(target)
        a = a[keep]
        y = target[keep]-a[:,LEVEL]
    cap = round(float(np.quantile(a[:,LEVEL],.99,method='nearest')),1)
    x = features(a,cap,stop)
    ridge = np.eye(x.shape[1])*.0001
    # Borrow across ages, more strongly at sparse edges.
    diff = np.diff(np.eye(20),axis=0)
    ridge[:20,:20] += 12*diff.T@diff + 65*np.diff(diff,axis=0).T@np.diff(diff,axis=0)
    ridge[20:,20:] = np.diag([1,12,8,10,25,1600,1600,2400,2400])
    if not dynamic:
        x[:,-4:] = 0
    if activity:
        coef = np.zeros(x.shape[1])
        for _ in range(30):
            p = 1/(1+np.exp(-x@coef))
            step = np.linalg.solve((x.T*(p*(1-p)))@x+ridge*.25,
                                   x.T@(y-p)-ridge@coef*.25)
            coef += step
            if max(abs(step)) < 1e-8:
                break
    else:
        coef = np.linalg.solve(x.T@x+ridge,x.T@y)
        # Limit the influence of unusual gaps and late-career collapses on
        # the typical line. Keep all residuals in the prediction bands.
        for _ in range(6):
            residual = abs(y-x@coef)
            weight = np.minimum(1,1.5*np.median(residual)/np.maximum(1,residual))
            xt = x.T*weight
            coef = np.linalg.solve(xt@x+ridge,xt@y)
    return dict(n=len(y),cap=cap,stop=int(stop),coef=coef.round(7).tolist())


def predict(m,a,activity=False):
    v = features(a,m['cap'],m['stop'])@np.array(m['coef'])
    return 1/(1+np.exp(-v)) if activity else a[:,LEVEL]+v


def pooled_baseline(a,b,h):
    # Original model fit on historical half-year anchors.
    a = a[np.isfinite(a[:,FUT+h-1])]
    counts = np.bincount(np.clip(np.floor(a[:,AGE]+.5),17,36).astype(int),minlength=37)
    ages = np.flatnonzero(counts>=25)
    if not len(ages):
        ages = np.flatnonzero(counts>=10)
    if not len(ages):
        ages = np.array([counts.argmax()])
    cap = round(float(np.quantile(a[:,LEVEL],.99,method='nearest')),1)
    def design(z):
        slot = abs(np.floor(z[:,AGE,None]+.5)-ages).argmin(1)
        return np.column_stack([np.eye(len(ages))[slot],features(z,cap,0)[:,20:24]])
    x = design(a)
    coef = np.linalg.solve(x.T@x+1e-6*np.eye(x.shape[1]),x.T@(a[:,FUT+h-1]-a[:,LEVEL]))
    return b[:,LEVEL]+design(b)@coef


def evaluate(label,a,old,last,years):
    for h in range(1,years+1):
        for year in range(2016,last//12-h+1):
            cutoff = (year-1)*12-1
            train = a[a[:,T]+12*h<=cutoff]
            ref = old[old[:,T]+12*h<=cutoff]
            b = a[(a[:,T]//12==year)&(a[:,T]+12*h<=last)&
                  (a[:,AGE]>=16.5)&(a[:,AGE]+h<=36.5)]
            if len(b)==0 or np.isfinite(ref[:,FUT+h-1]).sum()<10:
                continue
            y = b[:,FUT+h-1]
            has = np.isfinite(y)
            prob = np.isfinite(train[:,FUT+h-1]).mean()
            # Errors below are sums. Divide MAE columns by seen, BS by n.
            row = dict(group=label,h=h,year=year,n=len(y),seen=int(has.sum()),
                       baseMAE=np.nansum(abs(pooled_baseline(ref,b,h)-y)),
                       baseBS=np.sum((has-prob)**2))
            for dynamic,key in [(False,'static'),(True,'era')]:
                for active in (True,False):
                    m = fit(train,h,cutoff-12*h,active,dynamic)
                    q = predict(m,b,active)
                    if active:
                        row[key+'BS'] = np.sum((q-has)**2)
                        row[key+'Expected'] = q.sum()
                    else:
                        row[key+'MAE'] = np.nansum(abs(q-y))
            yield row


def export(proj,models,a,last):
    """Freeze each horizon at its latest observable anchor and fit its own spread."""
    prev = None
    for h,model in enumerate(models,1):
        stop = last-12*h
        train = a[a[:,T]<=stop]
        path = fit(train,h,stop)
        # Calendar terms did not consistently improve activity calibration.
        # No extrapolation of participation beyond five years.
        path['active'] = fit(train,h,stop,activity=True,dynamic=False) if h<=5 else None
        known = train[np.isfinite(train[:,FUT+h-1])]
        residual = known[:,FUT+h-1]-predict(path,known)
        band = np.searchsorted(proj['bands'],known[:,LEVEL],side='right')
        q = np.array(proj['quantiles'])
        widths = []
        for i in range(len(proj['bands'])+1):
            by_distance = np.sort(abs(band-i))
            radius = by_distance[min(99,len(by_distance)-1)]
            widths.append(np.quantile(residual[abs(band-i)<=radius],q,method='nearest'))
        widths = np.asarray(widths)
        if prev is not None:
            widths = np.where(q<.5,np.minimum(prev,widths),
                              np.where(q>.5,np.maximum(prev,widths),widths))
        prev = widths
        path['q'] = np.sort(widths,axis=1).round(1).tolist()
        count = np.bincount(np.clip(np.floor(known[:,AGE]+.5),17,36).astype(int),minlength=37)
        path['sparse'] = [int(k) for k in AGES if count[k]<25]
        model['path'] = path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check',type=Path)
    parser.add_argument('--write',action='store_true')
    args = parser.parse_args()
    if not (args.check or args.write):
        parser.error('Choose --check CSV and/or --write')
    checks = []
    outputs = {}
    for name in ('career','doubles'):
        path = ROOT/(name+'-projection.json')
        proj = json.loads(path.read_bytes())
        raw = (ROOT/(name+'-data.json')).read_bytes()
        data = json.loads(raw)
        for key in (GROUPS[:2] if name=='career' else GROUPS[2:]):
            pair = key.endswith('pair')
            group = data if name=='career' else data['teams' if pair else 'players']
            players = [p for p in group if p['d']==key[:2] and (len(key)!=3 or p['sex']==key[2])]
            for basis in (['r','w'] if name=='career' else ['r']):
                models = proj[key][basis]
                last = max(month(p.get(basis,p)['c'][-1][0]) for p in players)
                a = sample(players,basis,len(models))
                label = key+('w' if basis=='w' else '')
                if args.check:
                    old = sample(players,basis,len(models),True)
                    checks.extend(evaluate(label,a,old,last,len(models)))
                if args.write:
                    export(proj,models,a,last)
                print(label,len(a),flush=True)
        if args.write:
            proj['ageVersion'] = 2
            proj['sourceHash'] = hashlib.sha256(raw.replace(b'\r\n',b'\n')).hexdigest()
            outputs[path] = json.dumps(proj,ensure_ascii=False,separators=(',',':'),allow_nan=False)
    if args.check:
        with args.check.open('w',encoding='utf-8',newline='') as f:
            writer = csv.DictWriter(f,fieldnames=checks[0].keys())
            writer.writeheader()
            writer.writerows(checks)
    for path,content in outputs.items():
        path.write_text(content,encoding='utf-8')


if __name__ == '__main__':
    main()
