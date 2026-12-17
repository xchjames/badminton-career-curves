// Calendar-month summaries of the published solid curves. No match data or tournament weights.
const CurvePeriod = (() => {
  const index = s => (+s.slice(0, 4) - 1980) * 12 + Number(s.slice(5)) - 1;
  const date = i => `${1980 + Math.floor(i / 12)}-${String(i % 12 + 1).padStart(2, "0")}`;
  function cycles(last) {
    // Through August of the Games year, except Sydney in September. Tokyo was held in 2021.
    let start = "1988-10";
    const out = [];
    for (const [y, zh, en] of [[1992,"巴塞罗那","Barcelona"],[1996,"亚特兰大","Atlanta"],
      [2000,"悉尼","Sydney"],[2004,"雅典","Athens"],[2008,"北京","Beijing"],
      [2012,"伦敦","London"],[2016,"里约","Rio"],[2021,"东京","Tokyo"],
      [2024,"巴黎","Paris"],[2028,"洛杉矶","Los Angeles"]]) {
      const end = y + (y === 2000 ? "-09" : "-08");
      if (start <= last) out.unshift({start, end: end > last ? last : end, zh, en, partial: end > last});
      start = date(index(end) + 1);
    }
    return out;
  }
  function summarize(curve, start, end, relative) {
    let count = 0, sum = 0, peak = -Infinity, at, best = null, bestAt;
    let prev, val, roll = 0;
    const buf = [];
    for (const row of curve) {
      if (row[0] < start) continue;
      if (row[0] > end) break;
      const v = row[relative ? 5 : 1];
      if (!Number.isFinite(v)) continue;
      sum += v;
      count++;
      if (v > peak) { peak = v; at = row[0]; }
      const i = index(row[0]);
      // Interpolate only between in-range observations in one unbroken chart segment.
      if (prev === undefined || i - prev > 12) {
        buf.length = 0;
        roll = 0;
        prev = i - 1;
        val = v;
      }
      for (let j = prev + 1; j <= i; j++) {
        const point = val + (v - val) * (j - prev) / (i - prev);
        roll += point;
        buf.push(point);
        if (buf.length > 24) roll -= buf.shift();
        if (buf.length === 24 && (best === null || roll / 24 > best + 1e-9)) {
          best = roll / 24;
          bestAt = date(j - 23);
        }
      }
      prev = i;
      val = v;
    }
    return count ? {count, peak, at, avg: sum / count, best, bestAt} : null;
  }
  function rank(players, {start, end, rel, base, metric}) {
    const rows = [];
    for (const p of players) {
      const stats = summarize(p[base].c, start, end, rel);
      if (stats && stats[metric] !== null) rows.push({p, ...stats});
    }
    return rows.sort((a,b) => b[metric] - a[metric] || b.count - a.count || a.p.n.localeCompare(b.p.n, "en"));
  }
  return {index, date, cycles, summarize, rank};
})();
if (typeof module !== "undefined") module.exports = CurvePeriod;
