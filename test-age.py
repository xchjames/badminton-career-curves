"""Verify age data and Python/browser agreement. Run with python test-age.py."""
import hashlib
import json
import runpy
import subprocess
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent
model = runpy.run_path(str(ROOT/'build-age.py'))
cases = []
for name in ['career','doubles']:
    data = (ROOT/(name+'-data.json')).read_bytes()
    proj = json.loads((ROOT/(name+'-projection.json')).read_bytes())
    assert proj['sourceHash'] == hashlib.sha256(data.replace(b'\r\n',b'\n')).hexdigest()
    for group in model['GROUPS']:
        if group not in proj:
            continue
        for basis in (['r','w'] if name=='career' else ['r']):
            paths = [m['path'] for m in proj[group][basis]]
            for h,p in enumerate(paths,1):
                assert (p['active'] is not None) == (h<=5)
                if p['active']:
                    assert p['active']['n'] >= p['n'] and p['active']['stop']==p['stop']
                assert np.all(np.diff(p['q'],axis=1)>=0)
            for year in (1996,2006,2026):
                # Months around both sides of the transition, with and without trend.
                player = dict(d=group,b=str(year-24)+'-04-21')
                dates = [-26,-3,0] if year==2006 else [-26,-9,-3,0]
                rows = [[f'{(year*12+k)//12}-{(year*12+k)%12+1:02d}',100,0,125,0,
                         -60+k*4,1] for k in dates]
                player[basis] = {'c':rows}
                a = model['sample']([player],basis,len(paths))
                assert len(a)==1 and np.isnan(a[0,6:]).all()
                expected = []
                for p in paths:
                    y = model['predict'](p,a)[0]
                    active = model['predict'](p['active'],a,True)[0] if p['active'] else None
                    expected.append([y,active])
                cases.append([name,player,basis,expected])

script = r"""
const fs = require('fs'), assert = require('assert/strict');
global.window = {};
require('./projection.js');
const P = window.Proj;
let count = 0;
for (const [name,player,basis,expected] of JSON.parse(fs.readFileSync(0,'utf8'))) {
  const proj = require('./'+name+'-projection.json');
  const pts = P.points(player,basis);
  const t = pts.at(-1).i;
  const result = P.projection(proj, player, basis, pts, t, t+6);
  assert.equal(result.rows.length,expected.length);
  for(const [i,r] of result.rows.entries()){
    const [y,active] = expected[i];
    assert(Math.abs(y-r.mean)<1e-7);
    assert(active===null ? r.active===null : Math.abs(active-r.active)<1e-7);
    assert.equal(r.act,null);
    assert(r.chance>=0 && r.chance<=1);
    count++;
  }
  assert(P.projection(proj, player, basis, pts.slice(1), t, t).rows.every(r=>r.active===null));
  assert.equal(P.projection(proj, {...player,b:''}, basis, pts, t, t),null);
}
console.log(count,'browser predictions match Python');
"""
subprocess.run(['node','-e',script],input=json.dumps(cases),text=True,cwd=ROOT,check=True)
