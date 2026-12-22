// Shared code for the redesigned pages: language, names, top bar, search, copy link and
// save-as-image. Each page includes site-config.js, then this file.
(function () {
  // Everything is addressed from this script's folder, so pages in stories/ work too.
  const BASE = new URL(".", document.currentScript.src).href;
  const url = (path) => new URL(path, BASE).href;
  // Pages not rebuilt yet still live on the old page (classic.html).
  const LINKS = { home: "index.html", players: "players.html", compare: "curves.html", events: "events.html", simulate: "simulate.html", method: "method.html" };
  const EN = document.documentElement.lang === "en";
  const T = (zh, en) => (EN ? en : zh);
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

  // Results write family names in capitals ("Kento MOMOTA"); show them in normal case.
  const NAME_KEEP = new Set(["KY", "HS"]);
  const dn = (n) => String(n).replace(/[^\s/]+/g, (w) =>
    w.length < 2 || w !== w.toUpperCase() || /[.()\[\]\d]/.test(w) || NAME_KEEP.has(w) ? w
      : w.toLowerCase().replace(/(^|[-'’])(\p{L})/gu, (m, a, c) => a + c.toUpperCase()));

  const DISC = { MS: ["男子单打", "Men's singles"], WS: ["女子单打", "Women's singles"], MD: ["男子双打", "Men's doubles"], WD: ["女子双打", "Women's doubles"], XD: ["混合双打", "Mixed doubles"] };
  const discName = (d) => (DISC[d] ? T(DISC[d][0], DISC[d][1]) : d);

  const cache = {};
  const load = (name) => (cache[name] = cache[name] || fetch(url(name)).then((r) => {
    if (!r.ok) throw new Error(`${name}: ${r.status}`);
    return r.json();
  }).catch((e) => { delete cache[name]; throw e; }));

  // The sources mix ISO, Olympic and older codes, so one country could appear twice
  // (DEN and DNK). Every page shows, and the simulator's home setting compares, one code.
  const NATIONS = { DNK: "DEN", IDN: "INA", MYS: "MAS", DEU: "GER", NLD: "NED", CHE: "SUI", SWI: "SUI", BGR: "BUL", GRC: "GRE", HRV: "CRO", IRE: "IRL", IRN: "IRI",
    LIT: "LTU", LVA: "LAT", LKA: "SRI", MACAO: "MAC", MMR: "MYA", MUS: "MRI", NGA: "NGR", NPL: "NEP", PHL: "PHI", PRT: "POR", ROM: "ROU", SVN: "SLO", SLK: "SVK", SIN: "SGP",
    TTO: "TRI", VNM: "VIE", ZAF: "RSA", ZMB: "ZAM", ARE: "UAE", BGD: "BAN", GTM: "GUA", KHM: "CAM", MNG: "MGL", IMN: "IOM" };
  const nation = (c) => NATIONS[c] || c || "";

  let index = null, zhNames = {};
  const profiles = new Map();
  const profile = (d, n) => profiles.get(d + ":" + n);
  const ready = Promise.all([load("players-index.json"), load("names-zh.json").catch(() => ({})),
    load("profiles.json"), load("doubles-index.json")]).then(([rows, zh, people, doubles]) => {
    for (const p of rows) p.c = nation(p.c);
    for (const p of people) if (p.country) p.country = nation(p.country);
    index = rows;
    zhNames = zh;
    dindex = doubles;
    const available = new Set(rows.concat(doubles).map(p => p.d + ":" + p.n));
    for (const person of people) {
      const keys = person.events.concat(person.alternate || []).map(([d,n]) => d + ":" + n);
      for (const k of keys) {
        if (!available.has(k) || profiles.has(k)) throw new Error("Invalid player link: " + k);
        profiles.set(k, person);
      }
    }
    return rows;
  });
  const zhOf = (n) => zhNames[n] || "";
  // The name a visitor reads: Chinese where we have it, otherwise the English name.
  // A doubles pair is written "A / B" and each name is shown on its own.
  const label = (n) => (n.includes(" / ") ? n.split(" / ").map(label).join(" / ") : EN ? dn(n) : zhOf(n) || dn(n));
  const DOUBLES = new Set(["MD", "WD", "XD"]);

  // Search uses the small indexes. Doubles pairs and players get the same shape as a
  // singles entry (r and w are the same curve, as doubles have one rating).
  let dindex = null;
  const loadDoublesIndex = () => ready.then(() => dindex);
  const norm = (x, team) => {
    const v = { peak: x.peak, peakAt: x.peakAt, peakRel: x.peakRel, peakRelAt: x.peakRelAt, best2Rel: x.best2Rel, best2Span: x.best2Span, top10: x.top10 || "", c: x.c };
    return { d: x.d, n: x.n, b: x.b || "", gap: x.gap, m: x.m, first: x.first.slice(0, 7), last: x.last.slice(0, 7), sex: x.sex, team, members: x.p, partners: x.partners || [], r: v, w: v };
  };

  // Curves, split by build-shards.py so a page downloads only what it draws. list() is
  // everyone in one event with every summary number but only the curve's latest month;
  // full() is one entry with its whole curve; whole() is list() with whole curves.
  // team: true for pairs, false for doubles players; singles ignore it.
  const SHARDS = 16;
  const bucket = (n) => {
    let h = 0x811c9dc5;
    for (let i = 0; i < n.length; i++) h = Math.imul(h ^ n.charCodeAt(i), 0x01000193) >>> 0;
    return h % SHARDS;
  };
  const group = (d, team) => (DOUBLES.has(d) ? `${d}-${team ? "team" : "player"}` : d);
  const shaped = {};
  const part = (path, d, team) => (shaped[path] = shaped[path] || load(path).then((rows) => (DOUBLES.has(d) ? rows.map((x) => norm(x, team)) : rows))
    .catch((e) => { delete shaped[path]; throw e; }));
  const list = (d, team = false) => part(`data/${group(d, team)}.json`, d, team);
  const shard = (d, team, k) => part(`data/${group(d, team)}/${k}.json`, d, team);
  const full = (d, n) => shard(d, n.includes(" / "), bucket(n)).then((rows) => rows.find((x) => x.n === n));
  const whole = (d, team = false) => Promise.all(Array.from({ length: SHARDS }, (_, k) => shard(d, team, k))).then((all) => all.flat());
  // The middle half of the ranks a score had in the rally era: [better, worse], or null.
  const ranks = () => load("data/ranks.json");
  const rankOf = (table, score) => {
    if (!table) return null;
    const i = Math.min(Math.max(Math.floor(score) - table.low, 0), table.best.length - 1);
    return [table.best[i], table.worst[i]];
  };
  const playerUrl = (d, n) => url(`player.html?p=${encodeURIComponent(`${d}:${n}`)}`);

  // Month "2019-08" -> "2019 年 8 月" / "Aug 2019".
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const month = (s) => (EN ? `${MON[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}` : `${s.slice(0, 4)} 年 ${+s.slice(5, 7)} 月`);
  const signed = (v) => `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(Math.round(v))}`;

  // One rule for gaps in a curve: more than 12 months without a match breaks the line. A
  // month alone between two breaks has no line, so charts mark it with a dot.
  // at(row) gives the month as a running number.
  const runs = (rows, at) => {
    const out = [];
    rows.forEach((r, k) => { if (!k || at(r) - at(rows[k - 1]) > 12) out.push([]); out.at(-1).push(r); });
    return out;
  };

  // Where this copy of the site lives, for the mark on charts and saved images.
  const home = () => {
    const b = new URL(BASE);
    if (b.protocol === "file:") return T("羽毛球生涯曲线", "Badminton Career Curves");
    return `${b.host}${b.pathname.replace(/\/$/, "")}`;
  };

  function header(page) {
    const section = page === "directory" ? "players" : page;
    const items = [["home", "首页", "Home"], ["players", "球员", "Players"], ["compare", "曲线对比", "Compare"], ["events", "大赛", "Majors"], ["simulate", "比赛模拟", "Simulator"], ["method", "方法", "Method"]].map(([id, zh, en]) => [id, url(LINKS[id]), zh, en]);
    const nav = items.map(([id, href, zh, en]) => `<a href="${href}"${id === section ? ' aria-current="page"' : ""}>${T(zh, en)}</a>`).join("");
    const top = document.getElementById("top");
    top.className = "bar";
    top.innerHTML = `<div class="wrap"><a class="logo" href="${url("index.html")}"><svg viewBox="0 0 32 32" class="bird" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"><g transform="rotate(34 16 16)"><path d="M11 21 5 4l5 2 3-4 3 4 3-4 3 4 5-2-6 17zM10 6l4 15M22 6l-4 15M9 14h14"/><path d="M11 24h10a5 5 0 0 1-10 0" stroke="none" fill="var(--cork)"/></g></svg>${T("羽毛球生涯曲线", "Badminton Career Curves")}</a>
      <nav class="nav" aria-label="${T("栏目", "Sections")}">${nav}</nav>
      <div class="search" role="search"><input id="q" type="search" autocomplete="off" placeholder="${matchMedia("(max-width: 760px)").matches ? T("搜球员", "Search") : T("搜索球员", "Find a player")}" aria-label="${T("搜球员", "Find a player")}"><ul class="hits" id="hits" hidden></ul></div>
      <button class="langbtn" id="lang" type="button" aria-label="${T("切换到英文", "Switch to Chinese")}">${T("EN", "中文")}</button></div>`;
    if (page === "home" || page === "directory") top.querySelector(".search").remove();
    document.getElementById("lang").onclick = () => {
      try { localStorage.setItem("lang", EN ? "zh" : "en"); } catch (e) {}
      const u = new URL(location.href);
      u.searchParams.delete("lang");
      // Same address apart from the #part: replace() would only jump within the page, so reload.
      if (u.href === location.href) location.reload(); else location.replace(u);
    };
    if (document.getElementById("q")) wireSearch(document.getElementById("q"), document.getElementById("hits"));
    // On a phone the sections leave the top bar (only search fits there) and sit in a bar
    // fixed to the bottom of the screen, so any page is one tap from any other.
    const icons = {
      home: '<path d="M3 10l9-7 9 7v11h-7v-7h-4v7H3z"/>',
      players: '<circle cx="12" cy="7" r="4"/><path d="M4 21v-2a8 6 0 0 1 16 0v2"/>',
      compare: '<path d="M3 20h18M5 16l4-5 4 3 6-8"/>',
      events: '<path d="M8 4h8v5a4 4 0 0 1-8 0zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 20h8"/>',
      simulate: '<path d="M9 13 7 4l3 2 2-3 2 3 3-2-2 9zM9 13h6v2a3 3 0 0 1-6 0z"/>',
      method: '<path d="M4 5a2 2 0 0 1 2-2h5v17H6a2 2 0 0 0-2 2zM20 5a2 2 0 0 0-2-2h-5v17h5a2 2 0 0 1 2 2z"/>',
    };
    let tabs = document.getElementById("tabbar");
    if (!tabs) {
      tabs = document.createElement("nav");
      tabs.id = "tabbar";
      tabs.className = "tabbar";
      document.body.appendChild(tabs);
    }
    tabs.setAttribute("aria-label", T("栏目", "Sections"));
    const compact = { compare: T("对比","Compare"), simulate: T("模拟","Sim") };
    tabs.innerHTML = items.map(([id, href, zh, en]) => `<a href="${href}"${id === section ? ' aria-current="page"' : ""}><svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[id]}</svg><span>${compact[id] || T(zh, en)}</span></a>`).join("");
  }

  const key = (s) => String(s).toLowerCase().normalize("NFD").replace(/\p{M}/gu, "").replace(/[\s\-.'’]/g, "");
  // Non-display spellings stay searchable without becoming player identities.
  const searchAliases = new Map([
    ["XU Wen Jing", ["徐文静","徐文靜"]],
    ["SUN Chao", ["孫超"]],
    ["YOO Chae Ran", ["Yoo Hae Won","柳海媛","유채란","유해원"]],
    ["Yong JIN", ["陈勇","真龍","진용"]],
    ["Kim Ji-hyun", ["金志贤","金智贤"]],
    ["ZHANG Wei", ["张伟"]],
    ["Huang Nanyan", ["黄南燕"]]
  ]);
  const matchesAlias = (n,q) => Boolean(q) && searchAliases.get(n)?.some(a=>key(a).includes(q));
  // Slips of the keyboard between two spellings: letters added, dropped, changed or swapped
  // with a neighbour. Stops counting past `max`.
  function slips(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    let two = null, one = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const now = [i];
      for (let j = 1; j <= b.length; j++) {
        now[j] = Math.min(one[j] + 1, now[j - 1] + 1, one[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) now[j] = Math.min(now[j], two[j - 2] + 1);
      }
      if (Math.min(...now) > max) return max + 1;
      two = one; one = now;
    }
    return one[b.length];
  }
  // How far a name is from a misspelt query, or Infinity. Chinese: one wrong character in
  // three or more. Letters: every word of the query within one slip of a word of the name,
  // two for words of eight letters or more; or the whole name written as one word.
  function nearness(q, words, p) {
    if (/\p{Script=Han}/u.test(q)) {
      const zh = p.zh || zhOf(p.n);
      return zh && q.length >= 3 && slips(q, zh, 1) === 1 ? 1 : Infinity;
    }
    const parts = p.n.split(/[\s-]+/).map(key).filter(Boolean), room = (w) => (w.length >= 8 ? 2 : w.length >= 3 ? 1 : 0);
    let sum = 0;
    for (const w of words) {
      const best = Math.min(...parts.map((x) => (x[0] === w[0] || w.length > 3 ? slips(w, x, room(w)) : Infinity)));
      if (best > room(w)) { sum = Infinity; break; }
      sum += best;
    }
    const joined = words.join("");
    return Math.min(sum, joined.length >= 5 && slips(joined, key(p.n), room(joined)) <= room(joined) ? room(joined) : Infinity);
  }
  function find(q, limit = 8, group = true) {
    const k = key(q);
    if (!k || !index) return [];
    const hits = [];
    const words = q.trim().split(/\s+/).map(key).filter(Boolean);
    for (const p of dindex ? index.concat(dindex) : index) {
      const en = key(p.n), zh = p.zh || zhOf(p.n);
      const score = en === k || zh === q.trim() || matchesAlias(p.n,k) ? 0 : en.startsWith(k) || zh.startsWith(q.trim()) ? 1 : en.includes(k) || (zh && zh.includes(q.trim())) ? 2 : words.length > 1 && words.every(w=>p.n.split(/[\s-]+/).some(part=>key(part)===w)) ? 3 : -1;
      if (score >= 0) hits.push([score, -p.peak, p]);
    }
    if (!hits.length) for (const p of dindex ? index.concat(dindex) : index) {
      const far = nearness(q.trim(), words, p);
      if (far < Infinity) hits.push([far, -p.peak, p]);
    }
    hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const seen = new Set(), out = [];
    for (const [, , p] of hits) {
      const person = group && profile(p.d,p.n);
      if (person && seen.has(person)) continue;
      if (person) seen.add(person);
      out.push(p);
      if (out.length >= limit) break;
    }
    return out;
  }

  const shortDisc = d => EN ? d : ({MS:"男单",WS:"女单",MD:"男双",WD:"女双",XD:"混双"})[d];
  // Index rows stay project-specific. Display and navigation both use the
  // primary record, even when a different spelling matched the query.
  const personName = p => profile(p.d,p.n)?.events[0][1] || p.n;
  const eventList = p => profile(p.d,p.n)?.events || [[p.d,p.n]];
  const personDetails = p => {
    const n = personName(p);
    const alt = EN ? zhOf(n) : zhOf(n) && dn(n).replace(/^\.\s*/,"");
    const other = profile(p.d,p.n)?.alternate?.[0]?.[1];
    return [alt, other && dn(other), association.get(n)].filter(Boolean).join(" · ");
  };
  // Identical Chinese labels with distinct people (or conflicting source data).
  // Codes describe the team recorded in the results, not citizenship.
  const association = new Map([
    ["Rasmus Wengberg","SWE"], ["Emma WENGBERG","SWE"],
    ["Kai Wun TEE","MAS"], ["CHENG Kai Wen","TPE"],
    ["Hsuan-Yu Wendy CHEN","AUS"], ["Yu Hsuan CHEN","TPE"]
  ]);
  function profileUrl(p) {
    const person = profile(p.d,p.n);
    return playerUrl(...eventList(p)[0]) + (person?.events.length > 1 ? "&view=all" : "");
  }

  // Global searches always open the player profile.
  const site = { matchesAlias, profile, profileUrl, personName, personDetails, eventList, shortDisc, onPick: (p) => { location.href = profileUrl(p); } };

  function wireSearch(input, list) {
    let hits = [], at = 0;
    const show = () => {
      list.hidden = !input.value.trim();
      if (!hits.length) {
        list.innerHTML = `<li class="nohit" role="status">${T("未找到球员，请试试姓氏或英文名", "No matches. Try a family name or a different spelling.")}</li>`;
        return;
      }
      list.innerHTML = hits.map((p, i) => {
        const person = profile(p.d,p.n);
        const detail = personDetails(p);
        const meta = person ? person.events.map(([d]) => `<b class="event-tag" title="${esc(discName(d))}">${shortDisc(d)}</b>`).join("")
          : `${esc(discName(p.d))} · ${p.first.slice(0, 4)}–${p.last.slice(0, 4)}`;
        return `<li><a href="${profileUrl(p)}" data-i="${i}"${i === at ? ' class="on"' : ""}><span>${esc(label(personName(p)))}${detail ? ` <small>${esc(detail)}</small>` : ""}</span><small class="event-tags">${meta}</small></a></li>`;
      }).join("");
    };
    const refresh = () => ready.then(() => {
      if (document.activeElement === input) { hits = find(input.value); at = 0; show(); }
    }).catch(() => {
      hits = [];
      list.hidden = !input.value.trim();
      list.innerHTML = '<li class="nohit" role="status">' + T("球员名录加载失败，请刷新重试。","Player directory unavailable. Please reload.") + '</li>';
    });
    input.addEventListener("input", refresh);
    input.addEventListener("focus", refresh);
    input.addEventListener("keydown", (e) => {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") { at = (at + (e.key === "ArrowDown" ? 1 : hits.length - 1)) % Math.max(hits.length, 1); show(); list.querySelector(".on")?.scrollIntoView({block:"nearest"}); e.preventDefault(); }
      else if (e.key === "Enter" && hits[at]) { e.preventDefault(); list.hidden = true; input.value = ""; site.onPick(hits[at]); }
      else if (e.key === "Escape") { list.hidden = true; }
    });
    list.addEventListener("click", (e) => {
      const a = e.target.closest("a[data-i]");
      if (!a) return;
      e.preventDefault();
      list.hidden = true; input.value = "";
      site.onPick(hits[+a.dataset.i]);
    });
    input.parentElement.addEventListener("focusout", e => {
      if (!input.parentElement.contains(e.relatedTarget)) list.hidden = true;
    });
    list.addEventListener("mousedown", e => e.preventDefault());
  }

  function footer() {
    const f = document.getElementById("foot");
    if (!f) return;
    const c = window.SITE_CONFIG || {};
    const credit = T(c.creditZh, c.creditEn);
    f.className = "foot";
    f.innerHTML = `<div class="wrap">${credit ? `${esc(credit)} · ` : ""}${T("赛果主要来自 BWF 赛事记录和维基百科。", "Results come mainly from BWF event records and Wikipedia.")} <a href="${url(LINKS.method)}">${T("怎么算的", "How it works")}</a></div>`;
  }

  async function copyLink(btn) {
    const done = () => { const old = btn.textContent; btn.textContent = T("已复制", "Copied"); setTimeout(() => { btn.textContent = old; }, 2000); };
    try { await navigator.clipboard.writeText(location.href); done(); }
    catch (e) { window.prompt(T("复制这个链接：", "Copy this link:"), location.href); }
  }

  // Save a chart as a PNG: title on top, the chart, then the caption and the site address.
  function saveChart(svg, { title, caption, file }) {
    const css = getComputedStyle(document.documentElement);
    const bg = css.getPropertyValue("--bg").trim() || "#fff";
    const ink = css.getPropertyValue("--ink").trim();
    const muted = css.getPropertyValue("--muted").trim();
    const clone = svg.cloneNode(true);
    const src = svg.querySelectorAll("text"), dst = clone.querySelectorAll("text");
    src.forEach((t, i) => { const s = getComputedStyle(t); dst[i].setAttribute("style", `font:${s.fontWeight} ${s.fontSize} ${s.fontFamily};fill:${s.fill}`); });
    const w = svg.viewBox.baseVal.width || svg.clientWidth, h = svg.viewBox.baseVal.height || svg.clientHeight;
    clone.setAttribute("width", w); clone.setAttribute("height", h);
    const img = new Image();
    const scale = 2, top = 64, bottom = 56, W = w + 64, H = h + top + bottom;
    img.onload = () => {
      const cv = document.createElement("canvas");
      cv.width = W * scale; cv.height = H * scale;
      const g = cv.getContext("2d");
      g.scale(scale, scale);
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = ink; g.font = `800 22px ${css.getPropertyValue("--sans")}`;
      g.fillText(title, 32, 40);
      g.drawImage(img, 32, top, w, h);
      g.fillStyle = muted; g.font = `13px ${css.getPropertyValue("--sans")}`;
      g.fillText(caption, 32, top + h + 24);
      g.fillText(home(), 32, top + h + 44);
      const a = document.createElement("a");
      a.download = `${file}.png`;
      a.href = cv.toDataURL("image/png");
      a.click();
    };
    img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(new XMLSerializer().serializeToString(clone))}`;
  }

  // A small (?) after a label, for a sentence that explains it. Hover or keyboard focus
  // shows the sentence, a tap or click pins it, a tap elsewhere or Escape closes it. One
  // floating box for the page, placed under the label's block (the nearest element marked
  // data-help-box, else the button), so the number under the label stays readable.
  // Scrolling carries the box with its button; a phone's address bar also fires scroll.
  const helpSvg = '<svg viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="7" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M6.1 6.2a1.95 1.95 0 1 1 2.7 1.8c-.55.24-.8.6-.8 1.15v.45" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/><circle cx="8" cy="11.6" r=".85" fill="currentColor"/></svg>';
  const help = (text) => `<button type="button" class="qi" aria-expanded="false" aria-label="${T("说明", "What this means")}" data-tip="${esc(text)}">${helpSvg}</button>`;
  let qbox = null, qOn = null, qPinned = false;
  function helpShow(b) {
    if (!qbox) {
      qbox = document.createElement("div");
      qbox.className = "qtip"; qbox.id = "qtip"; qbox.setAttribute("role", "tooltip"); qbox.hidden = true;
      document.body.appendChild(qbox);
    }
    if (qOn && qOn !== b) { qOn.setAttribute("aria-expanded", "false"); qOn.removeAttribute("aria-describedby"); }
    qOn = b;
    b.setAttribute("aria-expanded", "true");
    b.setAttribute("aria-describedby", "qtip");
    qbox.textContent = b.dataset.tip;
    qbox.hidden = false;
    const r = b.getBoundingClientRect(), box = (b.closest("[data-help-box]") || b).getBoundingClientRect();
    const w = qbox.offsetWidth, h = qbox.offsetHeight;
    const left = Math.min(Math.max(12, r.left + r.width / 2 - w / 2), innerWidth - w - 12);
    const top = box.bottom + 6 + h > innerHeight - 8 ? r.top - h - 8 : box.bottom + 6;
    qbox.style.left = `${left}px`;
    qbox.style.top = `${Math.max(8, top)}px`;
  }
  function helpHide() {
    if (qOn) { qOn.setAttribute("aria-expanded", "false"); qOn.removeAttribute("aria-describedby"); }
    qOn = null; qPinned = false;
    if (qbox) qbox.hidden = true;
  }
  const qOf = (e) => e.target instanceof Element ? e.target.closest(".qi") : null;
  document.addEventListener("pointerover", (e) => { const b = qOf(e); if (b && e.pointerType === "mouse" && !qPinned) helpShow(b); });
  document.addEventListener("pointerout", (e) => { const b = qOf(e); if (b && e.pointerType === "mouse" && !qPinned && !b.contains(e.relatedTarget)) helpHide(); });
  document.addEventListener("focusin", (e) => { const b = qOf(e); if (b && b.matches(":focus-visible")) helpShow(b); });
  document.addEventListener("focusout", (e) => { if (qOf(e) && !qPinned) helpHide(); });
  // Capture: a (?) inside a clickable row or header must not also trigger the row.
  document.addEventListener("click", (e) => {
    const b = qOf(e);
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    if (qPinned && qOn === b) { helpHide(); return; }
    helpShow(b); qPinned = true;
  }, true);
  document.addEventListener("pointerdown", (e) => { if (qOn && !qOf(e)) helpHide(); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && qOn) { const b = qOn; helpHide(); b.focus(); } });
  addEventListener("scroll", () => {
    if (!qOn) return;
    if (!qOn.isConnected) { helpHide(); return; }
    const r = qOn.getBoundingClientRect();
    if (r.bottom < 0 || r.top > innerHeight) helpHide(); else helpShow(qOn);
  }, { passive: true, capture: true });

  Object.assign(site, { url, LINKS, wireSearch, EN, T, esc, dn, label, zhOf, discName, load, ready, find, nation, DOUBLES, list, full, whole, ranks, rankOf, loadDoublesIndex, playerUrl, month, signed, runs, home, header, footer, copyLink, saveChart, help, helpHide });
  Object.defineProperty(site, "index", { get: () => index });
  window.Site = site;
})();
