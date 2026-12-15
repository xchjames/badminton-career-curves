"use strict";
const assert = require("node:assert/strict");
const path = require("node:path");
const Sim = require("./sim-engine.js");
const Research = require("./sim-research.js");
const events = require("./sim-draws.json").events;
const sim = new Sim(require("./sim-data.json"));
const testFolder = process.argv[2];
const hit = (p,y) => .5 + .5*Math.sign(p-.5)*(2*y-1);
let drawCount=0;
for (const d of ["MS","WS"]) {
  const data=require("./sim-research-"+d+".json");
  const m=new Research(data,d);
  assert.throws(()=>m.at(sim.dayOf("2017-12")));
  for (const [y,model] of Object.entries(data.years)) {
    assert(sim.dayOf(model.through)<=sim.dayOf(y+"-01-01")-2);
  }
  // Exercise the release boundary, including the pair and yearly feature switches.
  const row=data.history.at(-1), a=data.names[row[1]], b=data.names[row[2]];
  const before=m.at(row[0]+1).forecast(a,b);
  assert(before.a.last<row[0]);
  const after=m.at(row[0]+2).forecast(a,b);
  assert.equal(after.a.last,row[0]);
  assert.equal(after.h.n,before.h.n+1);
  assert.equal(m.at(row[0]+1).forecast(a,b).p,before.p);
  assert.equal(m.at(sim.dayOf("2026-12")).forecast("new A","new B").p,.5);
  assert.throws(()=>m.forecast(a,a));
  for (const e of events) {
    if (e.start<"2018-01-01") continue;
    const draw=e[d], day=sim.dayOf(e.start);
    m.at(day);
    assert(m.latest<=day-2);
    const players=(draw.slots || draw.groups.flat()).filter(Boolean);
    const prob=(x,y)=>{
      const h=e.host ? +(sim.player(d,x).c===e.host) - +(sim.player(d,y).c===e.host) : 0;
      return m.forecast(x,y,h).p;
    };
    const result=draw.slots ? Sim.knockout(draw.slots,prob) :
      Sim.groupStage(draw.groups,draw.adv,prob,{draw:draw.draw?.map(g=>g==null?null:{g,place:0})});
    assert.equal(result.title.size,players.length);
    assert(Math.abs(Array.from(result.title.values()).reduce((x,y)=>x+y)-1)<1e-9);
    drawCount++;
  }
  if (!testFolder) continue;
  const tests=require(path.resolve(testFolder,"check-"+d+".json"));
  let max=0, hits=0, control=0;
  for (const [day,left,right,home,event,qual,expected,y,old] of tests) {
    const r=m.at(day,event).forecast(left,right,home,qual);
    assert(m.latest<=day-2);
    assert(Math.abs(r.p+m.forecast(right,left,-home,qual).p-1)<1e-12);
    max=Math.max(max,Math.abs(r.p-expected));
    hits+=hit(r.p,y);
    control+=hit(old,y);
  }
  assert(max<1e-6);
  assert.deepEqual([tests.length,hits,control],d==="MS"?[11711,8191,8150]:[9585,7343,7330]);
  console.log(d, {matches:tests.length,hits,control,max});

  // Compare the two engines at month start, with the same home indicator.
  // Include only pairings that both engines can offer in the custom simulator.
  const monthly=[{hits:0,sse:0},{hits:0,sse:0}];
  let count=0;
  for (const [day,left,right,home,,,,y] of tests) {
    const start=sim.dayOf(sim.dateOf(day).slice(0,7));
    const x=sim.player(d,left), z=sim.player(d,right);
    if (!x || !z) continue;
    const old=sim.forecast(x,z,start,home);
    const latest=m.at(start).forecast(left,right,home);
    if (!old || !latest.a.n || !latest.b.n ||
        Math.max(old.a.idle,old.b.idle,latest.a.idle,latest.b.idle)>365) continue;
    count++;
    [old.p,latest.p].forEach((p,i)=>{
      monthly[i].hits+=hit(p,y);
      monthly[i].sse+=(p-y)**2;
    });
  }
  assert.deepEqual([count,...monthly.map(t=>t.hits)],d==="MS"?[9600,6678,6681]:[8088,6242,6260]);
  console.log(d,"monthly",count,monthly.map(t=>({hits:t.hits,brier:t.sse/count})));

  // Separate event-start comparison. Each uses its own data cutoff.
  const draws=require(path.resolve(testFolder,"draw-check.json")).filter(r=>r[0]===d);
  const totals=[{hits:0,brier:0},{hits:0,brier:0}];
  for (const [,id,left,right,y] of draws) {
    const e=events.find(item=>item.id===id), day=sim.dayOf(e.start);
    const x=sim.player(d,left), z=sim.player(d,right);
    const home=e.host ? +(x.c===e.host) - +(z.c===e.host) : 0;
    const probs=[sim.forecast(x,z,day,home).p,m.at(day).forecast(left,right,home).p];
    probs.forEach((p,i)=>{
      totals[i].hits+=hit(p,y);
      totals[i].brier+=(p-y)**2/draws.length;
    });
  }
  assert.deepEqual([draws.length,...totals.map(t=>t.hits)],d==="MS"?[298,221,221]:[289,245,247]);
  console.log(d, "draws",draws.length,{original:totals[0],research:totals[1]});
}
console.log("Verified tournament draws:",drawCount);
