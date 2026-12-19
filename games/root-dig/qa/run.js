/* root-dig 엔진 측정 러너 — QA가 직접 쓴다 (AGREEMENTS B-1).
 *
 * src/test/bots.js 와 src/test/sim.js 를 **불러오지 않는다.** 엔지니어가 쓴 봇의 버그가
 * 측정에 섞이면 안 되기 때문이다. 봇 3종(random/greedy/planner)을 design.md "봇 정의"만
 * 읽고 여기서 다시 구현했고, 엔진은 `src/engine.js`의 공개 API만 쓴다.
 *
 * planner는 설계가 말하는 DP(상태 (행,열), 값 = 최대 남은 물) 대신 **선견 6행 전수 열거**로
 * 구현했다. 분기 폭이 3이고 깊이가 6이라 경로가 최대 3^6=729개뿐이고, 전수 열거는 설계의
 * 목적함수(6행 뒤 남은 물 최대화)와 타이브레이크 5단계를 근사 없이 그대로 적용할 수 있다.
 * 도미넌스 가지치기가 타이브레이크를 왜곡할 여지를 없애려는 선택이다.
 *
 *   node games/root-dig/qa/run.js
 *   node games/root-dig/qa/run.js --seeds 1-50
 */
'use strict';

var path = require('path');
var E = require(path.join(__dirname, '..', 'src', 'engine.js'));
var T = E.TUNING;
var C = E.CELL;

// ---------------------------------------------------------------- 인자
var argv = process.argv.slice(2);
var SEEDS = (function () {
  var i = argv.indexOf('--seeds');
  var a = 1, b = 20;
  if (i >= 0 && argv[i + 1]) {
    var m = /^(\d+)-(\d+)$/.exec(argv[i + 1]);
    if (m) { a = +m[1]; b = +m[2]; }
  }
  var out = [];
  for (var s = a; s <= b; s++) out.push(s);
  return out;
})();

// ---------------------------------------------------------------- 보조
/** 봇 전용 난수. 맵 생성 스트림과 분리한다 (design.md "봇 정의"). */
function botRng(seed, salt) {
  var a = ((seed >>> 0) ^ (salt >>> 0) ^ 0x5BF03635) >>> 0 || 1;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    var t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function median(arr) {
  var s = arr.slice().sort(function (x, y) { return x - y; });
  var n = s.length;
  if (!n) return NaN;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2;
}
function mean(arr) { return arr.reduce(function (a, b) { return a + b; }, 0) / arr.length; }
function minOf(a) { return a.reduce(function (m, v) { return v < m ? v : m; }, Infinity); }
function maxOf(a) { return a.reduce(function (m, v) { return v > m ? v : m; }, -Infinity); }
function fx(n, k) { return (Math.round(n * Math.pow(10, k)) / Math.pow(10, k)).toFixed(k); }
function pad(s, n) { s = String(s); while (s.length < n) s += ' '; return s; }
function lpad(s, n) { s = String(s); while (s.length < n) s = ' ' + s; return s; }

// ---------------------------------------------------------------- 봇 3종
// random — 둘 수 있는 수 중 균등 무작위
function botRandom(st, rng) {
  var ms = E.legalMoves(st);
  if (!ms.length) return null;
  return ms[Math.min(ms.length - 1, Math.floor(rng() * ms.length))].col;
}

// greedy — 1행만 본다. WATER > NUTRIENT > MINERAL > SOIL > CLAY, 동점이면 ↓ 다음 ↙
var GREEDY_RANK = {};
GREEDY_RANK[C.WATER] = 0; GREEDY_RANK[C.NUTRIENT] = 1; GREEDY_RANK[C.MINERAL] = 2;
GREEDY_RANK[C.SOIL] = 3; GREEDY_RANK[C.CLAY] = 4;
function dirRank(dir) { return dir === 0 ? 0 : dir === -1 ? 1 : 2; }   // ↓ ↙ ↘
function botGreedy(st) {
  var ms = E.legalMoves(st);
  if (!ms.length) return null;
  var best = null;
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    if (!best
      || GREEDY_RANK[m.cell] < GREEDY_RANK[best.cell]
      || (GREEDY_RANK[m.cell] === GREEDY_RANK[best.cell] && dirRank(m.dir) < dirRank(best.dir))) best = m;
  }
  return best.col;
}

