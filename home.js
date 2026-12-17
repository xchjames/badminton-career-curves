(() => {
  const { T, esc, label, signed, month, shortDisc, playerUrl } = Site;
  const $ = id => document.getElementById(id);
  const disciplines = ["MS", "WS", "MD", "WD", "XD"];
  const params = new URLSearchParams(location.search);
  let d = disciplines.includes(params.get("d")) ? params.get("d") : "MS";
  let basis = params.get("base") === "result" ? "w" : "r";
  let series = [], revision = 0;
  const mi = date => +date.slice(0,4) * 12 + +date.slice(5,7) - 1;
  const dateOf = i => `${Math.floor(i/12)}-${String(i%12+1).padStart(2,"0")}`;
  const doubles = () => Site.DOUBLES.has(d);
  const urlOf = p => playerUrl(d, p.n) + (!doubles() && basis === "w" ? "&base=w" : "");
  const peak = p => (p.peakCut ? "≥" : "") + signed(p.peakRel);
  const current = p => p.c.at(-1);
  const pairKey = n => (Array.isArray(n) ? n : n.split(" / ")).map(s => s.toLowerCase().replace(/[\s-]/g,"")).sort().join("/");
  const name = p => esc(label(p.n));
  Site.header("home");
  Site.footer();
  $("bq").placeholder = T("搜索球员，输入中文或英文名", "Search players by name");
  $("bq").setAttribute("aria-label", $("bq").placeholder);
  Site.wireSearch($("bq"), $("bhits"));
  $("disciplines").setAttribute("aria-label", T("项目", "Discipline"));
  $("disciplines").innerHTML = disciplines.map(k => `<button type="button" data-d="${k}" aria-label="${Site.discName(k)}">${shortDisc(k)}</button>`).join("");
  $("basis").setAttribute("aria-label", T("评分依据", "Rating basis"));
  $("basis").innerHTML = `<button data-b="r">${T("按得分","Rallies")}</button><button data-b="w">${T("按胜负","Results")}</button>`;
  $("disciplines").onclick = e => {
    if (e.target.dataset.d && d !== e.target.dataset.d) { d = e.target.dataset.d; render(); }
  };
  $("basis").onclick = e => {
    if (e.target.dataset.b && basis !== e.target.dataset.b) { basis = e.target.dataset.b; render(); }
  };
  function draw() {
    if (!series.length) return;
    const svg = $("hero"), W = svg.clientWidth;
    if (!W) return;
    $("tip").hidden = true;
    const H = svg.clientHeight, L = 42, R = W - 16, B = H - 30;
    const pts = series.flatMap(s => s.rows);
    const first = Math.floor(Math.min(...pts.map(q => q.i))/12)*12;
    const last = Math.ceil(Math.max(...pts.map(q => q.i))/12)*12;
    const high = Math.max(0,...pts.map(q => q.v)), low = Math.min(0,...pts.map(q => q.v));
    const step = [50,100,200,250,300,400,500].find(n => (high-low)/n <= (H < 280 ? 4.8 : 6)) || 600;
    const lo = Math.floor(low/step)*step, hi = Math.ceil(high/step)*step;
    const X = i => L+(R-L)*(i-first)/(last-first||1);
    const Y = v => B-(B-16)*(v-lo)/(hi-lo||1);
    const years = (last-first)/12;
    const stride = [1,2,3,4,5,10,15,20].find(n => years/n <= (R-L)/53) || 25;
    let s = "";
    for (let v = lo; v <= hi; v += step) {
      s += `<path d="M${L} ${Y(v)}H${R}" stroke="var(${v ? "--line" : "--zero"})" ${v ? "" : 'stroke-dasharray="4 3"'}/><text x="${L-9}" y="${Y(v)+4}" text-anchor="end">${signed(v)}</text>`;
    }
    for (let year = Math.ceil(first/12/stride)*stride; year<=last/12; year+=stride)
      s += `<text x="${X(year*12)}" y="${H-7}" text-anchor="middle">${year}</text>`;
    for (const {p, rows, color} of series) {
      const path = rows.map(({i,v},k) => (k && i-rows[k-1].i <= 12 ? "L" : "M") + X(i).toFixed(1)+" "+Y(v).toFixed(1)).join("");
      // A lone month between gaps has no path segment.
      rows.forEach(({i,v},k) => {
        if ((!k || i-rows[k-1].i>12) && (!rows[k+1] || rows[k+1].i-i>12))
          s += '<circle cx="'+X(i)+'" cy="'+Y(v)+'" r="2.2" fill="'+color+'"/>';
      });
      const top = rows.find(q => q.i === mi(p.peakRelAt));
      s += `<path d="${path}" stroke="${color}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" fill="none"/>`;
      if (top) s += `<circle cx="${X(top.i)}" cy="${Y(top.v)}" r="4.8" fill="${color}" stroke="var(--bg)" stroke-width="2"/>`;
    }
    svg.innerHTML = s + '<g id="marker"></g>';
    svg.setAttribute("aria-label", series.map(({p}) => `${label(p.n)} ${peak(p)} · ${month(p.peakRelAt)}`).join(", ") + T("。左右键逐月查看。", ". Use arrow keys to explore."));
    const months = [...new Set(pts.map(q => q.i))].sort((a,b) => a-b);
    let pos = months.indexOf(mi(series[0].p.peakRelAt));
    const tip = $("tip");
    function show(j) {
      pos = Math.max(0, Math.min(j,months.length-1));
      const i = months[pos], x = X(i);
      let marker = `<path d="M${x} 10V${B}" stroke="var(--zero)"/>`;
      let html = `<b>${month(dateOf(i))}</b>`;
      for (const {p,rows,color} of series) {
        const q = rows.find(a => a.i === i);
        if (!q) continue;
        html += `<div><span style="border-color:${color}">${name(p)}</span> <b>${signed(q.v)}</b></div>`;
        marker += `<circle cx="${x}" cy="${Y(q.v)}" fill="${color}" stroke="var(--bg)" stroke-width="2" r="5"/>`;
      }
      $("marker").innerHTML = marker;
      tip.innerHTML = html;
      tip.hidden = false;
      tip.style.left = Math.max(0,Math.min(W-tip.offsetWidth,x < W/2 ? x+10 : x-10-tip.offsetWidth))+"px";
    }
    const hide = () => { tip.hidden = true; $("marker").innerHTML = ""; };
    const move = e => {
      const x = e.clientX-svg.getBoundingClientRect().left;
      show(months.reduce((a,i,b) => Math.abs(X(i)-x) < Math.abs(X(months[a])-x) ? b : a, 0));
    };
    svg.onpointermove = move;
    svg.onpointerdown = move;
    svg.onpointerleave = e => { if (e.pointerType !== "touch") hide(); };
    svg.onpointercancel = svg.onblur = hide;
    svg.onkeydown = e => {
      if (e.key === "Escape") hide();
      if (["ArrowLeft","ArrowRight"].includes(e.key)) {
        e.preventDefault(); show(pos+(e.key==="ArrowLeft" ? -1 : 1));
      }
    };
  }
  document.addEventListener("pointerdown", e => {
    if (!e.target.closest(".plot") && $("marker")) { $("tip").hidden = true; $("marker").innerHTML = ""; }
  });
  new ResizeObserver(draw).observe($("hero"));
  function spark(p, full) {
    const data = p.c, end = mi(data.at(-1)[0]);
    const pts = data.filter(q => full || end - mi(q[0]) < 120);
    const span = end - mi(pts[0][0]);
    if (!span) return "";
    const low = Math.min(...pts.map(q => q[1])), range = Math.max(...pts.map(q => q[1])) - low || 1;
    const line = pts.map((q,i) => (i && mi(q[0])-mi(pts[i-1][0])<=12 ? "L":"M") + (1+80*(1-(end-mi(q[0]))/span)).toFixed(1)+" "+(22-20*(q[1]-low)/range).toFixed(1)).join("");
    return `<svg viewBox="0 0 82 24" aria-hidden="true"><path d="${line}" stroke="currentColor" stroke-width="1.5" fill="none" stroke-linejoin="round"/></svg>`;
  }
  function board(rows, full, latest, bwf) {
    const title = full ? T("历史巅峰榜","All-time peaks") : T("近期实力榜","Active rankings");
    const info = full ? T("取生涯最高月评分。小图显示整段生涯，≥ 表示早期记录不完整。","Best month on record. Lines trace entire careers. ≥ marks incomplete early records.") :
      T("近 12 个月有比赛，按最近参赛月的评分排序。小图显示最近参赛月往前十年的走势。","Played in the last 12 months, ranked by the last month played. Lines cover up to ten years.");
    const sub = full ? T("巅峰月份","Peak month") : month(latest);
    return `<h2>${title}${Site.help(info)}<small>${sub}</small></h2>` + rows.slice(0,10).map((p,i) => {
      const ref = !full && bwf?.[d]?.find(b => pairKey(b.n) === pairKey(p.n));
      const detail = full ? p.peakRelAt.replace("-", ".") : [ref && "BWF "+ref.r, mi(latest)-mi(p.last)>=2 && p.last.replace("-", ".")].filter(Boolean).join(" · ");
      return `<a class="rank" href="${urlOf(p)}"><span class="place">${i+1}</span><span>${name(p)}</span><span class="spark">${spark(p,full)}</span><small>${detail}</small><strong>${full ? peak(p) : signed(current(p)[1])}</strong></a>`;
    }).join("");
  }
  async function render() {
    const id = ++revision;
    const u = new URL(location.href);
    if (d === "MS") u.searchParams.delete("d"); else u.searchParams.set("d",d);
    if (basis === "w" && !doubles()) u.searchParams.set("base","result"); else u.searchParams.delete("base");
    history.replaceState(null, "", u);
    for (const b of $("disciplines").children) b.setAttribute("aria-pressed", b.dataset.d === d);
    for (const b of $("basis").children) b.setAttribute("aria-pressed", b.dataset.b === basis);
    $("basis").hidden = doubles();
    $("title").textContent = T(shortDisc(d)+(doubles()?"组合":"")+"生涯曲线", Site.discName(d));
    $("subtitle").textContent = doubles() ? T("按历史巅峰评分选取前两对组合","Top two pairs by peak rating") : T("按历史巅峰评分选取前两名","Top two players by peak rating");
    $("benchmark").textContent = doubles() ? T("0 分为当月前 20 对组合的平均分","Zero = monthly top 20 pair average") : T("0 分为当月前 20 名的平均分","Zero = monthly top 20 average");
    $("status").textContent = T("正在读取比赛数据…","Loading results…");
    $("compare").hidden = $("tip").hidden = true;
    series = [];
    for (const el of ["leaders","hero","now","best","doors"]) $(el).replaceChildren();
    try {
      const [, data, bwf] = await Promise.all([Site.ready, Site.load("home-data.json"), Site.load("bwf-ranking.json").catch(()=>null)]);
      if (id !== revision) return;
      const { best: all, now: recent, latest } = data[d + (doubles() ? "" : basis)];
      const top = all.slice(0,2);
      series = top.map((p,j)=>({p, color:`var(--s${j+1})`, rows:p.c.map(q=>({i:mi(q[0]), v:q[1]}))}));
      $("leaders").innerHTML = series.map(({p,color})=>`<a class="leader" href="${urlOf(p)}"><i style="background:${color}"></i><span>${name(p)}<small>${month(p.peakRelAt)}</small></span><strong>${peak(p)}</strong></a>`).join("");
      $("compare").href = `curves.html#${d.toLowerCase()}=${top.map(p=>encodeURIComponent(p.n)).join(",")}${basis==="w"&&!doubles()?"&base=result":""}`;
      $("compare").textContent = T("自选对比 →","Compare →");
      $("compare").hidden = false;
      draw();
      $("now").innerHTML = board(recent,false,latest,bwf);
      $("best").innerHTML = board(all,true,latest,bwf);
      $("doors").innerHTML = `<a href="players.html?d=${d}">${T("查看全部"+shortDisc(d)+"球员","Browse all "+Site.discName(d).toLowerCase()+" players")} →</a>` +
        `<a href="curves.html#${d.toLowerCase()}=&cycle=latest${basis==="w"&&!doubles()?"&base=result":""}">${T("奥运周期与区间实力榜","Olympic cycles & period rankings")} →</a>` +
        (bwf ? `<span>${T("BWF 排名仅列前 20，更新于 ","BWF top 20 as of ")}${doubles() && bwf.doublesAsOf || bwf.asOf}</span>` : "");
      $("status").textContent = "";
      if (id === 1 && location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
    } catch (err) {
      if (id !== revision) return;
      console.error(err);
      $("status").textContent = T("数据加载失败，请刷新重试。","Could not load results. Refresh to retry.");
    }
  }
  render();
})();
