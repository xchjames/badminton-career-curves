// A profile links event records. Every series and summary still belongs to one event.
window.Profile = (() => {
  const {T, esc, label, signed, month, shortDisc, playerUrl, discName} = Site;
  const mi = m => +m.slice(0,4)*12 + +m.slice(5,7)-1;
  const key = t => Math.floor(t/12)+"-"+String(t%12+1).padStart(2,"0");
  const nameOf = person => label(person.events[0][1]);
  const sub = person => {
    const n = person.events[0][1];
    return [!Site.EN && Site.dn(n)!==nameOf(person) ? Site.dn(n) : "", person.country,
      person.year && T(person.year+" 年生", "born "+person.year)].filter(Boolean).join(" · ");
  };
  function tabs(person, active, currentName) {
    if (!person) return "";
    const events=[["all",Site.profileUrl({d:person.events[0][0],n:person.events[0][1]})],
      ...person.events.map(([d,n]) => [d,playerUrl(d,n)])];
    let records = "";
    if (person.alternate) {
      const alternatives = person.alternate.filter(([d])=>d===active);
      if (active === "all") {
        const labels = person.alternate.map(([d,n])=>shortDisc(d)+" · "+Site.dn(n));
        records = '<p class="record-note">'+T("总览显示各项目的主记录。进入对应项目可切换其他登记名。","Overview uses the primary series. Open an event for other recorded names.")+" "+esc(labels.join(" / "))+"</p>";
      } else if (alternatives.length) {
        const options = [person.events.find(([d])=>d===active), ...alternatives].map(([d,n])=>
          '<a data-event="'+d+'" href="'+playerUrl(d,n)+'"'+(currentName===n?' aria-current="page"':'')+'>'+esc(Site.dn(n))+'</a>');
        records = '<div class="record-note">'+T("按登记名查看独立评分记录","Separate series by recorded name")+'<div class="record-links">'+options.join("")+'</div></div>';
      }
    }
    if (person.events.length < 2) return records;
    return `<nav class="profile-tabs" style="--count:${events.length};--at:${events.findIndex(([d])=>d===active)}" aria-label="${T("球员项目","Player events")}">
      ${events.map(([d,href])=>`<a data-event="${d}" href="${href}" ${active===d?'aria-current="page"':''} title="${d==="all"?T("总览","Overview"):esc(discName(d))}">${d==="all"?T("总览","Overview"):shortDisc(d)}</a>`).join("")}
    </nav>${records}`;
  }

  function overview(main, person, entries, signal) {
    const name=nameOf(person), title=name+" · "+T("多项目生涯","Career by event");
    document.title=title;
    const series=entries.map((p,i)=>({p,color:"var(--s"+(i+1)+")",
      points:p.r.c.map(row=>({t:mi(row[0]),v:row[5],m:row[0]}))}));
    const points=series.flatMap(s=>s.points), times=[...new Set(points.map(q=>q.t))].sort((a,b)=>a-b);
    const first=times[0],last=times.at(-1),span=key(first).slice(0,4)+"–"+key(last).slice(0,4);
    const caption=T("各项目分别与同时代前 20 比较。可对照起伏和巅峰时间，分数不能直接换算成跨项目实力。","Each event has its own top-20 benchmark. Compare the timing of peaks and trends. The scores measure different fields.");
    main.innerHTML=`<div class="crumb"><a href="players.html">${T("球员","Players")}</a>　/　${T("生涯总览","Career overview")}</div>
      <div class="head"><div><h1>${esc(name)}<small>${esc(sub(person))}</small></h1>
      <p class="sum">${span}　·　${T(entries.length+" 个项目",entries.length+" events")}</p></div>
      <div class="acts"><button class="btn" id="copy">${T("复制链接","Copy link")}</button><button class="btn" id="save">${T("存图","Save image")}</button></div></div>
      ${tabs(person,"all")}
      <div class="overview-grid"><section>
        <div class="ov-legend">${series.map(({p,color})=>`<b style="--series:${color}">${esc(discName(p.d))}</b>`).join("")}</div>
        <div class="cwrap"><svg class="chart" id="overview" tabindex="0" role="img" aria-label="${esc(title)}"></svg></div>
        <div id="readout"></div><p class="fig">${caption}</p></section>
        <aside class="stats"><h2>${T("各项目巅峰","PEAK BY EVENT")}</h2>
        ${series.map(({p,color})=>`<a class="ov-row" data-event="${p.d}" href="${playerUrl(p.d,p.n)}" style="--series:${color}">
          <span>${esc(discName(p.d))}　↗</span>
          <strong>${p.r.peakCut?"≥ ":""}${signed(p.r.peakRel)}</strong>
          <small>${month(p.r.peakRelAt)}</small>
          <small>${p.first.slice(0,4)}–${p.last.slice(0,4)} · ${p.m} ${T("场","matches")}</small>
        </a>`).join("")}</aside></div>`;
    const svg=document.getElementById("overview"), readout=document.getElementById("readout");
    let at=times.length-1, x, width;
    function show(i) {
      at=i;
      const t=times[i],left=x(t);
      svg.querySelector(".ov-cursor").setAttribute("d","M"+left+" 16V326");
      readout.innerHTML="<b>"+month(key(t))+"</b>"+series.map(({p,points,color})=>{
        const q=points.find(r=>r.t===t);
        return `<span style="color:${color}">${shortDisc(p.d)}　${q?signed(q.v):"—"}</span>`;
      }).join("");
    }
    function draw() {
      if(signal.aborted)return;
      width=Math.max(260,svg.parentElement.clientWidth);
      const L=47,R=width-18, vals=points.map(q=>q.v);
      const step=Math.max(25,Math.ceil((Math.max(0,...vals)-Math.min(0,...vals))/250)*50);
      const lo=Math.floor((Math.min(0,...vals)-5)/step)*step,hi=Math.ceil((Math.max(0,...vals)+5)/step)*step;
      x=t=>first===last?(L+R)/2:L+(t-first)/(last-first)*(R-L);
      const y=v=>16+(hi-v)/(hi-lo)*310;
      svg.setAttribute("viewBox","0 0 "+width+" 360");
      let s="";
      for(let v=lo;v<=hi;v+=step) s+=`<path d="M${L} ${y(v)}H${R}" stroke="var(--${v?'line':'zero'})"/><text x="${L-7}" y="${y(v)+4}" text-anchor="end">${signed(v)}</text>`;
      const years=Math.floor(last/12)-Math.floor(first/12);
      const stride=Math.max(1,Math.ceil((years+1)*62/(R-L)));
      let lastX=-100;
      for(let t=first;t<=last;t=(Math.floor(t/12)+stride)*12) {
        if (x(t)-lastX<42)continue;
        s+=`<text x="${x(t)}" y="349" text-anchor="middle">${Math.floor(t/12)}</text>`;
        lastX=x(t);
      }
      for(const {p,points,color} of series){
        const path=points.map(({t,v},i)=>(i && t-points[i-1].t<=12?"L":"M")+x(t)+" "+y(v)).join(" ");
        s+=`<path class="ov-line" d="${path}" stroke="${color}" stroke-width="2.4" stroke-linejoin="round" fill="none"/>`;
        for(const q of points){
          const peak=q.m===p.r.peakRelAt;
          s+=`<circle cx="${x(q.t)}" cy="${y(q.v)}" r="${peak?4.5:1.6}" fill="${color}" stroke="${peak?'var(--bg)':'none'}"/>`;
        }
      }
      svg.innerHTML=s+'<path class="ov-cursor" stroke="var(--muted)" stroke-dasharray="3 4"/>';
      show(at);
    }
    const move=e=>{
      const rect=svg.getBoundingClientRect(),pos=(e.clientX-rect.left)*width/rect.width;
      show(times.reduce((best,t,i)=>Math.abs(x(t)-pos)<Math.abs(x(times[best])-pos)?i:best,0));
    };
    svg.onpointermove=svg.onpointerdown=move;
    svg.onkeydown=e=>{
      if(!["ArrowLeft","ArrowRight"].includes(e.key))return;
      e.preventDefault();show(Math.max(0,Math.min(times.length-1,at+(e.key==="ArrowRight"?1:-1))));
    };
    draw();
    const observer=new ResizeObserver(draw);
    observer.observe(svg.parentElement);
    signal.addEventListener("abort",()=>observer.disconnect());
    document.getElementById("copy").onclick=e=>Site.copyLink(e.currentTarget);
    document.getElementById("save").onclick=()=>{
      const copy=svg.cloneNode(true);
      copy.querySelector(".ov-cursor").remove();
      const css=getComputedStyle(document.documentElement);
      for(const node of copy.querySelectorAll("*"))for(const attr of ["stroke","fill"]){
        const m=node.getAttribute(attr)?.match(/^var\((--[\w-]+)\)$/);
        if(m)node.setAttribute(attr,css.getPropertyValue(m[1]).trim());
      }
      const holder=document.createElement("div");
      holder.hidden=true;
      holder.append(copy);
      main.append(holder);
      try {
        Site.saveChart(copy,{title,caption:entries.map(p=>shortDisc(p.d)+" "+signed(p.r.peakRel)+" ("+p.r.peakRelAt+")").join("    "),file:name+"-overview"});
      } finally { holder.remove(); }
    };
  }
  return { tabs, nameOf, sub, overview };
})();
