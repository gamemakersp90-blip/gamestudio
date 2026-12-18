/* 시뮬레이션 러너 — 봇으로 판을 끝까지 두고 수치를 돌려준다.
 *
 *   node games/root-dig/src/test/sim.js              3봇 x 시드 1~20 + DoD 판정
 *   node games/root-dig/src/test/sim.js --seeds 1-50 시드 범위 지정
 *   node games/root-dig/src/test/sim.js --trace 7     planner 시드 7의 수별 트레이스
 *   node games/root-dig/src/test/sim.js --json        기계 판독용 출력
 */
'use strict';

var path = require('path');
var E = require(path.join(__dirname, '..', 'engine.js'));
var bots = require(path.join(__dirname, 'bots.js'));

var SEEDS = [];
for (var s = 1; s <= 20; s++) SEEDS.push(s);

// ---------------------------------------------------------------- 유틸
function median(a) {
  var x = a.slice().sort(function (p, q) { return p - q; });
  var m = x.length >> 1;
  return x.length % 2 ? x[m] : (x[m - 1] + x[m]) / 2;
}
function mean(a) { return a.reduce(function (p, q) { return p + q; }, 0) / a.length; }
function fx(n, d) { return Number(n.toFixed(d === undefined ? 2 : d)); }

// ---------------------------------------------------------------- 한 판
/** 봇으로 한 판. 두는 동안 상태 무결성(DoD-12)과 단조성(DoD-10)을 같이 검사한다. */
function playOne(o) {
  o = o || {};
  var seed = o.seed === undefined ? 1 : o.seed;
  var botName = typeof o.bot === 'string' ? o.bot : 'custom';
  var st = E.createGame({ seed: seed, config: o.config, trace: true });

  // 봇 난수는 맵 생성과 분리된 스트림 (design.md "봇 정의")
  var botRng = E.makeRng((seed ^ 0x9E3779B9) >>> 0);
  var policy = typeof o.bot === 'function' ? o.bot
    : bots[botName]({ rng: botRng, lookahead: o.lookahead });

  var bad = {
    water: 0, cap: 0, nutrient: 0, stage: 0, score: 0,
    depthStep: 0, rejected: 0, noCandidate: 0, botFail: 0
  };
  var candSum = 0, candMin = Infinity, moves = 0;
  var prevNut = 0, prevStage = 1, prevDepth = 0;
  var guard = 0;
  var hardCap = (o.maxMoves === undefined ? st.cfg.DEPTH_HARD_CAP + 10 : o.maxMoves);

  while (!st.over && guard++ < hardCap) {
    var ps = E.passableCandidates(st);
    if (!ps.length) bad.noCandidate++;          // DoD-8: 막힘은 0건이어야 한다
    candSum += ps.length;
    if (ps.length < candMin) candMin = ps.length;

    var col = policy(st, E);
    if (typeof col !== 'number' || col < 0) { bad.botFail++; break; }

    var ok = E.dig(st, col);
    st.events.length = 0;
    if (!ok) { bad.rejected++; break; }          // 봇이 못 두는 칸을 골랐다
    moves++;

    if (st.depth !== prevDepth + 1) bad.depthStep++;         // DoD-10: 매 수 정확히 +1
    prevDepth = st.depth;
    if (st.water < 0 || st.water > st.cap) bad.water++;      // DoD-12
    if (st.cap < st.cfg.WATER_CAP_BASE || st.cap > st.cfg.WATER_CAP_MAX) bad.cap++;
    if (st.nutrient < 0 || st.nutrient < prevNut) bad.nutrient++;
    prevNut = st.nutrient;
    if (st.stage < 1 || st.stage > 9 || st.stage < prevStage) bad.stage++;
    prevStage = st.stage;
    if (!isFinite(st.score) || st.score < 0 || st.score !== Math.floor(st.score)) bad.score++;
  }

  var sum = E.summary(st);
  sum.bot = botName;
  sum.badCount = Object.keys(bad).reduce(function (a, k) { return a + bad[k]; }, 0);
  sum.bad = bad;
  sum.candAvg = moves ? fx(candSum / moves, 3) : 0;
  sum.candMin = candMin === Infinity ? 0 : candMin;
  sum.candSum = candSum;
  sum.hitGuard = guard >= hardCap;
  sum.trace = st.trace;
  return sum;
}