// planner — 선견 6행 전수 열거. 목적함수 = 6행 뒤 남은 물, 타이브레이크는 설계 5단계.
function plannerEval(st, L) {
  var cfg = st.cfg, W = cfg.GRID_W;
  var rowCache = {};
  function row(d) { return rowCache[d] || (rowCache[d] = E.rowAt(st, d)); }
  function costAt(d, cell) { return E.costOf(cfg, d, cell); }
  function nutAt(d) { return E.layerAt(cfg, d).nutrient; }

  // s = {d, c, water, cap, nut, steps}
  // 반환: 이 상태에서 L-steps 더 간 최선 결과 {steps, water, nut}
  function best(s) {
    if (s.steps >= L) return { steps: s.steps, water: s.water, nut: s.nut, alive: true };
    var d = s.d + 1, out = null;
    for (var k = -1; k <= 1; k++) {
      var c = s.c + k;
      if (c < 0 || c >= W) continue;
      var cell = row(d)[c];
      if (cell === C.ROCK) continue;
      var cost = costAt(d, cell);
      if (cost > s.water) continue;
      var w = s.water - cost, cap = s.cap, nut = s.nut;
      if (cell === C.WATER) w = Math.min(cap, w + cfg.WATER_GAIN);
      else if (cell === C.NUTRIENT) nut += nutAt(d);
      else if (cell === C.MINERAL) cap = Math.min(cfg.WATER_CAP_MAX, cap + cfg.MINERAL_CAP_GAIN);
      var r = best({ d: d, c: c, water: w, cap: cap, nut: nut, steps: s.steps + 1 });
      if (!out || better(r, out)) out = r;
    }
    if (!out) return { steps: s.steps, water: s.water, nut: s.nut, alive: false };  // 말라 죽음
    return out;
  }
  // 설계 비교 순서: 1) 살아서 L행 2) 더 깊이 3) 물 많이 4) 양분 많이  (5=가운데는 호출부에서)
  function better(a, b) {
    if (a.alive !== b.alive) return a.alive;
    if (a.steps !== b.steps) return a.steps > b.steps;
    if (a.water !== b.water) return a.water > b.water;
    return a.nut > b.nut;
  }
  return { best: best, better: better };
}

function botPlanner(st) {
  var ms = E.legalMoves(st);
  if (!ms.length) return null;
  if (ms.length === 1) return ms[0].col;
  var cfg = st.cfg;
  var L = cfg.PLANNER_LOOKAHEAD;
  var ev = plannerEval(st, L);
  var bestMove = null, bestRes = null;
  for (var i = 0; i < ms.length; i++) {
    var m = ms[i];
    var w = st.water - m.cost, cap = st.cap, nut = 0;
    if (m.cell === C.WATER) w = Math.min(cap, w + cfg.WATER_GAIN);
    else if (m.cell === C.NUTRIENT) nut += E.layerAt(cfg, m.depth).nutrient;
    else if (m.cell === C.MINERAL) cap = Math.min(cfg.WATER_CAP_MAX, cap + cfg.MINERAL_CAP_GAIN);
    var r = ev.best({ d: m.depth, c: m.col, water: w, cap: cap, nut: nut, steps: 1 });
    var win = !bestRes || ev.better(r, bestRes);
    // 5) 전부 동률이면 가운데(↓) → 왼쪽(↙) → 오른쪽(↘)
    if (!win && bestRes && !ev.better(bestRes, r) && dirRank(m.dir) < dirRank(bestMove.dir)) win = true;
    if (win) { bestRes = r; bestMove = m; }
  }
  return bestMove.col;
}

var BOTS = {
  random: function (st, rng) { return botRandom(st, rng); },
  greedy: function (st) { return botGreedy(st); },
  planner: function (st) { return botPlanner(st); }
};

