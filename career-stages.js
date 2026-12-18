// Retrospective singles only. The page's usual rating and forecast stay independent.
window.CareerStages = (() => {
  const {T, signed, month, load} = Site;
  const fmt = v => (Math.abs(v) < .005 ? "" : v < 0 ? "−" : v > 0 ? "+" : "") + Math.abs(v).toFixed(2);
  const time = iso => Date.parse(iso + "T00:00:00Z") / 86400000;
  const ym = iso => iso.slice(0,7).replace("-", ".");
  const dir = (right) => `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20"><path stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" fill="none" d="${right?"M7 4l6 6-6 6":"M13 4l-6 6 6 6"}"/></svg>`;

  async function mount(d, n, signal) {
    if (d !== "MS" && d !== "WS") return;
    const root = document.getElementById("stages"), link = document.getElementById("stage-jump");
    let data;
    try {
      data = await load("career-stages-" + d + ".json?v=20261213");
    } catch {
      if (!signal.aborted && location.hash === "#stages") {
        root.hidden = false;
        root.textContent = T("分段数据未加载，请刷新重试。","Could not load career stages. Please reload.");
      }
      return;
    }
    if (signal.aborted || !root.isConnected || !Object.hasOwn(data.players,n)) return;
    const {curve, periods, count} = data.players[n];
    const peak = k => curve.reduce((a,b) => b[k] > a[k] ? b : a);
    const rallies = T("按得分","By rallies"), results = T("按胜负","By results");
    const selectable = periods.length > 1;
    const requested = new URL(location.href).searchParams.get("stage");
    let selected = periods.findIndex(b => b[0] === requested);
    if (selected < 0) selected = periods.length - 1;
    root.innerHTML = `
      <h2 id="stages-title" class="cs-title">${T("生涯分段","CAREER STAGES")}<span>${T("WHR 双轨回溯","WHR · Two perspectives")}</span></h2>
      <div class="cs-layout">
        <div class="cs-plotcol">
          <div class="cs-keys">${[rallies, results].map((label,j) => `<span>${label}<small>${T("峰值","Peak")} ${ym(peak(j+1)[0])}</small></span>`).join("")}</div>
          <div class="cs-plot">
            <svg role="img" aria-label="${T("按得分与胜负回溯的相对评分，底色为所选阶段","Relative WHR from points and wins. Shading shows the selected period.")}"></svg>
            <div class="cs-tip" hidden></div>
          </div>
          <p class="fig">${T("0 分为同期活跃前 20 名的平均水平。","Zero is the average of the era’s active top 20. ")}${selectable ? T("点选图中时段，查看对应的 60 场表现。","Select a time on the chart to see its 60 matches.") : ""}</p>
        </div>
        <div class="cs-stage">
          ${periods.length ? `<div class="cs-nav">
            <button type="button" aria-label="${T("上一段","Previous stage")}">${dir(false)}</button>
            <select aria-label="${T("选择生涯阶段","Select a career stage")}">${periods.map(([a,b],j)=>`<option value="${j}">${ym(a)} — ${ym(b)}</option>`).join("")}</select>
            <button type="button" aria-label="${T("下一段","Next stage")}">${dir(true)}</button>
          </div><div class="cs-report" aria-live="polite" aria-atomic="true"></div>` :
          `<p class="fig">${T("可校正对手实力的比赛不足 54 场，暂不显示分段表现。","Fewer than 54 matches in this block have opponent estimates. No distribution is shown.")}</p>`}
        </div>
      </div>
      <details class="cs-help"><summary>${T("怎样读这两条线和阶段表现？","How to read the curves and stages")}</summary>
        <p>${T("这里用全历史评分（WHR）回看当时的水平。两条线分别依据得失分和整场胜负，结合球员与对手后来的比赛重新估计，不给大赛额外加权。虚线表示按胜负回溯。上方原有生涯曲线、排名和比赛模拟保持原算法。","Whole-History Rating (WHR) revisits both players’ form using later results too. The solid line uses rally points, the dashed line uses match outcomes. Majors carry no extra weight. The original chart, rankings and simulator use their existing models.")}</p>
        <p>${T("各条线的 0 分都取该模型下同期活跃前 20 名的均值，近一年至少有 5 个比赛日才计入参照。每月取最后一个有记录的比赛日，超过半年没比赛就断开。最高点仅限图中时段，会随样本和参照变化。","Each model has its own top-20 reference, requiring five playing days in the past year. The chart uses the last recorded match day each month and breaks across gaps longer than six months. Peaks depend on the displayed period and reference.")}</p>
        <p>${T(`从 2008 年起至 ${data.through}，共收录 ${count} 场 21 分制完赛。从最后一场往前每 60 场分一段，开头不足一段的比赛仅参与曲线。每段至少 54 场有对手估计才列出分布。选段不改变上方图表。`,`The sample includes ${count} completed 21-point matches from 2008 through ${data.through}. Blocks of 60 are counted back from the last match. Earlier incomplete blocks only contribute to the curves. At least 54 opponent estimates are required per block.`)}</p>
        <p>${T("阶段表现以百分点计。假如面对同一对手，前 20 平均水平的球员预计拿到 52% 的分，而你拿到 55%，这一场就记 +3。对手水平用留出该站赛事的回溯模型估计。分布取第 20、50、80 百分位，代表发挥较差、一般和较好时的表现，不能当作个人极限。","If a top-20 average player would take 52% of rallies against this opponent and you take 55%, that match scores +3 percentage points. Opponents are estimated with the tournament held out. The 20th, 50th and 80th percentiles describe lower, typical and better performances, not absolute limits.")}</p>
      </details>`;
    root.hidden = link.hidden = false;
    const $ = q => root.querySelector(q);
    const svg = $(".cs-plot svg"), wrap = $(".cs-plot"), tip = $(".cs-tip");
    const select = $(".cs-nav select"), buttons = root.querySelectorAll(".cs-nav button");
    const times = curve.map(v => time(v[0]));
    const windows = periods.map(v => [time(v[0]),time(v[1])+1]);
    const year0 = +curve[0][0].slice(0,4), year1 = +curve.at(-1)[0].slice(0,4);
    const begin = time(year0+"-01-01"), end = time((year1+1)+"-01-01");
    const levels = curve.flatMap(r => [r[1],r[2]]);
    const step = Math.max(0,...levels)-Math.min(0,...levels)>750?200:100;
    const low = Math.floor(Math.min(0,...levels)/step)*step, high = Math.ceil(Math.max(0,...levels)/step)*step;
    let width, pixels;
    function plot() {
      tip.hidden = true;
      width = wrap.clientWidth;
      if (!width) return;
      const H = width<550 ? 225 : 300, l = 42, r = width-12, t = 16, b = H-30;
      const x = stamp => l+(r-l)*(stamp-begin)/(end-begin);
      const y = val => b-(b-t)*(val-low)/(high-low || 1);
      pixels = times.map(x);
      const markup = [];
      if (selected>=0) {
        const [a,z] = windows[selected].map(x);
        markup.push(`<rect x="${a}" y="${t}" width="${z-a}" height="${b-t}" fill="var(--s1)" opacity=".11"/>`);
        for(const xx of [a,z]) markup.push(`<path d="M${xx} ${t}V${b}" stroke="var(--s1)" opacity=".5"/>`);
      }
      for(let k=low;k<=high;k+=step) {
        markup.push(`<path d="M${l} ${y(k)}H${r}" stroke="var(--${k?'line':'zero'})"/><text x="${l-7}" y="${y(k)+4}" text-anchor="end">${signed(k)}</text>`);
      }
      const tick = Math.max(1,Math.ceil((year1+1-year0)*48/(r-l)));
      for(let j=year0;j<=year1;j+=tick){
        if (x(time(j+"-01-01"))>r-8) continue;
        markup.push(`<text x="${x(time(j+"-01-01"))}" y="${b+21}" text-anchor="middle">${j}</text>`);
      }
      for(const k of [2,1]){
        const stroke="var(--s"+k+")";
        let path="";
        curve.forEach((v,i)=>{
          const start=!i||times[i]-times[i-1]>183;
          path+=(start?"M":"L")+pixels[i]+" "+y(v[k]);
          if(start&&(i===times.length-1||times[i+1]-times[i]>183))markup.push(`<circle cx="${pixels[i]}" cy="${y(v[k])}" r="2" fill="${stroke}"/>`);
        });
        markup.push(`<path d="${path}" stroke="${stroke}" stroke-width="2.5" ${k===2?'stroke-dasharray="6 4"':""} fill="none" stroke-linejoin="round"/>`);
        const v=peak(k);
        markup.push(`<circle cx="${x(time(v[0]))}" cy="${y(v[k])}" r="4.5" fill="${stroke}" stroke="var(--bg)" stroke-width="1.5"/>`);
      }
      if (selectable) windows.forEach(([a,z],i)=>{
        markup.push(`<rect data-region="${i}" x="${x(a)}" y="${t}" width="${x(z)-x(a)}" height="${b-t}"/>`);
      });
      svg.setAttribute("viewBox",`0 0 ${width} ${H}`);
      svg.innerHTML=markup.join("");
    }
    function show(i,remember=false) {
      selected=i;
      plot();
      if (i<0) return;
      const [start,,w,nValid,...z]=periods[i], prev=periods[i-1];
      select.value=i;
      select.disabled=!selectable;
      buttons[0].disabled=!i;
      buttons[1].disabled=i===periods.length-1;
      const labels=[T("发挥较差","Lower"),T("一般水平","Typical"),T("发挥较好","Upper")];
      const delta=k=>prev ? +(z[k]-prev[k+4]).toFixed(2) : 0;
      const note=prev ? T(`上一段 ${prev[2]} 胜 ${60-prev[2]} 负。本段胜场${w===prev[2]?"持平":(w>prev[2]?"增加":"减少")+Math.abs(w-prev[2])+" 场"}。`,`Previous stage: ${prev[2]} wins, ${60-prev[2]} losses.`) :
        T("这是首个完整阶段。","First complete stage.");
      $(".cs-report").innerHTML=`
        <div class="cs-record"><strong>${T(w+" 胜 "+(60-w)+" 负",w+" W · "+(60-w)+" L")}</strong><span>${T(`第 ${i+1} 段，共 ${periods.length} 段`,`Stage ${i+1} of ${periods.length}`)}</span></div>
        <div class="cs-results">
          <div class="cs-metric cs-label"><span>${T("得分表现","Rally share")}</span><span>${T("本段","This stage")}</span><span>${T("较上一段","Change")}</span></div>
          ${labels.map((s,k)=>`<div class="cs-metric"><span>${s}</span><b>${fmt(z[k])}</b><span>${prev?fmt(delta(k)):"—"}</span></div>`).join("")}
          <p class="cs-compare">${note}</p>
        </div>
        <p class="fig">${T(`以同期前 20 平均水平对阵相同对手的得分占比为基准，正值表示多得。单位为百分点，共 ${nValid} 场可比。`,`Rally share versus an average top-20 player facing the same opponent, in percentage points. Based on ${nValid} adjusted matches.`)}</p>`;
      if (remember) {
        const u=new URL(location.href);
        u.searchParams.set("stage",start);
        u.hash="stages";
        history.replaceState(history.state,"",u);
      }
    }
    if(select) {
      buttons[0].onclick=()=>show(selected-1,true);
      buttons[1].onclick=()=>show(selected+1,true);
      select.onchange=()=>show(+select.value,true);
    }
    function inspect(e) {
      const pos=e.clientX-svg.getBoundingClientRect().left;
      const i=pixels.reduce((j,v,k)=>Math.abs(v-pos)<Math.abs(pixels[j]-pos)?k:j,0);
      if(Math.abs(pixels[i]-pos)>32){tip.hidden=true;return;}
      const [date,a,b]=curve[i];
      tip.innerHTML=`<b>${month(date)}</b>${rallies} ${signed(a)}<br>${results} ${signed(b)}`;
      tip.hidden=false;
      tip.style.top="12px";
      tip.style.left=Math.max(0,Math.min(width-tip.offsetWidth,pos>width/2 ? pos-tip.offsetWidth-12 : pos+12))+"px";
    }
    svg.onpointermove=e=>{if(e.pointerType!=="touch")inspect(e)};
    svg.onpointerleave=()=>{tip.hidden=true};
    svg.onclick=e=>{
      if(e.target.hasAttribute("data-region"))show(+e.target.dataset.region,true);
      inspect(e);
    };
    show(selected);
    const observer=new ResizeObserver(()=>{if(!signal.aborted && wrap.clientWidth!==width)plot()});
    observer.observe(wrap);
    signal.addEventListener("abort",()=>observer.disconnect(),{once:true});
    if(location.hash==="#stages")requestAnimationFrame(()=>{if(!signal.aborted)root.scrollIntoView()});
  }
  return {mount};
})();
