// Run with node test-period.cjs. Independent, explicit month grid for checking the rolling calculation.
const assert = require("node:assert/strict");
const {summarize, cycles, index, date, rank} = require("./period.js");
const singles = require("./career-data.json");
const {players, teams} = require("./doubles-data.json");
const periods = cycles("2026-12");
assert.equal(index(periods[2].end) - index(periods[2].start) + 1, 60);
assert.equal(index(periods[1].end) - index(periods[1].start) + 1, 36);
for (let k = 1; k < periods.length; k++) assert.equal(index(periods[k].end)+1, index(periods[k-1].start));
const sample = [["2007-12",900],["2008-01",0],["2009-01",12],["2009-12",23],["2010-01",999]];
assert.deepEqual(summarize(sample,"2008-01","2009-12",false), {count:3,peak:23,at:"2009-12",avg:35/3,best:11.5,bestAt:"2008-01"});
assert.equal(summarize(sample,"2008-02","2009-12",false).best,null);
assert.equal(summarize([sample[1],sample[3]],"2008-01","2009-12",false).best,null);
assert.equal(summarize(sample,"2008-02","2008-12",false),null);
assert.equal(summarize(sample,"2010-01","2010-01",false).count,1);
const byMonth = (curve,start,end,rel) => {
  const obs = curve.filter(r => r[0] >= start && r[0] <= end).map(r => [index(r[0]),r[rel ? 5 : 1]]);
  if (!obs.length) return null;
  const grid = new Map(obs);
  for (let i=1; i<obs.length; i++) {
    const [x,a] = obs[i-1], [y,b] = obs[i];
    if (y-x <= 12) for (let j=x+1; j<y; j++) grid.set(j, ((y-j)*a + (j-x)*b)/(y-x));
  }
  const mean = a => a.reduce((sum,n)=>sum+n,0)/a.length;
  const months = obs.map(r => r[1]);
  let best = null, bestAt;
  for (const i of [...grid.keys()].sort((a,b)=>a-b)) {
    const values = Array.from({length:24},(_,k)=>grid.get(i+k));
    if (values.every(Number.isFinite) && (best===null || mean(values)>best+1e-9)) {
      best = mean(values); bestAt = date(i);
    }
  }
  return {count:obs.length,peak:Math.max(...months),avg:mean(months),best,bestAt};
};
let checked = 0;
for (const {start,end} of [periods[1],periods[2],periods[4]]) {
  for (const group of [singles,players,teams]) for (const p of group) {
    for (const curve of p.r ? [p.r.c,p.w.c] : [p.c]) for (const rel of [true,false]) {
      const expected = byMonth(curve,start,end,rel), got = summarize(curve,start,end,rel);
      if (!expected) { assert.equal(got,null); continue; }
      for (const key of ["count","peak","avg","bestAt"]) assert.equal(got[key],expected[key]);
      if (expected.best === null) assert.equal(got.best,null);
      else assert(Math.abs(got.best-expected.best)<1e-7);
      checked++;
    }
  }
}
const ms = singles.filter(p => p.d==="MS");
for (const metric of ["peak","avg","best"]) {
  const rows = rank(ms,{...periods[4],base:"r",rel:true,metric});
  assert(rows.length>20 && rows.every((r,i)=>Number.isFinite(r[metric]) && (!i || rows[i-1][metric]>=r[metric])));
}
console.log("Verified",checked,"non-empty curve summaries across three cycles.");
