// Match simulator engine: the forecast of calibrate-results.py (Engine.forecast) in the
// browser, from the rating states that build-sim-data.py writes. No results are needed:
// a player's live rating on a day is the state after his or her last match before it,
// with the RD grown over the days in between.
(function (root) {
  "use strict";
  var SCALE = 400 / Math.log(10);          // Glicko-2 units per rating point
  var GRID = 2000;                          // rally-probability grid, as in Python
  var TABLE = null;                         // P(match) at r = i / GRID, 21 x 3

  function gameWin(r, target, cap) {
    // P(win a game to `target`, win by 2, capped at `cap`) with rally-win prob r.
    var n = cap + 1, w = new Float64Array(n * n);
    for (var i = cap; i >= 0; i--) {
      for (var j = cap; j >= 0; j--) {
        if (i === cap && j === cap) continue;
        var v;
        if (i === cap || (i >= target && i - j >= 2)) v = 1;
        else if (j === cap || (j >= target && j - i >= 2)) v = 0;
        else v = r * w[(i + 1) * n + j] + (1 - r) * w[i * n + j + 1];
        w[i * n + j] = v;
      }
    }
    return w[0];
  }

  function matchFromGame(g) { var l = 1 - g; return g * g + 2 * g * g * l; }  // best of 3

  function table() {
    if (!TABLE) {
      TABLE = new Float64Array(GRID + 1);
      for (var i = 0; i <= GRID; i++) TABLE[i] = matchFromGame(gameWin(i / GRID, 21, 30));
    }
    return TABLE;
  }

  function matchFromRally(r) {
    var t = table(), pos = Math.min(Math.max(r, 0), 1) * GRID;
    var low = Math.min(Math.floor(pos), GRID - 1), f = pos - low;
    return t[low] + f * (t[low + 1] - t[low]);
  }

  function rallyFromMatch(p) {
    // Inverse of matchFromRally: Python's bisect_left on the increasing table.
    var t = table(), lo = 0, hi = GRID + 1;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (t[mid] < p) lo = mid + 1; else hi = mid; }
    var high = Math.min(Math.max(lo, 1), GRID), low = high - 1;
    var span = t[high] - t[low], f = span === 0 ? 0 : (p - t[low]) / span;
    return (low + f) / GRID;
  }

  function glickoWin(ra, rdA, rb, rdB) {
    var phi = Math.hypot(rdA, rdB) / SCALE;
    var g = 1 / Math.sqrt(1 + 3 * phi * phi / (Math.PI * Math.PI));
    return 1 / (1 + Math.exp(-g * (ra - rb) / SCALE));
  }

  function Sim(data) {
    this.data = data;
    this.epoch = Date.UTC.apply(null, data.epoch.split("-").map(function (x, i) { return +x - (i === 1 ? 1 : 0); }));
    this.byKey = {};
    // Age curves: discipline -> {age: mean yearly rating change}, with the age range.
    this.ages = {};
    var curves = data.ageCurves || {};
    Object.keys(curves).forEach(function (d) {
      var keys = Object.keys(curves[d]).map(Number);
      this.ages[d] = { curve: curves[d], lo: Math.min.apply(null, keys), hi: Math.max.apply(null, keys) };
    }, this);
    for (var i = 0; i < data.players.length; i++) {
      var p = data.players[i];
      p.i = i;
      this.byKey[p.d + "|" + p.n] = p;
    }
  }

  // Day number (days since the data's epoch) of "YYYY-MM" (its first day) or "YYYY-MM-DD".
  Sim.prototype.dayOf = function (text) {
    var parts = text.split("-").map(Number);
    return Math.round((Date.UTC(parts[0], parts[1] - 1, parts[2] || 1) - this.epoch) / 86400000);
  };

  Sim.prototype.dateOf = function (day) {
    return new Date(this.epoch + day * 86400000).toISOString().slice(0, 10);
  };

  Sim.prototype.player = function (discipline, name) { return this.byKey[discipline + "|" + name]; };

  // Rating state on `day`, from matches strictly before it; null if none yet.
  Sim.prototype.state = function (player, day) {
    var s = player.s, lo = 0, hi = s.length;
    while (lo < hi) { var mid = (lo + hi) >> 1; if (s[mid][0] < day) lo = mid + 1; else hi = mid; }
    if (lo === 0) return null;
    var last = s[lo - 1], params = this.data.params[player.d];
    var periods = Math.max(day - last[0], 0) / params.period_days;
    var phi2 = Math.pow(last[2] / SCALE, 2) + last[3] * last[3] * periods;
    var rd = Math.min(Math.sqrt(phi2) * SCALE, params.initial_rd);
    return { elo: last[1], rd: rd, last: last[0], idle: day - last[0] };
  };

  // Age on `day` in whole years (rounded) and the mean yearly rating change at that age,
  // as Engine.age_drift; null without a birth day or an age curve.
  Sim.prototype.age = function (player, day) {
    var ages = this.ages[player.d];
    if (player.b === undefined || !ages) return null;
    var years = Math.round((day - player.b) / 365.25);
    return { years: years, drift: ages.curve[Math.min(Math.max(years, ages.lo), ages.hi)] || 0 };
  };

  Sim.prototype.h2h = function (a, b, day) {
    var params = this.data.params[a.d], sign = 1;
    var hist = this.data.h2h[a.i + "," + b.i];
    if (!hist) { hist = this.data.h2h[b.i + "," + a.i]; sign = -1; }
    if (!hist) return { edge: 0, meetings: 0, wins: 0 };
    var ws = 0, wr = 0, n = 0;
    for (var k = 0; k < hist.length && hist[k][0] < day; k++) {
      var w = Math.pow(0.5, (day - hist[k][0]) / params.h2h_half_life_days);
      ws += w; wr += w * hist[k][1]; n++;
    }
    if (!n || !params.h2h_weight) return { edge: 0, meetings: n };
    return { edge: sign * wr / (ws + params.h2h_prior), meetings: n };
  };

  // Meetings of a and b before `day`, from sim-meet.json's `meet` (pass it in): count,
  // a's wins, and a's expected wins from the ratings alone at the time of each meeting.
  Sim.prototype.meetings = function (meet, a, b, day) {
    var flat = meet[a.i + "," + b.i], flip = false;
    if (!flat) { flat = meet[b.i + "," + a.i]; flip = true; }
    var n = 0, wins = 0, expected = 0;
    for (var k = 0; flat && k < flat.length && flat[k] < day; k += 3) {
      n++; wins += flat[k + 1]; expected += flat[k + 2];
    }
    if (flip) { wins = n - wins; expected = n - expected; }
    return { n: n, wins: wins, expected: expected };
  };

  // Forecast of a beating b on `day`; home: +1 a at home, -1 b at home, 0 neither.
  // Players may be rated on different days (dayA, dayB) for cross-time matches; the
  // head-to-head correction then applies only if both days are the same.
  Sim.prototype.forecast = function (a, b, dayA, home, dayB) {
    if (dayB === undefined) dayB = dayA;
    var params = this.data.params[a.d];
    var sa = this.state(a, dayA), sb = this.state(b, dayB);
    if (!sa || !sb) return null;
    var pBase = glickoWin(sa.elo, sa.rd, sb.elo, sb.rd);
    var rallyBase = 0.5 + params.rally_scale * (rallyFromMatch(pBase) - 0.5);
    var h = dayA === dayB ? this.h2h(a, b, dayA) : { edge: 0, meetings: 0 };
    var shift = params.h2h_weight * h.edge + (params.home_edge || 0) * (home || 0);
    var rally = rallyBase, p = pBase;
    if (shift) {
      rally = Math.min(Math.max(rallyBase + shift, 0), 1);
      p = matchFromRally(0.5 + (rally - 0.5) / params.rally_scale);
    }
    if (params.calibration_slope !== 1) {
      p = Math.min(Math.max(p, 1e-9), 1 - 1e-9);
      p = 1 / (1 + Math.pow((1 - p) / p, params.calibration_slope));
    }
    // Age (men's singles): the logit moves by age_weight x (yearly change at a's age -
    // at b's) / 100. Ratings trail players still improving and lead those in decline.
    var pNoAge = p, ageA = null, ageB = null;
    if (params.age_weight) {
      ageA = this.age(a, dayA); ageB = this.age(b, dayB);
      var drift = (ageA ? ageA.drift : 0) - (ageB ? ageB.drift : 0);
      if (drift) {
        p = Math.min(Math.max(p, 1e-9), 1 - 1e-9);
        p = 1 / (1 + (1 - p) / p * Math.exp(-params.age_weight * drift / 100));
      }
    }
    return { p: p, pBase: pBase, pNoAge: pNoAge, ageA: ageA, ageB: ageB, rally: rally,
             rallyBase: rallyBase, edge: h.edge, meetings: h.meetings, a: sa, b: sb };
  };

  // Cross-era: each side is {rel, relSd}, the smoothed rating's lead over the top 20
  // active that month, already multiplied by that era's factor (career-curves.py), and
  // its standard deviation times the same factor. The factor turns a rating gap into the
  // gap results bear out, so the win chance is the plain logistic of the difference,
  // pulled towards 50% by both uncertainties as Glicko-2 does. `better` is the chance
  // that a's value is truly the higher one, treating the two errors as independent.
  Sim.crossEra = function (a, b) {
    var gap = a.rel - b.rel, sd = Math.hypot(a.relSd, b.relSd), phi = sd / SCALE;
    var g = 1 / Math.sqrt(1 + 3 * phi * phi / (Math.PI * Math.PI));
    return { p: 1 / (1 + Math.exp(-g * gap / SCALE)), better: normalCdf(gap / sd), gap: gap, sd: sd };
  };

  function normalCdf(z) {
    // Abramowitz-Stegun 7.1.26, error under 1.5e-7.
    var t = 1 / (1 + 0.3275911 * Math.abs(z) / Math.SQRT2);
    var y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-z * z / 2);
    return z >= 0 ? (1 + y) / 2 : (1 - y) / 2;
  }

  // Likely game score for a rally-win probability: winner 21, loser 21(1-r)/r.
  Sim.likelyScore = function (rally) {
    var fav = Math.max(rally, 1 - rally);
    return "21-" + Math.min(19, Math.round(21 * (1 - fav) / fav));
  };

  // Knockout: slots in draw order (null = bye), length a power of two.
  // A slot may also be a Map(player -> probability of being there), for a draw filled
  // from groups; slots are then taken as independent of each other.
  // Returns {title: Map, reach: Map(player -> list by depth: [0] the title, [1] reaching
  // the final, [2] the semi-finals, ...)}.
  Sim.knockout = function (slots, prob) {
    var reach = new Map();
    function go(lo, hi, depth) {
      if (hi - lo === 1) {
        var s = slots[lo];
        if (s instanceof Map) return new Map(s);
        var m = new Map(); if (s !== null) m.set(s, 1); return m;
      }
      var mid = (lo + hi) >> 1, L = go(lo, mid, depth + 1), R = go(mid, hi, depth + 1), out = new Map();
      if (!L.size || !R.size) {
        var only = L.size ? L : R;
        only.forEach(function (v, k) { out.set(k, v); });
      } else {
        L.forEach(function (pa, a) {
          R.forEach(function (pb, b) {
            var p = prob(a, b);
            out.set(a, (out.get(a) || 0) + pa * pb * p);
            out.set(b, (out.get(b) || 0) + pa * pb * (1 - p));
          });
        });
      }
      out.forEach(function (v, k) {
        if (!reach.has(k)) reach.set(k, []);
        reach.get(k)[depth] = v;
      });
      return out;
    }
    var title = go(0, slots.length, 0);
    return { title: title, reach: reach };
  };

  // Seed positions for a draw of n (power of two): 1 v n, and seeds 1 and 2 in
  // opposite halves, 1-4 in different quarters, and so on.
  Sim.seedOrder = function (n) {
    var order = [1];
    while (order.length < n) {
      var size = order.length * 2, next = [];
      order.forEach(function (s) { next.push(s, size + 1 - s); });
      order = next;
    }
    return order;
  };

  // One group of 4 played as a round robin: distribution over (first, second).
  // Ranked by wins; two tied by their own match; three tied split evenly (the real
  // tie-break by games and points is not modelled), as in tournament-forecast.py.
  // Players may be any values (the page passes player objects); the result is keyed by
  // "i,j", their positions in `players`.
  Sim.groupOutcomes = function (players, prob) {
    var n = players.length, idx = [], pairs = [], pk = [];
    for (var i = 0; i < n; i++) idx.push(i);
    for (i = 0; i < n; i++)
      for (var j = i + 1; j < n; j++) { pairs.push([i, j]); pk.push(prob(players[i], players[j])); }
    var out = new Map();
    var total = 1 << pairs.length;
    for (var mask = 0; mask < total; mask++) {
      var weight = 1, wins = new Array(n).fill(0), beat = {};
      for (var k = 0; k < pairs.length; k++) {
        var a = pairs[k][0], b = pairs[k][1], aWins = !(mask & (1 << k));
        weight *= aWins ? pk[k] : 1 - pk[k];
        var w = aWins ? a : b;
        wins[w]++;
        beat[a + "," + b] = w; beat[b + "," + a] = w;
      }
      if (!weight) continue;
      var levels = Array.from(new Set(wins)).sort(function (x, y) { return y - x; });
      var options = [[[], 1]];
      levels.forEach(function (level) {
        var tied = idx.filter(function (p) { return wins[p] === level; });
        var orders;
        if (tied.length === 1) orders = [[tied, 1]];
        else if (tied.length === 2) {
          var first = beat[tied[0] + "," + tied[1]];
          orders = [[[first, first === tied[0] ? tied[1] : tied[0]], 1]];
        } else {
          var perms = permutations(tied);
          orders = perms.map(function (pm) { return [pm, 1 / perms.length]; });
        }
        var next = [];
        options.forEach(function (o) {
          orders.forEach(function (q) { next.push([o[0].concat(q[0]), o[1] * q[1]]); });
        });
        options = next;
      });
      options.forEach(function (o) {
        var key = o[0][0] + "," + o[0][1];
        out.set(key, (out.get(key) || 0) + weight * o[1]);
      });
    }
    return out;
  };

  function permutations(list) {
    if (list.length <= 1) return [list.slice()];
    var out = [];
    list.forEach(function (x, i) {
      var rest = list.slice(0, i).concat(list.slice(i + 1));
      permutations(rest).forEach(function (p) { out.push([x].concat(p)); });
    });
    return out;
  }

  // Two groups of 4, top two through; semis A1 v B2 and B1 v A2, then the final.
  Sim.groupsThenKnockout = function (groupA, groupB, prob) {
    var gA = Sim.groupOutcomes(groupA, prob), gB = Sim.groupOutcomes(groupB, prob);
    var through = new Map(), final = new Map(), title = new Map(), first = new Map();
    function add(m, k, v) { m.set(k, (m.get(k) || 0) + v); }
    function pick(group, key) { return key.split(",").map(function (i) { return group[+i]; }); }
    gA.forEach(function (wa, ka) {
      var A = pick(groupA, ka);
      gB.forEach(function (wb, kb) {
        var B = pick(groupB, kb), w = wa * wb;
        add(first, A[0], w); add(first, B[0], w);
        [A[0], A[1], B[0], B[1]].forEach(function (p) { add(through, p, w); });
        var p1 = prob(A[0], B[1]), p2 = prob(B[0], A[1]);
        [[A[0], p1], [B[1], 1 - p1]].forEach(function (x) {
          [[B[0], p2], [A[1], 1 - p2]].forEach(function (y) {
            var both = w * x[1] * y[1], pxy = prob(x[0], y[0]);
            add(final, x[0], both); add(final, y[0], both);
            add(title, x[0], both * pxy); add(title, y[0], both * (1 - pxy));
          });
        });
      });
    });
    return { first: first, through: through, final: final, title: title };
  };

  // Knockout draw after a group stage of G groups with `adv` (1 or 2) through from each:
  // slots of {g, place} (place 0 = group winner) or null for a bye, length a power of two.
  // Group winners are seeds 1..G in group order, so the first groups' winners get any
  // byes; a runner-up goes into the half opposite its own group winner, so the two can
  // meet only in the final. With two groups this is A1 v B2 and B1 v A2.
  Sim.groupDraw = function (G, adv) {
    var n = G * adv, size = 1;
    while (size < n) size *= 2;
    var order = Sim.seedOrder(size), slots = new Array(size).fill(null), posOf = {};
    order.forEach(function (seed, pos) { posOf[seed] = pos; });
    for (var g = 0; g < G; g++) slots[posOf[g + 1]] = { g: g, place: 0 };
    if (adv === 2) {
      var free = [];
      for (var s = G + 1; s <= 2 * G; s++) free.push(posOf[s]);
      free.sort(function (x, y) { return x - y; });
      for (g = 0; g < G; g++) {
        var half = posOf[g + 1] < size / 2 ? 0 : 1, i = free.findIndex(function (p) { return (p < size / 2 ? 0 : 1) !== half; });
        if (i < 0) i = 0;
        slots[free.splice(i, 1)[0]] = { g: g, place: 1 };
      }
    }
    return slots;
  };

  // Several round-robin groups, then a knockout of the top `adv` of each (draw as in
  // groupDraw, or opts.draw when one goes through from each group). Returns {first, through, reach, title, exact}: reach as in Sim.knockout.
  // Exact when one goes through from each group (the knockout slots are then
  // independent) and for one or two groups with two through; otherwise the knockout is
  // estimated from opts.runs random runs with opts.rng, since a group's winner and
  // runner-up sit in opposite halves and are not independent.
  Sim.groupStage = function (groups, adv, prob, opts) {
    var G = groups.length, first = new Map(), through = new Map(), outs = [];
    function add(m, k, v) { m.set(k, (m.get(k) || 0) + v); }
    groups.forEach(function (players) {
      var o = Sim.groupOutcomes(players, prob);
      outs.push(o);
      o.forEach(function (w, key) {
        var ij = key.split(","), a = players[+ij[0]], b = players[+ij[1]];
        add(first, a, w); add(through, a, w);
        if (adv === 2) add(through, b, w);
      });
    });
    if (adv === 1) {
      // opts.draw: a real knockout draw after the groups (slots of {g, place: 0}).
      var slots = ((opts && opts.draw) || Sim.groupDraw(G, 1)).map(function (d) {
        if (!d) return null;
        var m = new Map(); groups[d.g].forEach(function (p) { if (first.get(p)) m.set(p, first.get(p)); });
        return m;
      });
      var ko = Sim.knockout(slots, prob);
      return { first: first, through: through, reach: ko.reach, title: ko.title, exact: true };
    }
    if (G === 2) {
      var two = Sim.groupsThenKnockout(groups[0], groups[1], prob), reach2 = new Map();
      two.final.forEach(function (v, p) { reach2.set(p, [two.title.get(p) || 0, v]); });
      return { first: first, through: through, reach: reach2, title: two.title, exact: true };
    }
    if (G === 1) {
      var title1 = new Map(), reach1 = new Map(), g0 = groups[0];
      outs[0].forEach(function (w, key) {
        var ij = key.split(","), a = g0[+ij[0]], b = g0[+ij[1]], p = prob(a, b);
        add(title1, a, w * p); add(title1, b, w * (1 - p));
      });
      title1.forEach(function (v, p) { reach1.set(p, [v]); });
      return { first: first, through: through, reach: reach1, title: title1, exact: true };
    }
    var draw = Sim.groupDraw(G, 2), runs = opts.runs, title = new Map(), reach = new Map();
    for (var r = 0; r < runs; r++) {
      var orders = groups.map(function (players) { return Sim.simulateGroup(players, prob, opts.rng).order; });
      var rounds = Sim.simulateKnockout(draw.map(function (d) { return d ? orders[d.g][d.place] : null; }), prob, opts.rng);
      var K = rounds.length;
      rounds.forEach(function (ms, k) {
        ms.forEach(function (m) {
          if (!m.winner) return;
          if (!reach.has(m.winner)) reach.set(m.winner, []);
          var arr = reach.get(m.winner), depth = K - 1 - k;
          arr[depth] = (arr[depth] || 0) + 1 / runs;
        });
      });
      add(title, rounds[K - 1][0].winner, 1 / runs);
    }
    return { first: first, through: through, reach: reach, title: title, exact: false };
  };

  // A small seeded generator, so estimated figures stay put between redraws.
  Sim.seeded = function (seed) {
    var s = seed >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // ---- Random runs (the "simulate" button) -------------------------------------------

  // One 21-point game, rally by rally, with a's rally-win probability r: [a, b] points.
  Sim.playGame = function (r, rng) {
    var a = 0, b = 0;
    while (true) {
      if (rng() < r) a++; else b++;
      if ((a >= 21 && a - b >= 2) || a === 30) return [a, b];
      if ((b >= 21 && b - a >= 2) || b === 30) return [a, b];
    }
  };

  function gauss(rng) {
    var u = 1 - rng(), v = rng();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
  }

  // Day-to-day form: a player's rally-win probability is not the same in every match or
  // every game. Fitted on 2025-26 singles (3,676 MS and 3,207 WS matches) so that the
  // simulated scores have the real share of three-game matches (35% MS, 32% WS), of
  // games the loser ends on 10 or fewer (16%, 18%) and of games past 21 (18%, 17%).
  // With one fixed probability there were 44% three-game matches and 9% such games.
  Sim.SWING = { match: 0.06, game: 0.03 };

  // A best-of-three match: list of [a, b] game scores.
  Sim.playMatch = function (r, rng) {
    var games = [], wa = 0, wb = 0, rm = r + Sim.SWING.match * gauss(rng);
    while (wa < 2 && wb < 2) {
      var rg = Math.min(Math.max(rm + Sim.SWING.game * gauss(rng), 0.01), 0.99);
      var g = Sim.playGame(rg, rng);
      games.push(g);
      if (g[0] > g[1]) wa++; else wb++;
    }
    return games;
  };

  // A plausible score for a match whose winner is already drawn: rallies are played with
  // r (plus the form swings) until the match ends the right way round. The winner comes
  // from the calibrated match probability, which rallies alone would not reproduce.
  Sim.scoreGiven = function (r, aWins, rng) {
    for (var tries = 0; tries < 400; tries++) {
      var games = Sim.playMatch(r, rng), last = games[games.length - 1];
      if ((last[0] > last[1]) === aWins) return games;
    }
    return null;
  };

  // One random run of a knockout: rounds[k] lists that round's matches
  // {a, b, winner, p, bye}; p is a's chance before the match.
  Sim.simulateKnockout = function (slots, prob, rng) {
    var rounds = [], current = slots.slice();
    while (current.length > 1) {
      var matches = [], next = [];
      for (var i = 0; i < current.length; i += 2) {
        var a = current[i], b = current[i + 1], m = { a: a, b: b, winner: null, p: null, bye: false };
        if (a && b) { m.p = prob(a, b); m.winner = rng() < m.p ? a : b; }
        else { m.winner = a || b; m.bye = !!(a || b); }
        matches.push(m); next.push(m.winner);
      }
      rounds.push(matches); current = next;
    }
    return rounds;
  };

  // One random run of a group of 4: the six matches and the final order. Ties as in
  // groupOutcomes: two tied by their own match, three tied in random order.
  Sim.simulateGroup = function (players, prob, rng) {
    var matches = [], wins = new Map();
    players.forEach(function (p) { wins.set(p, 0); });
    for (var i = 0; i < players.length; i++)
      for (var j = i + 1; j < players.length; j++) {
        var a = players[i], b = players[j], p = prob(a, b), w = rng() < p ? a : b;
        matches.push({ a: a, b: b, p: p, winner: w });
        wins.set(w, wins.get(w) + 1);
      }
    var order = [], levels = Array.from(new Set(wins.values())).sort(function (x, y) { return y - x; });
    levels.forEach(function (level) {
      var tied = players.filter(function (p) { return wins.get(p) === level; });
      if (tied.length === 2) {
        var m = matches.find(function (x) { return (x.a === tied[0] && x.b === tied[1]) || (x.a === tied[1] && x.b === tied[0]); });
        tied = [m.winner, m.winner === tied[0] ? tied[1] : tied[0]];
      } else if (tied.length > 2) {
        for (var k = tied.length - 1; k > 0; k--) { var r = Math.floor(rng() * (k + 1)), t = tied[k]; tied[k] = tied[r]; tied[r] = t; }
      }
      order = order.concat(tied);
    });
    return { matches: matches, order: order, wins: wins };
  };

  Sim.matchFromRally = matchFromRally;
  Sim.rallyFromMatch = rallyFromMatch;
  root.Sim = Sim;
  if (typeof module !== "undefined" && module.exports) module.exports = Sim;
})(typeof window !== "undefined" ? window : globalThis);