// ---------------------------------------------------------------- 한 판
function playOne(botName, seed, botSalt) {
  var st = E.createGame({ seed: seed });
  var rng = botRng(seed, botSalt === undefined ? 0x1234 : botSalt);
  var bot = BOTS[botName];
  var rec = {
    seed: seed, bot: botName, moves: [], candCounts: [], legalCounts: [],
    violations: [], depths: [], blockedMove: false
  };
  var prevDepth = 0, prevNut = 0, prevStage = 1, guard = 0;

  while (!st.over) {
    if (++guard > T.DEPTH_HARD_CAP + 50) { rec.violations.push('무한 루프 가드 발동'); break; }
    var ps = E.passableCandidates(st);
    var lm = E.legalMoves(st);
    rec.candCounts.push(ps.length);
    rec.legalCounts.push(lm.length);
    if (ps.length === 0) rec.blockedMove = true;              // DoD-8
    var col = bot(st, rng);
    if (col === null) { rec.violations.push('봇이 둘 수 없는데 over가 아님 (depth ' + st.depth + ')'); break; }
    var okBefore = { water: st.water, cap: st.cap, nut: st.nutrient, stage: st.stage };
    var ok = E.dig(st, col);
    if (!ok) { rec.violations.push('legal 후보인데 dig 거부 (depth ' + st.depth + ', col ' + col + ')'); break; }

    // --- DoD-10 깊이 단조 +1
    if (st.depth !== prevDepth + 1) rec.violations.push('깊이가 +1이 아님: ' + prevDepth + ' -> ' + st.depth);
    prevDepth = st.depth;
    rec.depths.push(st.depth);

    // --- DoD-12 상태 무결성
    if (!(st.water >= 0 && st.water <= st.cap)) rec.violations.push('물 범위 위반: ' + st.water + '/' + st.cap);
    if (!(st.cap >= T.WATER_CAP_BASE && st.cap <= T.WATER_CAP_MAX)) rec.violations.push('저수량 범위 위반: ' + st.cap);
    if (st.nutrient < prevNut) rec.violations.push('양분 감소: ' + prevNut + ' -> ' + st.nutrient);
    if (st.nutrient < 0) rec.violations.push('양분 음수');
    prevNut = st.nutrient;
    if (st.stage < prevStage) rec.violations.push('단계 감소: ' + prevStage + ' -> ' + st.stage);
    if (!(st.stage >= 1 && st.stage <= 9)) rec.violations.push('단계 범위 위반: ' + st.stage);
    prevStage = st.stage;
    if (!(typeof st.score === 'number' && isFinite(st.score) && st.score >= 0 && st.score % 1 === 0)) {
      rec.violations.push('점수 이상: ' + st.score);
    }
    // --- 점수 공식 R-8 재계산 (엔진 값과 대조)
    var want = st.depth * T.SCORE.DEPTH + st.nutrient * T.SCORE.NUTRIENT
             + st.minerals * T.SCORE.MINERAL + Math.pow(st.stage - 1, 2) * T.SCORE.STAGE_SQ;
    if (want !== st.score) rec.violations.push('점수 불일치 기대 ' + want + ' 실제 ' + st.score);
    // --- 단계 사다리 재계산
    var wantStage = 1;
    for (var si = 0; si < T.STAGES.length; si++) if (st.nutrient >= T.STAGES[si].need) wantStage = si + 1;
    if (wantStage !== st.stage) rec.violations.push('단계 불일치 기대 ' + wantStage + ' 실제 ' + st.stage);
    void okBefore;
    rec.moves.push(col);
  }

  rec.summary = E.summary(st);
  rec.finalDepth = st.depth;
  rec.finalScore = st.score;
  rec.finalStage = st.stage;
  rec.nutrient = st.nutrient;
  rec.minerals = st.minerals;
  rec.overReason = st.overReason;
  rec.forcedEnd = st.forcedEnd;
  rec.wasted = st.wasted;
  // 종료 시점에 정말 둘 수 없는가 (R-9)
  rec.endLegal = E.legalMoves(st).length;
  rec.endPassable = E.passableCandidates(st).length;
  return rec;
}