function playMany(o) {
  o = o || {};
  var seeds = o.seeds || SEEDS;
  var runs = seeds.map(function (sd) {
    return playOne({ seed: sd, bot: o.bot, config: o.config, lookahead: o.lookahead });
  });
  var depth = runs.map(function (r) { return r.finalDepth; });
  var score = runs.map(function (r) { return r.finalScore; });
  var stage = runs.map(function (r) { return r.finalStage; });
  var candSum = runs.reduce(function (a, r) { return a + r.candSum; }, 0);
  var moveSum = runs.reduce(function (a, r) { return a + r.moves; }, 0);
  return {
    bot: o.bot, n: runs.length, runs: runs,
    depthMedian: median(depth), depthMean: fx(mean(depth), 1),
    depthMin: Math.min.apply(null, depth), depthMax: Math.max.apply(null, depth),
    scoreMedian: median(score), scoreMean: fx(mean(score), 1),
    scoreMin: Math.min.apply(null, score), scoreMax: Math.max.apply(null, score),
    stageMedian: median(stage), stageMax: Math.max.apply(null, stage),
    stage6plus: runs.filter(function (r) { return r.finalStage >= 6; }).length,
    stage7plus: runs.filter(function (r) { return r.finalStage >= 7; }).length,
    stage9: runs.filter(function (r) { return r.finalStage >= 9; }).length,
    candAvg: moveSum ? fx(candSum / moveSum, 3) : 0,
    candMin: Math.min.apply(null, runs.map(function (r) { return r.candMin; })),
    waterEnd: runs.filter(function (r) { return r.overReason === 'water'; }).length,
    blockedEnd: runs.filter(function (r) { return r.overReason === 'blocked'; }).length,
    capEnd: runs.filter(function (r) { return r.overReason === 'cap'; }).length,
    forcedEnd: runs.filter(function (r) { return r.forcedEnd; }).length,
    notOver: runs.filter(function (r) { return !r.over; }).length,
    badCount: runs.reduce(function (a, r) { return a + r.badCount; }, 0)
  };
}

// ---------------------------------------------------------------- 격자 무결성 (DoD-11)
function gridAudit(seeds, maxDepth, cfg) {
  cfg = Object.assign({}, E.TUNING, cfg || {});
  var bad = { size: 0, type: 0, rock: 0, blocked: 0 };
  var rockTotal = 0, cellTotal = 0, typeCount = [0, 0, 0, 0, 0, 0];
  for (var i = 0; i < seeds.length; i++) {
    var src = E.makeRowSource(seeds[i], cfg);
    for (var d = 1; d <= maxDepth; d++) {
      var row = src.get(d), up = src.get(d - 1), c, k;
      if (row.length !== cfg.GRID_W) bad.size++;
      var rocks = 0;
      for (c = 0; c < row.length; c++) {
        var v = row[c];
        if (!(v >= 0 && v < 6 && v === Math.floor(v))) bad.type++;
        else typeCount[v]++;
        if (v === E.CELL.ROCK) rocks++;
        cellTotal++;
      }
      rockTotal += rocks;
      if (rocks > cfg.MAX_ROCK_PER_ROW) bad.rock++;
      // 막힘 방지 불변식: 윗 행의 통행 가능한 칸마다 아래 후보가 1개 이상
      for (c = 0; c < up.length; c++) {
        if (!E.isPassable(up[c])) continue;
        var open = false;
        for (k = -1; k <= 1; k++) {
          var cc = c + k;
          if (cc < 0 || cc >= cfg.GRID_W) continue;
          if (E.isPassable(row[cc])) { open = true; break; }
        }
        if (!open) bad.blocked++;
      }
    }
  }
  return {
    seeds: seeds.length, maxDepth: maxDepth, bad: bad,
    badTotal: bad.size + bad.type + bad.rock + bad.blocked,
    rockRate: fx(rockTotal / cellTotal * 100, 2),
    typeRate: typeCount.map(function (n) { return fx(n / cellTotal * 100, 2); })
  };
}

// ---------------------------------------------------------------- 결정성 (DoD-13)
function determinism(seeds, botName) {
  var diff = 0, details = [];
  for (var i = 0; i < seeds.length; i++) {
    var a = playOne({ seed: seeds[i], bot: botName });
    var b = playOne({ seed: seeds[i], bot: botName });
    var same = a.finalDepth === b.finalDepth && a.finalScore === b.finalScore
            && a.finalStage === b.finalStage && a.mineralCount === b.mineralCount;
    if (!same) { diff++; details.push({ seed: seeds[i], a: a, b: b }); }
  }
  return { bot: botName, seeds: seeds.length, mismatches: diff, details: details };
}

/** 같은 수열을 다시 재생하면 같은 결과가 나오는가 (DoD-14의 로직 쪽 근거).
 *  입력 간격은 로직에 들어오지 않으므로, 수열만 같으면 결과가 같아야 한다. */
function replay(seed, cols) {
  var st = E.createGame({ seed: seed });
  for (var i = 0; i < cols.length && !st.over; i++) E.dig(st, cols[i]);
  return E.summary(st);
}

