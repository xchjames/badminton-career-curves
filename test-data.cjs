// Run with node test-data.cjs. data/ must hold exactly what the two source files hold.
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm");
const crypto = require("node:crypto");
const read = (p) => JSON.parse(fs.readFileSync(`${__dirname}/${p}`, "utf8"));
const singles = read("career-data.json"), doubles = read("doubles-data.json"), meta = read("data/meta.json");
const print = (p) => crypto.createHash("sha256").update(fs.readFileSync(`${__dirname}/${p}`, "latin1").replace(/\r\n/g, "\n"), "latin1").digest("hex");
for (const [k, file] of [["career", "career-data.json"], ["doubles", "doubles-data.json"]])
  assert.equal(meta[k], print(file), `${file} changed: run python build-shards.py`);

for (const [file, seen] of Object.entries(meta.sim)) assert.equal(seen, print(file), `${file} changed: run python build-shards.py`);

// The simulator's small files give the same forecasts as the full ones.
{
  const Sim = require("./sim-engine.js"), Research = require("./sim-research.js"), Doubles = require("./sim-doubles.js");
  let n = 0;
  const same = (a, b) => { assert.deepEqual(b, a); n++; };
  for (const d of ["MS", "WS"]) {
    const full = new Research(read(`sim-research-${d}.json`), d), small = new Research(read(`data/sim-recent-${d}.json`), d);
    const busy = [...full.ids.keys()].filter((x) => full.history[full.ids.get(x)].length > 60).slice(-60);
    for (const day of [small.data.from + 2, small.data.from + 150, full.last, full.last + 2, full.last + 30])
      for (let i = 0; i + 1 < busy.length; i += 2) same(full.at(day).forecast(busy[i], busy[i + 1]).p, small.at(day).forecast(busy[i], busy[i + 1]).p);
  }
  for (const d of ["MD", "WD", "XD"]) {
    const full = new Doubles(read(`sim-pairs-${d}.json`), d), small = new Doubles(read(`data/sim-recent-${d}.json`), d);
    const last = full.data.matches.at(-1)[0], teams = [...full.pairHistory].filter(([, h]) => h.length > 40).map(([t]) => t).slice(-40);
    for (const day of [small.data.from + 2, small.data.from + 150, last + 2, last + 30])
      for (let i = 0; i + 1 < teams.length; i++) if (!teams[i].split(" / ").some((x) => teams[i + 1].split(" / ").includes(x)))
        same(full.at(day).forecast(teams[i], teams[i + 1]).p, small.at(day).forecast(teams[i], teams[i + 1]).p);
  }
  const whole = new Sim(read("sim-data.json")), core = read("data/sim-core.json");
  core.h2h = {};
  for (const d of ["MS", "WS"]) { const o = read(`data/sim-old-${d}.json`); core.players.forEach((p, i) => { if (p.d === d) p.s = o.s[i]; }); Object.assign(core.h2h, o.h2h); }
  const rebuilt = new Sim(core);
  assert.deepEqual(core.h2h, whole.data.h2h);
  whole.data.players.forEach((p, i) => { assert.deepEqual(core.players[i].s, p.s); });
  const day = whole.dayOf("2012-08");
  same(whole.forecast(whole.player("MS", "LIN Dan"), whole.player("MS", "LEE Chong Wei"), day, 0), rebuilt.forecast(rebuilt.player("MS", "LIN Dan"), rebuilt.player("MS", "LEE Chong Wei"), day, 0));
  console.log(`simulator: ${n} forecasts identical`);
}

// site.js itself, on a stub page.
const el = () => new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === "lang" ? "zh-CN" : el()), apply: () => el(), set: () => true });
const document = { currentScript: { src: "http://x/site.js" }, documentElement: { lang: "zh-CN" }, addEventListener() {}, getElementById: () => null, querySelectorAll: () => [] };
const window = { SITE_CONFIG: {} };
const context = vm.createContext({ document, window, URL, console, location: { href: "http://x/" }, addEventListener() {}, matchMedia: () => el(), localStorage: el(),
  Element: class {}, fetch: async (u) => { const p = new URL(u).pathname.slice(1); return { ok: fs.existsSync(`${__dirname}/${p}`), status: 404, json: async () => read(p) }; } });
vm.runInContext(fs.readFileSync(`${__dirname}/site.js`, "utf8"), context);
const Site = window.Site;