// ---------------------------------------------------------------- 검사 틀
var results = [];
function check(id, desc, fn) {
  var pass = false, note = '';
  try { var r = fn(); pass = (r === true); note = (r === true) ? '' : String(r); }
  catch (e) { pass = false; note = '예외: ' + (e && e.stack ? e.stack.split('\n')[0] : e); }
  results.push({ id: id, desc: desc, pass: pass, note: note });
  console.log('  ' + (pass ? 'PASS' : 'FAIL') + '  ' + pad(id, 8) + ' ' + desc + (note ? '\n        ' + note : ''));
  return pass;
}
function info(s) { console.log('        ' + s); }

// ---------------------------------------------------------------- 실행
console.log('root-dig QA 러너 (QA 자작, src/test/* 미사용) — 시드 ' + SEEDS[0] + '~' + SEEDS[SEEDS.length - 1]);
console.log('node ' + process.version + '\n');

var games = { random: [], greedy: [], planner: [] };
['random', 'greedy', 'planner'].forEach(function (b) {
  SEEDS.forEach(function (s) { games[b].push(playOne(b, s)); });
});

var stats = {};
['random', 'greedy', 'planner'].forEach(function (b) {
  var g = games[b];
  var depths = g.map(function (x) { return x.finalDepth; });
  var scores = g.map(function (x) { return x.finalScore; });
  var stages = g.map(function (x) { return x.finalStage; });
  var cands = [];
  g.forEach(function (x) { cands = cands.concat(x.candCounts); });
  stats[b] = {
    depths: depths, scores: scores, stages: stages,
    dMed: median(depths), dMin: minOf(depths), dMax: maxOf(depths),
    sMed: median(scores), sMin: minOf(scores), sMax: maxOf(scores),
    stMed: median(stages),
    st6: stages.filter(function (v) { return v >= 6; }).length,
    st7: stages.filter(function (v) { return v >= 7; }).length,
    st9: stages.filter(function (v) { return v >= 9; }).length,
    candAvg: mean(cands), candMoves: cands.length,
    nutMed: median(g.map(function (x) { return x.nutrient; })),
    minMed: median(g.map(function (x) { return x.minerals; }))
  };
});

console.log('== 측정 원표 (' + SEEDS.length + '시드) ==');
console.log('  ' + pad('봇', 9) + lpad('깊이중앙', 9) + lpad('깊이최소', 9) + lpad('깊이최대', 9)
  + lpad('점수중앙', 9) + lpad('단계중앙', 9) + lpad('6+', 5) + lpad('7+', 5) + lpad('후보평균', 10) + lpad('수', 7));
['random', 'greedy', 'planner'].forEach(function (b) {
  var s = stats[b];
  console.log('  ' + pad(b, 9) + lpad(s.dMed, 9) + lpad(s.dMin, 9) + lpad(s.dMax, 9)
    + lpad(s.sMed, 9) + lpad(s.stMed, 9) + lpad(s.st6, 5) + lpad(s.st7, 5)
    + lpad(fx(s.candAvg, 3), 10) + lpad(s.candMoves, 7));
});
console.log('');
['random', 'greedy', 'planner'].forEach(function (b) {
  console.log('  ' + pad(b, 8) + ' 깊이열: ' + stats[b].depths.join(','));
  console.log('  ' + pad('', 8) + ' 점수열: ' + stats[b].scores.join(','));
  console.log('  ' + pad('', 8) + ' 단계열: ' + stats[b].stages.join(','));
});
console.log('');

// ---------------------------------------------------------------- DoD 판정
console.log('== DoD 판정 (엔진 측정분) ==');

check('DoD-2', 'planner 깊이 중앙값 >= random x 1.8', function () {
  var r = stats.planner.dMed / stats.random.dMed;
  info('planner ' + stats.planner.dMed + ' / random ' + stats.random.dMed + ' = ' + fx(r, 3) + '배 (기준 1.8)');
  return r >= 1.8 ? true : fx(r, 3) + '배로 기준 미달';
});

