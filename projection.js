// The typical path by age and the rank a score would hold. The arithmetic is the old
// page's (classic.html, player dialog), moved here unchanged so both give the same numbers.
// Data: career-projection.json (fit-career-projection.py) and career-data.json.
(function () {
  const mi = (s) => (+s.slice(0, 4) - 1980) * 12 + (+s.slice(5, 7) - 1);
  const ym = (i) => `${1980 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`;

  // Birth as a month index (earlier than 1980 is negative). A date known only to the year
  // counts as 1 July.
  function birthIndex(p) {
    if (!p.b) return null;
    const [y, m = 7, d = 1] = p.b.split("-").map(Number);
    return (y - 1980) * 12 + (m - 1) + (d - 1) / 30.4;
  }

  // The curve's points: month index, level against the era's top 20 and its band, the live
  // rating on the same scale, and age in years (null without a birth date). Doubles players
  // carry their live level in column 9 (their scale mixes in the partner).
  function points(p, basis) {
    const born = birthIndex(p);
    return p[basis].c.map((row) => {
      const [m, s, sd, lv, lsd, rel, f = 1] = row;
      const live = row.length > 9 ? row[9] : lv === null || lv === undefined ? null : rel + (lv - s) * f;
      return { m, i: mi(m), y: rel, lo: rel - sd * f, hi: rel + sd * f, lv: live, a: born === null ? null : (mi(m) - born) / 12 };
    });
  }

  // qs: levels at the 5th, 10th, ... 95th percentiles; the share at or above 0.
  function chanceTop(PROJ, qs) {
    const ps = PROJ.quantiles;
    if (qs[0] >= 0) return 1;
    if (qs[qs.length - 1] < 0) return 0;
    const j = qs.findIndex((v) => v >= 0);
    const f = ps[j - 1] + ((0 - qs[j - 1]) / (qs[j] - qs[j - 1] || 1)) * (ps[j] - ps[j - 1]);
    return 1 - f;
  }

  // Still playing: a match in the last 6 months.
  const activeLast = (pts, LAST) => pts.length && LAST - pts[pts.length - 1].i <= 6;

  // The typical path from month t, as in the fit, from what was known that month only:
  // level Lf = the mean live level over month t and the 3 before, trend = Lf minus the mean
  // live level 6 to 12 months before (capped). The smoothed curve also uses later matches,
  // so it is only where the drawing starts (L). For each horizon k, Lf plus the fitted change
  // at that whole age (pooled with the nearest age that had enough cases, as in the fit) and
  // the spread of players at that level. q = the 10th, 25th, 50th, 75th and 90th percentiles;
  // qs = all of them (5th to 95th), for the chance of being at the era top 20's level.
  function projection(PROJ, p, basis, pts, t, LAST) {
    if (!PROJ || !PROJ[p.d] || birthIndex(p) === null) return null;
    const prev = pts.filter((r) => r.i <= t).pop();
    if (!prev || t - prev.i > 12) return null;
    t = prev.i;
    const L = prev.y, a0 = (t - birthIndex(p)) / 12;
    const avg = (rs) => (rs.length ? rs.reduce((s, r) => s + r.lv, 0) / rs.length : null);
    const live = pts.filter((r) => r.lv !== null);
    const lm = PROJ.levelMonths || 1;
    const now = avg(live.filter((r) => r.i > t - lm && r.i <= t));
    const Lf = now === null ? L : now;
    const before = avg(live.filter((r) => r.i >= t - 12 && r.i <= t - 6));
    const cap = PROJ.trendCap || 200;
    const trend = before === null ? null : Math.max(-cap, Math.min(cap, Lf - before));
    const out = { t, m: ym(t), a0, L, Lf, trend, rows: [], low: Lf < PROJ.minLevel, old: false, pooled: false, capped: false, early: t - pts[0].i < 24,
      ahead: activeLast(pts, LAST) && t >= pts[pts.length - 1].i - 6 };
    if (out.low) return out;
    const whole = Math.floor(a0 + 0.5);
    if (whole < PROJ.ageLo || whole > PROJ.ageHi) { out.old = true; return out; }
    const band = PROJ.bands.filter((b) => Lf >= b).length;
    const qi = [0.1, 0.25, 0.5, 0.75, 0.9].map((x) => PROJ.quantiles.findIndex((y) => Math.abs(y - x) < 1e-6));
    PROJ[p.d][basis].forEach((m, k) => {
      if (a0 + k + 1 > PROJ.ageHi + 0.5) return;
      const slot = m.ages.reduce((b, x) => (Math.abs(x - whole) < Math.abs(b - whole) ? x : b), m.ages[0]);
      if (slot !== whole && (whole > m.ages[m.ages.length - 1] || whole < m.ages[0])) out.pooled = true;
      const Lc = Math.min(Lf, m.cap === undefined ? 1e9 : m.cap);
      if (Lc < Lf) out.capped = true;
      const mean = Lf + m.age[m.ages.indexOf(slot)] + (m.level * Lc) / 100 + (m.top * Math.max(Lc, 0)) / 100 +
        (trend === null ? m.noTrend || 0 : ((m.trend || 0) * trend) / 100);
      const qs = m.q[band].map((x) => mean + x);
      const tk = t + 12 * (k + 1), pv = pts.filter((r) => r.i <= tk).pop();
      const act = pv && tk - pv.i <= 9 ? pv.y : null;
      out.rows.push({ k: k + 1, a: a0 + k + 1, mean, qs, q: qi.map((i) => qs[i]), chance: chanceTop(PROJ, qs), act, future: tk > LAST, gone: tk > pts[pts.length - 1].i });
    });
    return out;
  }

  // The path at age a (between the yearly rows, along straight lines; the start has no spread).
  function readAt(PROJ, pr, a) {
    const rows = pr && pr.rows ? pr.rows : [];
    if (!rows.length || a <= pr.a0 || a > rows[rows.length - 1].a + 1e-9) return null;
    const j = rows.findIndex((r) => r.a >= a - 1e-9);
    const r2 = rows[j], r1 = j ? rows[j - 1] : { a: pr.a0, mean: pr.L, qs: rows[0].qs.map(() => pr.L) };
    const f = (a - r1.a) / (r2.a - r1.a), mix = (x, y) => x + f * (y - x);
    const qs = r1.qs.map((v, i) => mix(v, r2.qs[i]));
    const qi = [0.1, 0.25, 0.75, 0.9].map((x) => PROJ.quantiles.findIndex((y) => Math.abs(y - x) < 1e-6));
    return { a, mean: mix(r1.mean, r2.mean), q: qi.map((i) => qs[i]), chance: chanceTop(PROJ, qs) };
  }

  // Starting points offered as buttons: injuries on the list, the peak, the last match.
  function anchors(PROJ, p, basis, pts, LAST) {
    const out = [];
    for (const j of (PROJ && PROJ.injuries) || []) {
      if (j.d === p.d && j.n === p.n) out.push({ t: mi(j.at) - 1, key: "inj" + j.at, kind: "inj", inj: j });
    }
    const peak = p[basis].peakRelAt;
    if (peak) out.push({ t: mi(peak), key: "peak", kind: "peak" });
    const last = pts[pts.length - 1];
    if (last) out.push({ t: last.i, key: "last", kind: LAST - last.i <= 6 ? "now" : "last" });
    return out;
  }
  function defaultAnchor(choices, LAST) {
    return choices.find((a) => a.inj) || choices.find((a) => a.key === "last" && LAST - a.t <= 6) || choices.find((a) => a.key === "peak") || choices[0] || null;
  }

  // After an injury: months away, the lowest point after it, and whether (and when) the level
  // got back to within 10 of the level before (before the next listed injury).
  function recovery(PROJ, p, pts, inj, pr) {
    if (!pr || pr.low) return null;
    const at = mi(inj.at), L = pr.L;
    const next = ((PROJ && PROJ.injuries) || []).filter((j) => j.d === p.d && j.n === p.n && mi(j.at) > at).map((j) => mi(j.at));
    const later = pts.filter((r) => r.i > at);
    if (!later.length) return { none: true };
    const away = later[0].i - at;
    const cap = Math.min(...next, 1e9);
    const back = later.find((r) => r.i < cap && r.y >= L - 10);
    const end = back ? back.i : Math.min(later[0].i + 18, cap);
    const after = later.filter((r) => r.i <= end);
    const low = after.reduce((b, r) => (r.y < b.y ? r : b), after[0]);
    // "Best after" stops where "back" stops looking: at the next listed injury.
    const upto = later.filter((r) => r.i < cap);
    const next1 = cap < 1e9 ? ym(cap) : null;
    return { away, low, L, back: back ? back.i - at : null, best: upto.length ? Math.max(...upto.map((r) => r.y)) : null, next: next1, fine: low.y >= L - 10 };
  }

  // The rank a score would hold. For every month from 2008-09 (after the era-factor
  // transition), active players (a match within a year either side; value carried forward
  // at most 12 months) are ranked by era-corrected score; a score's rank is the middle half
  // (25th-75th percentile) of the months' ranks.
  const rankCache = {};
  function rankMonths(career, d, basis, LAST) {
    const key = d + basis;
    if (rankCache[key]) return rankCache[key];
    const from = mi("2008-09"), out = [];
    const ps = career.filter((p) => p.d === d).map((p) => p[basis].c.map((r) => [mi(r[0]), r[5]]));
    for (let m = from; m <= LAST; m++) {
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
    return (rankCache[key] = out);
  }
  function rankSpan(career, d, basis, LAST, score) {
    const pct = (a, q) => a[Math.round(q * (a.length - 1))];
    const h = rankMonths(career, d, basis, LAST).map((vals) => {
      let lo = 0, hi = vals.length;
      while (lo < hi) { const m = (lo + hi) >> 1; if (vals[m] > score) hi = m; else lo = m + 1; }
      return 1 + vals.length - lo;
    }).sort((a, b) => a - b);
    return h.length ? [pct(h, 0.25), pct(h, 0.75)] : null;
  }

  window.Proj = { mi, ym, birthIndex, points, projection, readAt, anchors, defaultAnchor, recovery, rankSpan, activeLast };
})();