// ---------------------------------------------------------------- DoD 판정
function runAll(seeds) {
  seeds = seeds || SEEDS;
  var R = {
    random: playMany({ bot: 'random', seeds: seeds }),
    greedy: playMany({ bot: 'greedy', seeds: seeds }),
    planner: playMany({ bot: 'planner', seeds: seeds })
  };
  var all = R.random.runs.concat(R.greedy.runs, R.planner.runs);
  var candSum = all.reduce(function (a, r) { return a + r.candSum; }, 0);
  var moveSum = all.reduce(function (a, r) { return a + r.moves; }, 0);
  var grid = gridAudit(seeds, E.TUNING.DEPTH_HARD_CAP);
  var det = determinism(seeds, 'planner');
  var detR = determinism(seeds, 'random');
  var detG = determinism(seeds, 'greedy');

  var P = R.planner, G = R.greedy, Rn = R.random;
  var dod = [];
  function j(id, what, pass, got) { dod.push({ id: id, what: what, pass: pass, got: got }); }

  j('DoD-2', 'planner 깊이 중앙값 >= random x1.8',
    P.depthMedian >= Rn.depthMedian * 1.8,
    P.depthMedian + ' / ' + Rn.depthMedian + ' = x' + fx(P.depthMedian / Rn.depthMedian));
  j('DoD-3', 'planner 점수 중앙값 >= random x2.5',
    P.scoreMedian >= Rn.scoreMedian * 2.5,
    P.scoreMedian + ' / ' + Rn.scoreMedian + ' = x' + fx(P.scoreMedian / Rn.scoreMedian));
  j('DoD-4', 'planner 깊이 중앙값 >= greedy x1.15',
    P.depthMedian >= G.depthMedian * 1.15,
    P.depthMedian + ' / ' + G.depthMedian + ' = x' + fx(P.depthMedian / G.depthMedian));
  j('DoD-6', 'planner 깊이 중앙값 40~70, 전 시드 12~111',
    P.depthMedian >= 40 && P.depthMedian <= 70 && P.depthMin >= 12 && P.depthMax <= 111,
    '중앙값 ' + P.depthMedian + ', 범위 ' + P.depthMin + '~' + P.depthMax);
  j('DoD-7', 'planner 6단계 이상 >= 12판, 7단계 이상 >= 5판',
    P.stage6plus >= 12 && P.stage7plus >= 5,
    '6+ ' + P.stage6plus + '판, 7+ ' + P.stage7plus + '판 (9단계 ' + P.stage9 + '판)');
  j('DoD-8', '60판 모든 수에서 통행 가능 후보 >= 1, 종료 사유 전부 물',
    all.every(function (r) { return r.bad.noCandidate === 0; }) &&
    all.every(function (r) { return r.overReason === 'water'; }),
    '후보0 ' + all.reduce(function (a, r) { return a + r.bad.noCandidate; }, 0) + '건, ' +
    '종료사유 water ' + all.filter(function (r) { return r.overReason === 'water'; }).length +
    '/blocked ' + all.filter(function (r) { return r.overReason === 'blocked'; }).length +
    '/cap ' + all.filter(function (r) { return r.overReason === 'cap'; }).length);
  j('DoD-9', '수당 통행 가능 후보 평균 >= 2.2',
    candSum / moveSum >= 2.2,
    fx(candSum / moveSum, 3) + ' (최소 ' + Math.min.apply(null, all.map(function (r) { return r.candMin; })) + ')');
  j('DoD-10', '60판 전부 하드캡 미만 종료, forcedEnd 0, 깊이 매 수 +1',
    all.every(function (r) { return !r.forcedEnd && r.over && r.finalDepth < E.TUNING.DEPTH_HARD_CAP; }) &&
    all.every(function (r) { return r.bad.depthStep === 0; }),
    'forcedEnd ' + all.filter(function (r) { return r.forcedEnd; }).length +
    '건, 깊이증분 위반 ' + all.reduce(function (a, r) { return a + r.bad.depthStep; }, 0) +
    '건, 최대깊이 ' + Math.max.apply(null, all.map(function (r) { return r.finalDepth; })));
  j('DoD-11', '격자 무결성 (깊이 1~200, ' + seeds.length + '시드)',
    grid.badTotal === 0,
    JSON.stringify(grid.bad) + ' 암반비율 ' + grid.rockRate + '%');
  j('DoD-12', '상태 무결성 (물/저수량/양분/단계/점수)',
    all.every(function (r) { return r.badCount === 0; }),
    '위반 ' + all.reduce(function (a, r) { return a + r.badCount; }, 0) + '건');
  j('DoD-13', '같은 시드 2회 재생 결과 일치 (3봇)',
    det.mismatches === 0 && detR.mismatches === 0 && detG.mismatches === 0,
    'planner ' + det.mismatches + ' / greedy ' + detG.mismatches + ' / random ' + detR.mismatches + ' 불일치');

  return { seeds: seeds, bots: R, all: all, grid: grid, dod: dod };
}