check('DoD-3', 'planner 점수 중앙값 >= random x 2.5', function () {
  var r = stats.planner.sMed / stats.random.sMed;
  info('planner ' + stats.planner.sMed + ' / random ' + stats.random.sMed + ' = ' + fx(r, 3) + '배 (기준 2.5)');
  return r >= 2.5 ? true : fx(r, 3) + '배로 기준 미달';
});

check('DoD-4', 'planner 깊이 중앙값 >= greedy x 1.15', function () {
  var r = stats.planner.dMed / stats.greedy.dMed;
  info('planner ' + stats.planner.dMed + ' / greedy ' + stats.greedy.dMed + ' = ' + fx(r, 3) + '배 (기준 1.15)');
  return r >= 1.15 ? true : fx(r, 3) + '배로 기준 미달';
});

check('DoD-6', 'planner 깊이 중앙값 40~70, 전 시드 깊이 12~111', function () {
  var s = stats.planner;
  var bad = s.depths.filter(function (d) { return d < 12 || d > 111; });
  info('중앙값 ' + s.dMed + ' (기준 40~70), 범위 ' + s.dMin + '~' + s.dMax);
  if (s.dMed < 40 || s.dMed > 70) return '중앙값 ' + s.dMed + '이 40~70 밖';
  if (bad.length) return '깊이 12~111 밖: ' + bad.join(',');
  return true;
});

check('DoD-7', 'planner 20판 중 6단계+ 12판 이상, 7단계+ 5판 이상', function () {
  var s = stats.planner;
  info('6단계+ ' + s.st6 + '판 / ' + SEEDS.length + ' (기준 12), 7단계+ ' + s.st7 + '판 (기준 5), 9단계 ' + s.st9 + '판');
  if (SEEDS.length !== 20) return '시드 수가 20이 아님(' + SEEDS.length + ') — 기준 적용 불가';
  if (s.st6 < 12) return '6단계+ ' + s.st6 + '판 (기준 12)';
  if (s.st7 < 5) return '7단계+ ' + s.st7 + '판 (기준 5)';
  return true;
});

check('DoD-8', '60판 모든 수에서 통행가능 후보 1개 이상, blocked 종료 0건', function () {
  var blockedMoves = 0, blockedEnds = [], reasons = {};
  ['random', 'greedy', 'planner'].forEach(function (b) {
    games[b].forEach(function (g) {
      if (g.blockedMove) blockedMoves++;
      reasons[g.overReason] = (reasons[g.overReason] || 0) + 1;
      if (g.overReason !== 'water') blockedEnds.push(b + '/seed' + g.seed + ':' + g.overReason);
      if (g.endPassable === 0) blockedEnds.push(b + '/seed' + g.seed + ': 종료시 통행가능 후보 0');
    });
  });
  info('종료 사유 분포: ' + JSON.stringify(reasons) + ' / 수 중 후보0 발생 판 ' + blockedMoves + '건');
  if (blockedMoves) return '통행 가능 후보가 0인 수가 있는 판 ' + blockedMoves + '건';
  if (blockedEnds.length) return blockedEnds.join(' | ');
  return true;
});

check('DoD-9', '60판 전체 수당 통행가능 후보 평균 >= 2.2', function () {
  var all = [];
  ['random', 'greedy', 'planner'].forEach(function (b) {
    games[b].forEach(function (g) { all = all.concat(g.candCounts); });
  });
  var m = mean(all);
  info('전체 ' + all.length + '수, 평균 ' + fx(m, 4) + ' (봇별 ' +
    ['random', 'greedy', 'planner'].map(function (b) { return b + ' ' + fx(stats[b].candAvg, 3); }).join(', ') + ')');
  return m >= 2.2 ? true : '평균 ' + fx(m, 4);
});