// The rank of a score as the pages worked it out from everybody's curve before the split.
const mi = (m) => (+m.slice(0, 4) - 1980) * 12 + (+m.slice(5, 7) - 1);
function months(curves, LAST) {
  const out = [], ps = curves.map((c) => c.map((r) => [mi(r[0]), r[5]]));
  for (let m = mi("2008-09"); m <= LAST; m++) {
    const vals = [];
    for (const rows of ps) {
      let v = null, near = false;
      for (const [i, x] of rows) {
        if (i > m + 12) break;
        if (i >= m - 12) near = true;
        if (i <= m && m - i <= 12) v = x;
      }
      if (near && v !== null) vals.push(v);
    }
    if (vals.length >= 30) out.push(vals.sort((a, b) => a - b));
  }
  return out;
}
const span = (ms, score) => {
  const pct = (a, q) => a[Math.round(q * (a.length - 1))];
  const h = ms.map((v) => 1 + v.filter((x) => x > score).length).sort((a, b) => a - b);
  return h.length ? [pct(h, 0.25), pct(h, 0.75)] : null;
};
const plain = (x) => JSON.parse(JSON.stringify(x));

(async () => {
  await Site.ready;
  let n = 0;
  for (const d of ["MS", "WS", "MD", "WD", "XD"]) for (const team of Site.DOUBLES.has(d) ? [false, true] : [false]) {
    const source = (!Site.DOUBLES.has(d) ? singles : team ? doubles.teams : doubles.players).filter((p) => p.d === d);
    const list = await Site.list(d, team), whole = new Map((await Site.whole(d, team)).map((p) => [p.n, p]));
    assert.equal(list.length, source.length); assert.equal(whole.size, source.length);
    for (let i = 0; i < source.length; i++) {
      const from = source[i], brief = list[i], full = whole.get(from.n), c = from.r ? from.r.c : from.c;
      assert.equal(brief.n, from.n);
      assert.deepEqual(plain(full.r.c), c); assert.deepEqual(plain(brief.r.c), c.slice(-1));
      if (from.w) assert.deepEqual(plain(full.w.c), from.w.c);
      const bare = (p) => plain({ ...p, r: { ...p.r, c: 0 }, w: { ...p.w, c: 0 } });
      assert.deepEqual(bare(brief), bare(full));
      if (i % 97 === 0) assert.equal((await Site.full(d, from.n)).n, from.n);
      n++;
    }
  }
  // Search: exact names first, slips only when nothing matches.
  for (const [q, want] of [["林丹", "LIN Dan"], ["lin dan", "LIN Dan"], ["dan lin", "LIN Dan"], ["安塞龙", "Viktor AXELSEN"], ["lin dna", "LIN Dan"], ["axelson", "Viktor AXELSEN"],
    ["momata", "Kento MOMOTA"], ["lee chong wie", "LEE Chong Wei"], ["李宗炜", "LEE Chong Wei"], ["徐文静", "XU Wen Jing"], ["zheng siwie", "ZHENG Si Wei"]])
    assert.ok(Site.find(q).slice(0, 3).some((p) => p.n === want), `${q}: ${Site.find(q).map((p) => p.n)}`);
  assert.equal(Site.find("qqqqqq").length, 0); assert.equal(Site.find("林单").length, 0);
  assert.deepEqual(plain(Site.runs([1, 5, 17, 30, 60], (x) => x).map((g) => g.length)), [3, 1, 1]);

  const tables = (await Site.ranks()).ranks;
  const index = Site.index.reduce((m, x) => (x.nowAt > m ? x.nowAt : m), "");
  const groups = { "MD-team": doubles.teams.filter((t) => t.d === "MD").map((t) => t.c), "XD-playerW": doubles.players.filter((p) => p.d === "XD" && p.sex === "W").map((p) => p.c) };
  for (const d of ["MS", "WS"]) for (const b of ["r", "w"]) groups[`${d}-${b}`] = singles.filter((p) => p.d === d).map((p) => p[b].c);
  assert.equal(Object.keys(tables).length, 11);
  for (const [k, curves] of Object.entries(groups)) {
    const ms = months(curves, mi(/^[MWX]S|^WS/.test(k) ? index : meta.asOf));
    for (let s = -900; s <= 1000; s += 12.5) assert.deepEqual(plain(Site.rankOf(tables[k], s)), span(ms, s), `${k} ${s}`);
  }
  console.log(`data/ matches its sources: ${n} entries; ranks agree with the full calculation`);
})();