// ---------------------------------------------------------------- CLI
function parseSeeds(arg) {
  var m = /^(\d+)-(\d+)$/.exec(arg || '');
  if (!m) return null;
  var out = [];
  for (var i = +m[1]; i <= +m[2]; i++) out.push(i);
  return out;
}

function pad(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }

function main(argv) {
  var seeds = parseSeeds(argv[argv.indexOf('--seeds') + 1]) || SEEDS;

  var ti = argv.indexOf('--trace');
  if (ti >= 0) {
    var sd = parseInt(argv[ti + 1], 10) || 1;
    var botName = argv[ti + 2] || 'planner';
    var r = playOne({ seed: sd, bot: botName });
    console.log('# 트레이스 ' + botName + ' seed=' + sd);
    console.log('depth col cell      cost  water->  cap nut stg score cand');
    r.trace.forEach(function (t) {
      console.log(pad(t.depth, 5) + pad(t.col, 4) + ' ' + (t.cellType + '        ').slice(0, 9) +
        pad(t.costPaid, 4) + pad(t.waterBefore + '->' + t.waterAfter, 9) +
        pad(t.cap, 5) + pad(t.nutrient, 4) + pad(t.stage, 4) + pad(t.score, 6) + pad(t.candidateCount, 5));
    });
    console.log(JSON.stringify({
      overReason: r.overReason, forcedEnd: r.forcedEnd, finalDepth: r.finalDepth,
      finalScore: r.finalScore, finalStage: r.finalStage, mineralCount: r.mineralCount
    }));
    return 0;
  }

  var res = runAll(seeds);
  console.log('# root-dig 시뮬레이션 — 시드 ' + seeds[0] + '~' + seeds[seeds.length - 1] +
              ' (' + seeds.length + '판 x 3봇)');
  console.log('');
  console.log('봇       깊이중앙 깊이평균 깊이범위    점수중앙 점수평균 단계중앙 6+  7+  후보평균 종료사유');
  ['random', 'greedy', 'planner'].forEach(function (b) {
    var r = res.bots[b];
    console.log(pad(b, 8) + pad(r.depthMedian, 9) + pad(r.depthMean, 9) +
      pad(r.depthMin + '~' + r.depthMax, 11) + pad(r.scoreMedian, 12) + pad(r.scoreMean, 9) +
      pad(r.stageMedian, 9) + pad(r.stage6plus, 4) + pad(r.stage7plus, 4) + pad(r.candAvg, 9) +
      '  water=' + r.waterEnd + ' blocked=' + r.blockedEnd + ' cap=' + r.capEnd);
  });
  console.log('');
  console.log('격자 감사: ' + JSON.stringify(res.grid.bad) +
              '  암반 ' + res.grid.rockRate + '%  칸분포(SOIL/CLAY/ROCK/WATER/NUTR/MIN) ' +
              res.grid.typeRate.join('/'));
  console.log('');
  var failed = 0;
  res.dod.forEach(function (d) {
    if (!d.pass) failed++;
    console.log((d.pass ? '  PASS  ' : '  FAIL  ') + pad(d.id, 7) + '  ' + d.what + '  ->  ' + d.got);
  });
  console.log('');
  console.log(failed === 0 ? '전부 통과 (' + res.dod.length + '항목)' : failed + '항목 실패');
  if (argv.indexOf('--json') >= 0) {
    console.log(JSON.stringify({
      bots: ['random', 'greedy', 'planner'].reduce(function (a, b) {
        var r = res.bots[b];
        a[b] = {
          depthMedian: r.depthMedian, depthMean: r.depthMean,
          depthMin: r.depthMin, depthMax: r.depthMax,
          scoreMedian: r.scoreMedian, scoreMean: r.scoreMean,
          stageMedian: r.stageMedian, stage6plus: r.stage6plus, stage7plus: r.stage7plus,
          candAvg: r.candAvg, depths: r.runs.map(function (x) { return x.finalDepth; }),
          scores: r.runs.map(function (x) { return x.finalScore; }),
          stages: r.runs.map(function (x) { return x.finalStage; })
        };
        return a;
      }, {}),
      grid: res.grid,
      dod: res.dod
    }, null, 1));
  }
  return failed === 0 ? 0 : 1;
}

if (require.main === module) {
  process.exitCode = main(process.argv.slice(2));
}

module.exports = {
  playOne: playOne, playMany: playMany, gridAudit: gridAudit,
  determinism: determinism, replay: replay, runAll: runAll,
  median: median, mean: mean, SEEDS: SEEDS
};