check('DoD-10', '60판 모두 DEPTH_HARD_CAP 전 종료, forcedEnd 0, 깊이 단조 +1', function () {
  var bad = [];
  ['random', 'greedy', 'planner'].forEach(function (b) {
    games[b].forEach(function (g) {
      if (g.forcedEnd) bad.push(b + '/seed' + g.seed + ' forcedEnd');
      if (g.finalDepth >= T.DEPTH_HARD_CAP) bad.push(b + '/seed' + g.seed + ' 하드캡 도달');
      g.violations.filter(function (v) { return /깊이/.test(v); })
        .forEach(function (v) { bad.push(b + '/seed' + g.seed + ' ' + v); });
    });
  });
  info('최대 도달 깊이 ' + maxOf(['random', 'greedy', 'planner'].map(function (b) { return stats[b].dMax; }))
    + ' / 하드캡 ' + T.DEPTH_HARD_CAP);
  return bad.length ? bad.slice(0, 5).join(' | ') : true;
});

check('DoD-11', '격자 무결성: 깊이 1~200, 20시드 — 9칸/정의된 종류/암반<=5/막힘방지 불변식', function () {
  var bad = [], rows = 0;
  SEEDS.forEach(function (seed) {
    var src = E.makeRowSource(seed, T);
    var prev = src.get(0);
    for (var d = 1; d <= 200; d++) {
      var row = src.get(d);
      rows++;
      if (row.length !== T.GRID_W) bad.push('seed' + seed + ' d' + d + ' 칸수 ' + row.length);
      var rocks = 0;
      for (var c = 0; c < row.length; c++) {
        if (!(row[c] >= 0 && row[c] <= 5 && row[c] % 1 === 0)) bad.push('seed' + seed + ' d' + d + ' c' + c + ' 미정의 ' + row[c]);
        if (row[c] === C.ROCK) rocks++;
      }
      if (rocks > T.MAX_ROCK_PER_ROW) bad.push('seed' + seed + ' d' + d + ' 암반 ' + rocks);
      for (c = 0; c < prev.length; c++) {
        if (prev[c] === C.ROCK) continue;
        var open = false;
        for (var k = -1; k <= 1; k++) {
          var cc = c + k;
          if (cc < 0 || cc >= T.GRID_W) continue;
          if (row[cc] !== C.ROCK) { open = true; break; }
        }
        if (!open) bad.push('seed' + seed + ' d' + d + ' c' + c + ' 막힘');
      }
      prev = row;
    }
  });
  info('검사한 행 ' + rows + '개 (' + SEEDS.length + '시드 x 200행), 위반 ' + bad.length + '건');
  return bad.length ? bad.slice(0, 5).join(' | ') : true;
});

check('DoD-11b', '행 생성이 (시드, 깊이)만의 함수다 — 접근 순서를 바꿔도 같은 행', function () {
  var bad = [];
  SEEDS.forEach(function (seed) {
    var a = E.makeRowSource(seed, T);
    var b = E.makeRowSource(seed, T);
    // a는 1..120 순서대로, b는 120에서 거꾸로(=게임 중 늦게 접근) 당겨 쓴다
    var fwd = [], back = [];
    for (var d = 1; d <= 120; d++) fwd.push(a.get(d).join(''));
    for (d = 120; d >= 1; d--) back[d] = b.get(d).join('');
    for (d = 1; d <= 120; d++) if (fwd[d - 1] !== back[d]) bad.push('seed' + seed + ' d' + d);
  });
  info('20시드 x 120행 대조, 불일치 ' + bad.length + '건');
  return bad.length ? bad.slice(0, 5).join(' | ') : true;
});

check('DoD-12', '60판 상태 무결성 (물/저수량/양분/단계/점수) 위반 0', function () {
  var bad = [];
  ['random', 'greedy', 'planner'].forEach(function (b) {
    games[b].forEach(function (g) {
      g.violations.forEach(function (v) { bad.push(b + '/seed' + g.seed + ': ' + v); });
    });
  });
  info('누적 수 ' + ['random', 'greedy', 'planner'].reduce(function (a, b) { return a + stats[b].candMoves; }, 0)
    + '수 전수 검사 (점수 공식·단계 사다리 재계산 대조 포함), 위반 ' + bad.length + '건');
  return bad.length ? bad.slice(0, 6).join(' | ') : true;
});

