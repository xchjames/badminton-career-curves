(async () => {
  const { T, esc, label, shortDisc } = Site;
  const $ = id => document.getElementById(id);
  Site.header("directory");
  Site.footer();
  const params = new URLSearchParams(location.search);
  const keys = ["all","MS","WS","MD","WD","XD"];
  let d = keys.includes(params.get("d")) ? params.get("d") : "all";
  let page = Math.max(1, parseInt(params.get("page"),10) || 1);
  const limit = 30, input = $("bq");
  input.placeholder = T("按中文或英文名筛选球员","Filter players by name");
  input.setAttribute("aria-label", input.placeholder);
  input.value = params.get("q") || "";
  $("title").textContent = T("球员名录","Player directory");
  $("count").textContent = T("正在加载…","Loading…");
  $("disciplines").setAttribute("aria-label",T("项目","Discipline"));
  $("disciplines").innerHTML = keys.map(k => `<button data-d="${k}" aria-label="${k==="all"?T("全部","All"):Site.discName(k)}">${k==="all"?T("全部","All"):shortDisc(k)}</button>`).join("");
  let rows;
  try {
    rows = (await Site.ready).concat(await Site.loadDoublesIndex());
  } catch {
    $("count").textContent = T("数据加载失败，请刷新重试。","Could not load players. Refresh to retry.");
    return;
  }
  const people = new Map();
  const identity = p => Site.profile(p.d,p.n) || p;
  for (const p of rows) {
    const key = identity(p);
    if (!people.has(key)) people.set(key, []);
    people.get(key).push(p);
  }
  const order = new Intl.Collator("en",{ignorePunctuation:true});
  const sorted = [...people.values()].sort((a,b)=>order.compare(Site.personName(a[0]),Site.personName(b[0])));
  function render() {
    for (const b of $("disciplines").children) b.setAttribute("aria-pressed", b.dataset.d === d);
    const q = input.value.trim();
    const matches = q ? Site.find(q,rows.length).map(p=>people.get(identity(p))) : sorted;
    const results = d === "all" ? matches : matches.filter(group=>group.some(p=>p.d===d));
    const n = results.length, max = Math.max(1, Math.ceil(n/limit));
    page = Math.min(page,max);
    const u = new URL(location.href);
    for (const [k,v] of [["d",d!=="all"&&d],["q",q],["page",page>1&&page]])
      if (v) u.searchParams.set(k,v); else u.searchParams.delete(k);
    history.replaceState(null,"",u);
    $("count").textContent = T(`共 ${n.toLocaleString()} 名球员`,`${n.toLocaleString()} players`);
    $("directory").innerHTML = results.slice((page-1)*limit,page*limit).map(group=>{
      const p = group.find(a=>a.d===d) || group[0];
      const first = Math.min(...group.map(a=>+a.first.slice(0,4)));
      const last = Math.max(...group.map(a=>+a.last.slice(0,4)));
      const alt = Site.personDetails(p);
      return `<a href="${Site.profileUrl(p)}"><span>${esc(label(Site.personName(p)))}<small>${esc(alt || "")}</small></span><span class="tags">${Site.eventList(p).map(([event])=>shortDisc(event)).join(" · ")}</span><small>${first}–${last}</small></a>`;
    }).join("") || `<p>${T("没有找到匹配的球员，请更换项目或试试其他拼写。","No matches. Try another discipline or spelling.")}</p>`;
    $("pages").innerHTML = max>1 ? `<button ${page===1?"disabled":""} data-step="-1">${T("上一页","Previous")}</button> ${page} / ${max} <button ${page===max?"disabled":""} data-step="1">${T("下一页","Next")}</button>` : "";
  }
  $("disciplines").onclick = e => {
    if (e.target.dataset.d) { d = e.target.dataset.d; page=1; render(); }
  };
  $("pages").onclick = e => {
    if (!e.target.dataset.step) return;
    page += +e.target.dataset.step;
    render();
    $("directory").firstElementChild.focus({preventScroll:true});
    window.scrollTo(0,0);
  };
  input.oninput = () => { page=1; render(); };
  input.onkeydown = e => {
    if (!e.isComposing && e.key==="Enter") $("directory").querySelector("a")?.click();
  };
  render();
})();
