// Browser implementation of iteration-04 / full, with a two-calendar-day delay.
// A date is a day number relative to the same epoch as sim-data.json.
(function (root) {
  "use strict";
  const sigmoid = z => 1 / (1 + Math.exp(-Math.max(-30, Math.min(30, Math.abs(z) < 1e-12 ? 0 : z))));
  const dot = (w, x) => Object.keys(w).reduce((z, k) => z + w[k] * x[k], 0);
  function released(rows, cut) {
    let l = 0, h = rows.length;
    while (l < h) {
      const m = (l + h) >> 1;
      if (rows[m][0] <= cut) l = m + 1;
      else h = m;
    }
    return l;
  }

  class Research {
    constructor(data, discipline) {
      if (data.version !== 1 || data.discipline !== discipline || data.lag !== 2 ||
          data.epoch !== "1980-01-01" || !data.years[2026]) throw Error("研究数据版本不匹配");
      this.data = data;
      this.ids = new Map(data.names.map((name, i) => [name, i]));
      this.history = data.names.map(() => []);
      this.pairs = new Map();
      for (const r of data.history) {
        const a = r[1], b = r[2], k = this.key(a, b);
        this.history[a].push(r);
        this.history[b].push(r);
        if (!this.pairs.has(k)) this.pairs.set(k, []);
        this.pairs.get(k).push(r);
      }
      this.last = data.history.at(-1)[0];
    }
    key(a, b) { return a < b ? a + "," + b : b + "," + a; }

    // Only the prefix released before this prediction may enter any feature.
    at(day, event = 0) {
      if (day === this.day && event === this.event) return this;
      const year = new Date(Date.UTC(1980, 0, 1) + day * 86400000).getUTCFullYear();
      const model = this.data.years[Math.min(2026, year)];
      if (!model || year > 2027) throw Error("该年份没有研究模型");
      this.model = model;
      this.day = day;
      this.cut = day - this.data.lag;
      this.event = event;
      this.cache = new Map();
      this.latest = this.data.history[released(this.data.history, this.cut)-1]?.[0];
      return this;
    }

    state(name) {
      if (this.cache.has(name)) return this.cache.get(name);
      const id = this.ids.get(name), rows = this.data.states[id] || [], scale = this.data.scale;
      const r = rows[released(rows, this.cut) - 1], last = r ? r[0] : null;
      const idle = r ? this.day - last : 0;
      const filters = this.data.filters.map(([,sd,drift], i) => r ?
        [r[2*i+1]/scale, Math.min(sd*sd, r[2*i+2]/scale + drift*drift*idle/365.25)] : [0, sd*sd]);
      const hist = this.history[id] || [], n = released(hist, this.cut);
      const st = {id, filters, last, idle, n, elo: 1500+1000*filters[0][0], rd: 1000*Math.sqrt(filters[0][1])};
      this.cache.set(name, st);
      return st;
    }

    // One history row is day, A, B, rallies, event ID, games, standard format,
    // A won, then scaled residuals and score-shape features from profiles.py.
    profile(st) {
      if (st.profile) return st.profile;
      const {id, n, idle} = st, rows = this.history[id], scale = this.data.scale;
      let annual=0, month=0, load=0, form=0, count=0, pts14=0, pts3=0, station=0, games=0, eventSum=0;
      let w=0, sum=0, square=0, opposition=0, upset=0, short=0, sw=0;
      let wk=0, tight=0, big=0, third=0, edge=0, shift=0, opener=0;
      for (let i=n-1; i>=0; i--) {
        const r = rows[i], age = this.day-r[0];
        if (age > 1095) break;
        const v = 2 ** (-age/365), side = (id === r[1] ? 1 : -1)/scale, z = side*r[9];
        if (age<=365) annual++;
        if (age<=28) month++;
        if (age<=10) load+=r[3];
        if (age<=14) pts14+=r[3];
        if (age<=3) pts3+=r[3];
        if (this.event && r[4] === this.event && age<=21) {
          form+=side*r[8]; count++;
          if (age<=14) { station+=r[3]; games+=r[5]; eventSum+=z; }
        }
        w+=v; sum+=v*z; square+=v*z*z; opposition+=v*r[17]/scale; upset+=v*side*r[10];
        if (age<=180) { const b=2**(-age/45); short+=b*z; sw+=b; }
        if (r[6]) {
          wk+=v; tight+=v*r[11]/scale; big+=v*r[12]/scale; third+=v*r[13]/scale;
          edge+=v*side*r[14]; shift+=v*side*r[15]; opener+=v*side*r[16];
        }
      }
      const res = sum/(w+10);
      st.profile = {
        experience:Math.log1p(n), new:+!n, gap:Math.log1p(idle), active:Math.log1p(annual),
        month:month/5, load:load/500, form:form/(count+3), returning:+(idle>180), week:+(n>0 && idle<=7),
        res, trend:short/(sw+6)-res, dispersion:(square-w)/(w+15), conversion:(upset-.3*sum)/(w+12),
        opposition:opposition/(w+10), pts14, pts3, station, games, stationRes:eventSum/(games+5),
        tight:(tight-.18*wk)/(wk+15), big:(big-.23*wk)/(wk+15), third:(third-.33*wk)/(wk+15),
        edge:edge/(wk+15), shift:shift/(wk+15), opener:opener/(wk+15)
      };
      return st.profile;
    }

    pair(a,b) {
      const rows = this.pairs.get(this.key(a.id,b.id)) || [], n = released(rows,this.cut);
      let wins=0, sum=0, total=0, mass=0, point=0, win=0, shift=0, first=0;
      for (let i=0; i<n; i++) {
        const r=rows[i], age=this.day-r[0], v=2**(-age/730), u=2**(-age/1095);
        const sign=(a.id===r[1] ? 1 : -1)/this.data.scale;
        wins+=sign>0 ? r[7] : 1-r[7]; total+=u; sum+=u*sign*r[8];
        mass+=v; point+=v*sign*r[9]; win+=v*sign*r[10]; shift+=v*sign*r[15]; first+=v*sign*r[16];
      }
      return {n,wins,h2h:sum/(total+4),repeat:total/(total+4),mass,point:point/(mass+5),
              win:win/(mass+5),shift:shift/(mass+8),first:first/(mass+8)};
    }

    forecast(left,right,home=0,qual=0) {
      if (left===right) throw Error("不能与自己对阵");
      const a=this.state(left), b=this.state(right), h=this.pair(a,b);
      const x=this.profile(a), y=this.profile(b);
      const diff=k=>x[k]-y[k], cross=(k,l)=>x[k]*y[l]-y[k]*x[l];
      const f={home};
      this.data.filters.forEach(([key,,,noise],i)=>{
        const [u,v]=a.filters[i], [w,r]=b.filters[i];
        f[key]=(u-w)/Math.sqrt(v+r+noise);
      });
      const gap=f.skill, sparse=Math.min(a.n,b.n);
      Object.assign(f, {unc:(a.rd-b.rd)/200, uncertain:gap*(Math.hypot(a.rd,b.rd)-200)/200,
        shape:gap*Math.abs(gap)/3, pace:f.recent-f.steady, rookie:sparse?0:gap,
        h2h:h.h2h, repeat:gap*h.repeat});
      for (const key of ["experience","new","gap","active","month","load","form","returning","week"]) f[key]=diff(key);
      const logits={};
      for (const [key,w] of Object.entries(this.model.base)) {
        const p=Math.max(1e-10,Math.min(1-1e-10,sigmoid(dot(w,f))));
        logits[key]=Math.log(p/(1-p));
      }
      const z=Object.values(logits).reduce((s,v)=>s+v,0)/5;
      const net=this.model.network, l=net[a.id], r=net[b.id];
      const latent=l && r ? (l[0]*r[1]-l[1]*r[0]+l[2]*r[3]-l[3]*r[2])/this.data.scale**2 : 0;
      const features={
        z, shape:z*Math.abs(z)/3, debut:sparse?0:z, sparse:z/(1+sparse/5),
        learning:1/(1+b.n/10)-1/(1+a.n/10), qual:z*qual, new_qual:f.new*qual, new:f.new,
        experience:f.experience, unc:f.unc, gap:f.gap, recent:f.active, load:f.load, prior:f.h2h,
        same_event:f.form, home, pace:f.pace, disagreement:logits.slow-logits.context,
        depth:z*Math.log1p(sparse)/4,
        dev_long:4*diff("res"),dev_trend:3*diff("trend"),dev_vol:diff("dispersion"),
        dev_conv:10*diff("conversion"),dev_noise:gap*(x.dispersion+y.dispersion)/2,dev_mismatch:4*diff("opposition"),
        cal_14:diff("pts14")/400,cal_3:diff("pts3")/130,cal_event:diff("station")/200,
        cal_duration:(diff("station")-36*diff("games"))/40,cal_form:4*diff("stationRes"),
        sh_close:6*diff("tight"),sh_big:5*diff("big"),sh_decide:5*diff("third"),
        sh_clutch:12*diff("edge"),sh_change:3*diff("shift"),sh_first:3*diff("opener"),
        sh_gap:gap*(x.big+y.big)*2,sh_big_close:50*cross("big","tight"),
        sh_decide_change:30*cross("third","shift"),sh_first_edge:70*cross("opener","edge"),
        hh_point:5*h.point,hh_win:10*h.win,hh_first:6*h.first,hh_shift:6*h.shift,
        hh_gap:gap*h.mass/(h.mass+5), network:3*latent
      };
      const p=sigmoid(z+dot(this.model.full,features));
      if (!Number.isFinite(p)) throw Error("研究模型参数不完整");
      return {p, pool:sigmoid(z), a, b, h};
    }
  }
  if (typeof module !== "undefined" && module.exports) module.exports=Research;
  else root.SimResearch=Research;
})(globalThis);