check('DoD-13', '같은 시드 같은 봇 2회 → 깊이/점수/단계 완전 일치', function () {
  var bad = [];
  ['random', 'greedy', 'planner'].forEach(function (b) {
    SEEDS.forEach(function (s) {
      var a = playOne(b, s), c = playOne(b, s);
      if (a.finalDepth !== c.finalDepth || a.finalScore !== c.finalScore || a.finalStage !== c.finalStage
        || a.moves.join(',') !== c.moves.join(',')) {
        bad.push(b + '/seed' + s + ' ' + a.finalDepth + '/' + a.finalScore + '/' + a.finalStage
          + ' vs ' + c.finalDepth + '/' + c.finalScore + '/' + c.finalStage);
      }
    });
  });
  info('3봇 x ' + SEEDS.length + '시드 x 2회 = ' + (SEEDS.length * 6) + '판 재생, 불일치 ' + bad.length + '건 (수열까지 대조)');
  return bad.length ? bad.slice(0, 5).join(' | ') : true;
});

check('DoD-14a', '로직: step(dt)을 아무리 끼워 넣어도 같은 수열 → 같은 결과 (엔진 측)', function () {
  var bad = [];
  SEEDS.forEach(function (s) {
    var ref = playOne('planner', s);
    // 같은 수열을 (a) step 없이 (b) 수마다 3초어치 step을 넣어 재생
    function replay(gapSec) {
      var st = E.createGame({ seed: s });
      for (var i = 0; i < ref.moves.length; i++) {
        if (gapSec) for (var k = 0; k < Math.round(gapSec * 60); k++) E.step(st, 1 / 60);
        if (!E.dig(st, ref.moves[i])) return { err: '수 ' + i + ' 거부' };
      }
      return { depth: st.depth, score: st.score, stage: st.stage, water: st.water, over: st.over };
    }
    var a = replay(0), b = replay(3);
    if (JSON.stringify(a) !== JSON.stringify(b)) bad.push('seed' + s + ' ' + JSON.stringify(a) + ' vs ' + JSON.stringify(b));
  });
  info('20시드 planner 수열을 연타(step 0) / 수당 3초(step 180프레임)로 재생, 불일치 ' + bad.length + '건');
  return bad.length ? bad.join(' | ') : true;
});

check('A-7', '엔진에 시간 의존 분기가 없다 (Date/performance/타이머 미사용)', function () {
  var fs = require('fs');
  var src = fs.readFileSync(path.join(__dirname, '..', 'src', 'engine.js'), 'utf8');
  var hits = [];
  [/Date\.now/, /performance\./, /setTimeout/, /setInterval/, /requestAnimationFrame/, /Math\.random/]
    .forEach(function (re) { if (re.test(src)) hits.push(String(re)); });
  info('engine.js 금지 토큰 검색: ' + (hits.length ? hits.join(',') : '없음') + ' / st.t는 step()으로만 증가하고 분기에 쓰이지 않음');
  return hits.length ? '발견: ' + hits.join(',') : true;
});

// ---------------------------------------------------------------- 추가 관측
console.log('\n== 추가 관측 (판정 외) ==');

