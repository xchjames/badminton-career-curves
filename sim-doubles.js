// block_core. A player's state and a partnership's history are distinct.
// File dates count days from 1980-01-01, as in sim-engine.js.
(function(root) {
  "use strict";
  const scale = 400/Math.log(10);
  const parts = name => name.split(" / ");
  function prefix(rows, cutoff) {
    let l=0, h=rows.length;
    while (l<h) {
      const i=(l+h)>>1;
      if (rows[i][0]<=cutoff) l=i+1;
      else h=i;
    }
    return l;
  }
  class Doubles {
    constructor(data,d) {
      if (data.d!==d || data.version!==1) throw Error("双打数据版本不符");
      this.data=data;
      this.names=new Map();
      this.teams=new Map();
      this.pairHistory=new Map();
      this.duels=new Map();
      for (const [i,[name,sex,c,rows,other]] of Object.entries(data.players))
        this.names.set(name,{id:+i,n:name,sex,c,rows,other});
      for (const [t,i,j,k,l,y] of data.matches) {
        const a=this.fromIds(i,j), b=this.fromIds(k,l);
        for (const team of [a,b]) {
          if (!this.pairHistory.has(team)) this.pairHistory.set(team,[]);
          this.pairHistory.get(team).push([t]);
        }
        const key=[a,b].sort().join("|");
        if (!this.duels.has(key)) this.duels.set(key,[]);
        this.duels.get(key).push([t,y?a:b]);
      }
    }
    fromIds(i,j) {
      return [this.data.players[i][0],this.data.players[j][0]].sort().join(" / ");
    }
    at(day,level="standard") {
      if (day===this.day && level===this.level) return this;
      const year=new Date(Date.UTC(1980,0,1)+86400000*day).getUTCFullYear();
      this.weights=this.data.years[Math.min(year,2026)];
      if (!this.weights || !(level in this.data.start)) throw Error("不支持的双打日期或级别");
      this.day=day; this.level=level; this.cut=day-2;
      this.latest=this.data.matches[prefix(this.data.matches,this.cut)-1]?.[0];
      this.individuals=new Map();
      this.cache=new Map();
      return this;
    }
    team(name) {
      const ns=parts(name).sort();
      if (ns.length!==2 || ns[0]===ns[1]) return null;
      const n=ns.join(" / ");
      if (!this.teams.has(n)) {
        const a=this.names.get(ns[0]), b=this.names.get(ns[1]);
        if (!a || !b) return null;
        this.teams.set(n,{n,i:n,d:this.data.d,players:[a,b],c:a.c===b.c?a.c:""});
      }
      return this.teams.get(n);
    }
    valid(team) {
      return team && team.players.map(p=>p.sex).sort().join("")===
        ({MD:"MM",WD:"WW",XD:"MW"})[this.data.d];
    }
    individual(p) {
      if(this.individuals.has(p)) return this.individuals.get(p);
      const data=this.data, r=p.rows[prefix(p.rows,this.cut)-1];
      let s;
      if (!r) {
        const other=p.other.map(h=>h[prefix(h,this.cut)-1]).find(Boolean);
        s={elo:other?other[1]:data.start[this.level],rd:other?data.cross:data.rd,
           n:0,mu:0,v:.08,last:null,idle:Infinity,partner:-1,cov:0};
      } else {
        const [last,elo,rd,vol,n,mu,v,partner,cov]=r, idle=this.day-last;
        s={last,idle,elo,rd:Math.min(data.rd,Math.hypot(rd,vol*scale*Math.sqrt(idle/data.period))),
           n,mu,v:Math.min(.08,v+.135**2/2*idle/365.25),partner,cov};
      }
      this.individuals.set(p,s);
      return s;
    }
    state(name) {
      const team=this.team(name);
      if (!team) return null;
      if (this.cache.has(team)) return this.cache.get(team);
      const [x,y]=team.players, a=this.individual(x), b=this.individual(y);
      const hist=this.pairHistory.get(team.n)||[], n=prefix(hist,this.cut);
      const cov=a.partner===y.id && b.partner===x.id ? a.cov : 0;
      const st={elo:(a.elo+b.elo)/2,rd:Math.hypot(a.rd,b.rd)/2,rdSum:a.rd+b.rd,
        mu:a.mu+b.mu,v:a.v+b.v+2*cov,n,min:Math.min(a.n,b.n),
        idle:Math.max(a.idle,b.idle),last:n?hist[n-1][0]:null};
      this.cache.set(team,st);
      return st;
    }
    forecast(left,right,home=0) {
      const x=this.team(left), y=this.team(right);
      if (!x || !y || x.players.some(p=>y.players.includes(p))) throw Error("对阵需要四名不同球员");
      const a=this.state(x.n), b=this.state(y.n);
      const imprecision=Math.hypot(a.rd,b.rd)/scale;
      const gap=(a.elo-b.elo)*this.data.slope/(scale*Math.sqrt(1+3*imprecision**2/Math.PI**2));
      const features={gap,home,block_z:(a.mu-b.mu)/Math.sqrt(a.v+b.v+.165**2+4/90),
        experience:Math.log((1+a.min)/(1+b.min)),novice:+!a.min- +!b.min,
        rookie_gap:a.min && b.min?0:gap,rd_diff:(a.rdSum-b.rdSum)/500,
        shared:Math.log((1+a.n)/(1+b.n)),fresh:+!a.n- +!b.n};
      const z=Object.entries(this.weights).reduce((s,[k,w])=>s+w*features[k],0);
      if(!Number.isFinite(z)) throw Error("双打模型缺少参数");
      const p=Math.abs(z)<1e-12?.5:1/(1+Math.exp(-z));
      const hist=this.duels.get([x.n,y.n].sort().join("|"))||[], n=prefix(hist,this.cut);
      let wins=0;
      for(let i=0;i<n;i++) wins+=+(hist[i][1]===x.n);
      return {p,a,b,h:{n,wins}};
    }
  }
  if(typeof module!=="undefined" && module.exports) module.exports=Doubles;
  else root.SimDoubles=Doubles;
})(globalThis);
