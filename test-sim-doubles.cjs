"use strict";
const assert=require("node:assert/strict");
const path=require("node:path");
const Sim=require("./sim-engine");
const Doubles=require("./sim-doubles");
const sim=new Sim(require("./sim-data.json"));
const draws=require("./sim-pairs-draws.json");
const date=iso=>sim.dayOf(iso);
const reverse=team=>team.split(" / ").reverse().join(" / ");
let nDraw=0;
for (const d of ["MD","WD","XD"]) {
  const data=require("./sim-pairs-"+d+".json"), m=new Doubles(data,d);
  const last=data.matches.at(-1), left=m.fromIds(last[1],last[2]), right=m.fromIds(last[3],last[4]);
  const before=m.at(last[0]+1).forecast(left,right);
  const after=m.at(last[0]+2).forecast(left,right);
  assert.equal(after.h.n,before.h.n+1);
  assert.equal(m.at(last[0]+1).forecast(left,right).p,before.p);
  assert.throws(()=>m.forecast(left,reverse(left)));
  assert.throws(()=>m.forecast(left,left.split(" / ")[0]+" / "+right.split(" / ")[0]));
  assert.equal(m.team("unknown"),null);
  if (d==="XD") {
    assert(!m.valid(m.team("HUANG Dong Ping / WEI Ya Xin")));
    assert(!m.valid(m.team("FENG Yan Zhe / JIANG Zhen Bang")));
    assert(m.valid(m.team("FENG Yan Zhe / WEI Ya Xin")));
  }
  for (const event of Object.values(draws)) {
    const x=event[d]; if(!x) continue;
    nDraw++;
    m.at(date(x.start),x.level);
    const teams=(x.slots||x.groups.flat()).filter(Boolean);
    assert(teams.includes(x.champion));
    assert(teams.every(name=>m.valid(m.team(name))));
    assert.equal(new Set(teams.flatMap(n=>n.split(" / "))).size,2*teams.length);
    const prob=(a,b)=>m.forecast(a,b, x.host ? +(m.team(a).c===x.host) - +(m.team(b).c===x.host) : 0).p;
    const result=x.slots?Sim.knockout(x.slots,prob):
      Sim.groupStage(x.groups,x.adv,prob,{runs:2000,rng:Sim.seeded(12345)});
    assert(Math.abs([...result.title.values()].reduce((sum,v)=>sum+v,0)-1)<1e-8);
    assert([...result.title.keys()].every(n=>teams.includes(n)));
  }
  if (!process.argv[2]) continue;
  const cases=require(path.resolve(process.argv[2],"pairs-"+d+".json"));
  let max=0,hits=0,confidence=0;
  for(const [day,a,b,level,home,y,ref] of cases) {
    const f=m.at(day,level).forecast(a,b,home);
    assert(m.latest<=day-2);
    assert(Math.abs(f.p+m.forecast(b,a,-home).p-1)<1e-12);
    assert.equal(f.p,m.forecast(reverse(a),reverse(b),home).p);
    max=Math.max(max,Math.abs(f.p-ref));
    hits+=.5+.5*Math.sign(f.p-.5)*(2*y-1);
    confidence+=Math.max(f.p,1-f.p);
  }
  assert(max<1e-6);
  assert.deepEqual([cases.length,hits],{MD:[3425,2493],WD:[3015,2362],XD:[3316,2533.5]}[d]);
  console.log(d,{n:cases.length,hits,confidence:confidence/cases.length,max});
}
assert.equal(nDraw,81);
console.log("Verified doubles draws:",nDraw);