// E-5 / E-2: 비후보·암반·잠긴 칸 탭이 상태를 바꾸지 않는가
(function () {
  var changed = 0, tried = 0;
  SEEDS.forEach(function (s) {
    var st = E.createGame({ seed: s });
    for (var i = 0; i < 25 && !st.over; i++) {
      var snap = JSON.stringify([st.depth, st.col, st.water, st.cap, st.nutrient, st.stage, st.score, st.minerals]);
      // 후보가 아닌 열 전부 + 암반/잠긴 후보 열을 눌러 본다
      var cs = E.candidates(st);
      var cols = [];
      for (var c = 0; c < T.GRID_W; c++) cols.push(c);
      cols.forEach(function (c) {
        var k = null;
        for (var j = 0; j < cs.length; j++) if (cs[j].col === c) k = cs[j];
        if (k && k.legal) return;            // 합법 수는 건드리지 않는다
        tried++;
        E.dig(st, c);
        if (JSON.stringify([st.depth, st.col, st.water, st.cap, st.nutrient, st.stage, st.score, st.minerals]) !== snap) changed++;
      });
      var lm = E.legalMoves(st);
      if (!lm.length) break;
      E.dig(st, lm[0].col);
    }
  });
  console.log('  E-5/E-2 비합법 탭 ' + tried + '회 시도 → 상태 변화 ' + changed + '회 (0이어야 한다)');
})();

// E-4: 넘침 발생 여부
(function () {
  var w = games.planner.filter(function (g) { return g.wasted > 0; }).length;
  console.log('  E-4 넘침(저수량 초과 폐기)이 일어난 planner 판: ' + w + '/' + SEEDS.length
    + ', 총 폐기량 중앙값 ' + median(games.planner.map(function (g) { return g.wasted; })));
})();

// random 봇 난수 스트림 민감도 (내 측정이 봇 난수 선택에 얼마나 흔들리는가)
(function () {
  var meds = [];
  for (var salt = 0; salt < 5; salt++) {
    var ds = SEEDS.map(function (s) { return playOne('random', s, 0x1000 + salt * 7919).finalDepth; });
    meds.push(median(ds));
  }
  console.log('  random 봇 난수 스트림 5종의 깊이 중앙값: ' + meds.join(', ')
    + ' → DoD-2 배수 범위 ' + meds.map(function (m) { return fx(stats.planner.dMed / m, 2); }).join(', '));
})();

// 성취 분포
(function () {
  var hist = {};
  games.planner.forEach(function (g) { hist[g.finalStage] = (hist[g.finalStage] || 0) + 1; });
  console.log('  planner 최종 단계 분포: ' + Object.keys(hist).sort().map(function (k) {
    return k + '(' + E.STAGE_NAMES[k] + ')x' + hist[k];
  }).join(', '));
  console.log('  planner 양분 중앙 ' + stats.planner.nutMed + ', 광물 중앙 ' + stats.planner.minMed);
})();

// 한 판 길이 추정 (D-005: 40~120초)
(function () {
  ['random', 'greedy', 'planner'].forEach(function (b) {
    var d = stats[b].dMed;
    console.log('  ' + pad(b, 8) + ' 수 중앙값 ' + d + ' → 수당 1.2s: ' + fx(d * 1.2, 0) + 's / 2.0s: ' + fx(d * 2.0, 0) + 's');
  });
})();

// 설계 "측정값" 표와의 대조
(function () {
  console.log('\n  [엔지니어 README 기준값(20시드)과 대조]');
  var ref = { random: { d: 19.5, s: 308, st6: 0, st7: 0 }, greedy: { d: 27.5, s: 843, st6: 1, st7: 0 }, planner: { d: 41, s: 1324, st6: 12, st7: 6 } };
  ['random', 'greedy', 'planner'].forEach(function (b) {
    var s = stats[b], r = ref[b];
    console.log('  ' + pad(b, 8) + ' 깊이중앙 QA ' + s.dMed + ' vs 엔지니어 ' + r.d
      + ' | 점수중앙 QA ' + s.sMed + ' vs ' + r.s
      + ' | 6+ ' + s.st6 + ' vs ' + r.st6 + ' | 7+ ' + s.st7 + ' vs ' + r.st7);
  });
})();

// ---------------------------------------------------------------- 요약
var fails = results.filter(function (r) { return !r.pass; });
console.log('\n== 요약 ==');
console.log('  ' + results.length + '항목 중 PASS ' + (results.length - fails.length) + ' / FAIL ' + fails.length);
fails.forEach(function (f) { console.log('  FAIL ' + f.id + ' — ' + f.desc + ' :: ' + f.note); });
process.exit(fails.length ? 1 : 0);
