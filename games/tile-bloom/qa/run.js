/* tile-bloom QA 러너 — QA가 직접 쓴다 (AGREEMENTS B-1).
 * src/test/sim.js, src/test/bots.js를 쓰지 않는다. engine.js만 직접 불러 측정한다.
 * (engineer 봇과의 교차 확인이 필요한 항목만 별도 플래그로 비교한다.)
 *
 *   node games/tile-bloom/qa/run.js            전체
 *   node games/tile-bloom/qa/run.js --json     기계 판독용 출력 추가
 */
'use strict';

var path = require('path');
var E = require(path.join(__dirname, '..', 'src', 'engine.js'));

// ---------------------------------------------------------------- 유틸
// QA 전용 PRNG (xorshift32). 엔진 PRNG와 독립. 같은 시드는 같은 결과 (D-4).
function qaRng(seed) {
  var x = (seed >>> 0) || 0x2545f491;
  return function () {
    x ^= x << 13; x >>>= 0;
    x ^= x >>> 17;
    x ^= x << 5;  x >>>= 0;
    return x / 4294967296;
  };
}
function median(a) {
  var s = a.slice().sort(function (p, q) { return p - q; });
  var m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function mean(a) { return a.reduce(function (p, q) { return p + q; }, 0) / a.length; }
function fx(n, d) { return Number(n.toFixed(d === undefined ? 2 : d)); }

// ---------------------------------------------------------------- QA 봇
// 전부 QA가 직접 작성했다. 구현의 bots.js를 import하지 않는다.

/** 무작위: 놓을 수 있는 열 중 아무 곳. 실력의 하한. */
function botRandom(rng) {
  return function (st) {
    var ok = [];
    for (var c = 0; c < st.cfg.COLS; c++) if (E.canDrop(st, c)) ok.push(c);
    if (!ok.length) return -1;
    return ok[Math.min(ok.length - 1, Math.floor(rng() * ok.length))];
  };
}

/** 항상 0열. 가장 나쁜 수. */
function botStacker() { return function () { return 0; }; }

/** 1수 앞만 본다. QA가 직접 세운 평가식 (구현 가중치와 다름).
 *  사람이 화면에서 볼 수 있는 정보(previewDrop)만 쓴다. */
function botGreedyQA() {
  return function (st) {
    var bestC = -1, bestV = -Infinity;
    for (var c = 0; c < st.cfg.COLS; c++) {
      var pv = E.previewDrop(st, c);
      if (!pv) continue;
      var v = pv.score                                   // 이 수로 실제로 버는 점수
            + (pv.chain > 1 ? 250 * (pv.chain - 1) : 0)  // 연쇄는 따로 가산
            + (pv.maxStage > st.maxStage ? 700 : 0)      // 새 단계 도달 보너스
            - 30 * pv.filled;                            // 판을 덜 채우는 수 선호
      if (v > bestV) { bestV = v; bestC = c; }
    }
    return bestC;
  };
}

/** 점수만 보는 더 단순한 1수 앞 봇 (평가식 민감도 확인용). */
function botGreedyPlain() {
  return function (st) {
    var bestC = -1, bestV = -Infinity;
    for (var c = 0; c < st.cfg.COLS; c++) {
      var pv = E.previewDrop(st, c);
      if (!pv) continue;
      var v = pv.score - 10 * pv.filled;
      if (v > bestV) { bestV = v; bestC = c; }
    }
    return bestC;
  };
}

// 교차 확인용으로만 쓰는 구현 측 봇 (DoD 판정 수치는 QA 봇으로 낸다)
var implBots = null;
try { implBots = require(path.join(__dirname, '..', 'src', 'test', 'bots.js')); } catch (e) { implBots = null; }

// ---------------------------------------------------------------- 무결성
/** 격자 값 검사: 정수, 0..MAX_STAGE */
function gridViolations(st) {
  var bad = [];
  for (var i = 0; i < st.grid.length; i++) {
    var v = st.grid[i];
    if (typeof v !== 'number' || !isFinite(v) || v !== Math.floor(v) || v < 0 || v > st.cfg.MAX_STAGE) {
      bad.push({ idx: i, v: v });
    }
  }
  return bad;
}
/** 떠 있는 타일(아래가 빈 칸) 검사 — 중력 불변식 */
function floatingTiles(st) {
  var cfg = st.cfg, bad = 0;
  for (var c = 0; c < cfg.COLS; c++) {
    var sawEmpty = false;
    for (var r = 0; r < cfg.ROWS; r++) {
      var v = st.grid[r * cfg.COLS + c];
      if (v === 0) sawEmpty = true;
      else if (sawEmpty) bad++;
    }
  }
  return bad;
}
/** 합쳐져야 하는데 남아 있는 덩어리(>=MERGE_MIN) 검사 — resolve 완결성 */
function unresolvedGroups(st) {
  var cfg = st.cfg, seen = {}, n = 0;
  for (var i = 0; i < st.grid.length; i++) {
    if (st.grid[i] === 0 || seen[i]) continue;
    var stack = [i], size = 0;
    seen[i] = 1;
    while (stack.length) {
      var j = stack.pop(); size++;
      var r = (j / cfg.COLS) | 0, c = j % cfg.COLS, nb = [];
      if (r > 0) nb.push(j - cfg.COLS);
      if (r < cfg.ROWS - 1) nb.push(j + cfg.COLS);
      if (c > 0) nb.push(j - 1);
      if (c < cfg.COLS - 1) nb.push(j + 1);
      for (var k = 0; k < nb.length; k++) {
        if (!seen[nb[k]] && st.grid[nb[k]] === st.grid[i]) { seen[nb[k]] = 1; stack.push(nb[k]); }
      }
    }
    if (size >= cfg.MERGE_MIN) n++;
  }
  return n;
}

// ---------------------------------------------------------------- 한 판
var HARD_DROP_CAP = 5000;    // 이보다 많이 두면 "안 끝남"으로 본다
var DROP_MS_CAP = 500;       // 한 수가 이보다 오래 걸리면 무한 루프 의심

function playOne(botName, makeBot, seed) {
  var st = E.createGame({ seed: seed });
  var bot = makeBot(qaRng((seed * 2654435761) >>> 0));
  var violations = 0, floats = 0, unresolved = 0, blockedStreak = 0, slowest = 0;
  var scoreGoesDown = 0, seedAccounting = 0, badReturn = 0;
  var prevScore = 0, iter = 0;

  while (!st.over && iter < HARD_DROP_CAP) {
    iter++;
    var c = bot(st, E);
    if (typeof c !== 'number' || c < 0 || c >= st.cfg.COLS) { badReturn++; break; }
    var seedsBefore = st.seedsLeft, dropsBefore = st.drops, couldDrop = E.canDrop(st, c);
    var t0 = process.hrtime.bigint();
    var ok = E.drop(st, c);
    var ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > slowest) slowest = ms;

    if (ok !== couldDrop) badReturn++;
    if (!ok) {
      // 꽉 찬 열: 씨앗도 수도 줄지 않아야 한다 (design 조작 규칙)
      if (st.seedsLeft !== seedsBefore || st.drops !== dropsBefore) seedAccounting++;
      if (++blockedStreak > 40) break;
    } else {
      blockedStreak = 0;
      if (st.seedsLeft !== seedsBefore - 1 || st.drops !== dropsBefore + 1) seedAccounting++;
    }
    if (st.score < prevScore) scoreGoesDown++;
    prevScore = st.score;

    violations += gridViolations(st).length;
    floats += floatingTiles(st);
    unresolved += unresolvedGroups(st);
    st.events.length = 0;
  }

  return {
    seed: seed, bot: botName,
    score: st.score, maxStage: st.maxStage, merges: st.merges,
    bestChain: st.bestChain, drops: st.drops, filled: E.filledCount(st),
    over: st.over, overReason: st.overReason, seedsLeft: st.seedsLeft,
    violations: violations, floats: floats, unresolved: unresolved,
    seedAccounting: seedAccounting, badReturn: badReturn,
    scoreGoesDown: scoreGoesDown, slowestDropMs: slowest,
    hitCap: iter >= HARD_DROP_CAP, loopSuspect: slowest > DROP_MS_CAP
  };
}

function playMany(botName, makeBot, seeds) {
  var runs = seeds.map(function (s) { return playOne(botName, makeBot, s); });
  var sc = runs.map(function (r) { return r.score; });
  return {
    bot: botName, n: runs.length, runs: runs,
    scoreMedian: median(sc), scoreMean: fx(mean(sc), 1),
    scoreMin: Math.min.apply(null, sc), scoreMax: Math.max.apply(null, sc),
    stageMedian: median(runs.map(function (r) { return r.maxStage; })),
    stageMax: Math.max.apply(null, runs.map(function (r) { return r.maxStage; })),
    flower: runs.filter(function (r) { return r.maxStage >= 6; }).length,
    dropsMedian: median(runs.map(function (r) { return r.drops; })),
    dropsMax: Math.max.apply(null, runs.map(function (r) { return r.drops; })),
    chainMax: Math.max.apply(null, runs.map(function (r) { return r.bestChain; })),
    violations: runs.reduce(function (a, r) { return a + r.violations; }, 0),
    floats: runs.reduce(function (a, r) { return a + r.floats; }, 0),
    unresolved: runs.reduce(function (a, r) { return a + r.unresolved; }, 0),
    seedAccounting: runs.reduce(function (a, r) { return a + r.seedAccounting; }, 0),
    badReturn: runs.reduce(function (a, r) { return a + r.badReturn; }, 0),
    scoreGoesDown: runs.reduce(function (a, r) { return a + r.scoreGoesDown; }, 0),
    notOver: runs.filter(function (r) { return !r.over; }).length,
    hitCap: runs.filter(function (r) { return r.hitCap; }).length,
    loopSuspect: runs.filter(function (r) { return r.loopSuspect; }).length,
    slowestDropMs: fx(Math.max.apply(null, runs.map(function (r) { return r.slowestDropMs; })), 3)
  };
}

// ---------------------------------------------------------------- 시드
function range(a, n) { var o = []; for (var i = 0; i < n; i++) o.push(a + i); return o; }
var SET_A = range(1, 20);            // 설계 문서가 쓴 범위 (교차 확인)
var SET_B = range(7001, 20);         // QA가 새로 고른 시드
var SET_WIDE = SET_A.concat(SET_B).concat(range(90001, 20));   // 60시드

// ---------------------------------------------------------------- 단위 검사
var units = [];
function unit(id, desc, fn) {
  var pass = false, note = '';
  try { var r = fn(); pass = r === true; note = r === true ? '' : String(r); }
  catch (e) { pass = false; note = 'throw: ' + e.message; }
  units.push({ id: id, desc: desc, pass: pass, note: note });
}

unit('U-1', '같은 시드는 같은 판 (D-4)', function () {
  var a = playOne('greedyQA', botGreedyQA, 12345);
  var b = playOne('greedyQA', botGreedyQA, 12345);
  if (a.score !== b.score || a.drops !== b.drops || a.maxStage !== b.maxStage) {
    return 'a=' + a.score + '/' + a.drops + ' b=' + b.score + '/' + b.drops;
  }
  var c = playOne('greedyQA', botGreedyQA, 12346);
  return (c.score !== a.score) ? true : '다른 시드인데 결과가 같다 (' + c.score + ')';
});

unit('U-2', '꽉 찬 열에 떨어뜨리면 씨앗·수가 줄지 않는다', function () {
  var st = E.createGame({ seed: 5 });
  for (var k = 0; k < st.cfg.ROWS; k++) st.grid[k * st.cfg.COLS + 0] = (k % 2) ? 1 : 4; // 0열 꽉 채움(합쳐지지 않게)
  var s0 = st.seedsLeft, d0 = st.drops, sc0 = st.score;
  var ok = E.drop(st, 0);
  if (ok !== false) return 'drop이 true를 돌려줬다';
  if (st.seedsLeft !== s0 || st.drops !== d0 || st.score !== sc0) return '상태가 변했다';
  return E.canDrop(st, 0) === false ? true : 'canDrop이 true';
});

unit('U-3', 'MAX_STAGE를 넘지 않는다', function () {
  var st = E.createGame({ seed: 7 });
  st.grid.fill(0);
  st.grid[0] = 9; st.grid[1] = 9; st.grid[2] = 9;   // 바닥에 나무 3개
  st.maxStage = 9;
  E.resolve(st, 0);
  var v = gridViolations(st);
  if (v.length) return JSON.stringify(v);
  var max = Math.max.apply(null, st.grid);
  return max === 9 ? true : 'max=' + max;
});

unit('U-4', '합성 후 >=3 덩어리가 남지 않는다 (무작위 격자 3000개)', function () {
  var rng = qaRng(0xBEEF), worst = 0;
  for (var t = 0; t < 3000; t++) {
    var st = E.createGame({ seed: t + 1 });
    for (var i = 0; i < st.grid.length; i++) st.grid[i] = Math.floor(rng() * 5); // 0~4
    var t0 = process.hrtime.bigint();
    E.resolve(st, -1);
    var ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > worst) worst = ms;
    if (unresolvedGroups(st) > 0) return '남은 덩어리 있음 (t=' + t + ')';
    if (gridViolations(st).length) return '비정상 값 (t=' + t + ')';
  }
  return worst < DROP_MS_CAP ? true : '가장 느린 resolve ' + worst + 'ms';
});

unit('U-5', '최악 격자(전부 같은 단계)에서도 resolve가 끝난다', function () {
  var worst = 0;
  for (var s = 1; s <= 9; s++) {
    var st = E.createGame({ seed: s });
    st.grid.fill(s);
    var t0 = process.hrtime.bigint();
    E.resolve(st, -1);
    var ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > worst) worst = ms;
    if (unresolvedGroups(st) > 0) return 'stage ' + s + ': 덩어리 남음';
    if (gridViolations(st).length) return 'stage ' + s + ': 비정상 값';
  }
  return worst < DROP_MS_CAP ? true : '가장 느림 ' + fx(worst, 3) + 'ms';
});

unit('U-6', '중력: 떠 있는 타일이 남지 않는다', function () {
  var rng = qaRng(0xFACE);
  for (var t = 0; t < 2000; t++) {
    var st = E.createGame({ seed: t + 1 });
    for (var i = 0; i < st.grid.length; i++) st.grid[i] = rng() < 0.45 ? 0 : 1 + Math.floor(rng() * 9);
    E.applyGravity(st);
    if (floatingTiles(st) > 0) return 't=' + t;
  }
  return true;
});

unit('U-7', 'previewDrop이 실제 drop 결과와 일치한다 (격자·점수)', function () {
  for (var s = 1; s <= 30; s++) {
    var st = E.createGame({ seed: s });
    var bot = botGreedyQA();
    while (!st.over) {
      var c = bot(st, E);
      if (c < 0) break;
      var pv = E.previewDrop(st, c);
      var before = st.score;
      var g = pv.grid.slice();
      E.drop(st, c);
      st.events.length = 0;
      if (st.score - before !== pv.score) return 'seed ' + s + ': 점수 불일치 ' + (st.score - before) + ' vs ' + pv.score;
      for (var i = 0; i < g.length; i++) {
        if (g[i] !== st.grid[i]) return 'seed ' + s + ': 격자 불일치 i=' + i;
      }
    }
  }
  return true;
});

unit('U-8', 'previewDrop은 상태를 바꾸지 않는다 (난수·점수·격자)', function () {
  for (var s = 1; s <= 50; s++) {
    var st = E.createGame({ seed: s });
    var bot = botGreedyQA();
    for (var k = 0; k < 10 && !st.over; k++) { E.drop(st, bot(st, E)); st.events.length = 0; }
    var snap = { grid: st.grid.slice(), score: st.score, next: st.next, queue: st.queue, seedsLeft: st.seedsLeft, merges: st.merges, maxStage: st.maxStage };
    for (var c = 0; c < st.cfg.COLS; c++) E.previewDrop(st, c);
    if (st.score !== snap.score || st.next !== snap.next || st.queue !== snap.queue ||
        st.seedsLeft !== snap.seedsLeft || st.merges !== snap.merges || st.maxStage !== snap.maxStage) {
      return 'seed ' + s + ': 스칼라 상태가 변함';
    }
    for (var i = 0; i < snap.grid.length; i++) if (snap.grid[i] !== st.grid[i]) return 'seed ' + s + ': 격자가 변함';
  }
  return true;
});

unit('U-9', '씨앗 예산 90을 초과해 둘 수 없다', function () {
  for (var s = 1; s <= 20; s++) {
    var st = E.createGame({ seed: s });
    var bot = botGreedyQA(), guard = 0;
    while (!st.over && guard++ < 500) { var c = bot(st, E); if (c < 0) break; E.drop(st, c); st.events.length = 0; }
    if (st.drops > 90) return 'seed ' + s + ': drops=' + st.drops;
    if (st.seedsLeft < 0) return 'seed ' + s + ': seedsLeft=' + st.seedsLeft;
    if (!st.over) return 'seed ' + s + ': 끝나지 않음';
  }
  return true;
});

unit('U-10', '씨앗 분포가 설계 가중치 [34,26,22,18]을 따른다', function () {
  var rng = E.makeRng(999), cnt = [0, 0, 0, 0, 0], N = 200000;
  var st = E.createGame({ seed: 999 });
  // rollStage는 비공개이므로 createGame/drop 경로로 표본을 모은다
  var samples = [];
  for (var s = 0; s < 4000; s++) {
    var g = E.createGame({ seed: s + 1 });
    samples.push(g.next, g.queue);
    var guard = 0;
    while (!g.over && guard++ < 200) {
      var c = -1;
      for (var k = 0; k < g.cfg.COLS; k++) if (E.canDrop(g, k)) { c = k; break; }
      if (c < 0) break;
      E.drop(g, c); g.events.length = 0;
      samples.push(g.queue);
    }
  }
  for (var i = 0; i < samples.length; i++) cnt[samples[i]]++;
  var tot = samples.length;
  var want = [0.34, 0.26, 0.22, 0.18], msg = [];
  for (var j = 1; j <= 4; j++) {
    var p = cnt[j] / tot;
    msg.push(j + ':' + fx(p * 100, 1) + '%');
    if (Math.abs(p - want[j - 1]) > 0.015) return '가중치 이탈 ' + msg.join(' ') + ' (n=' + tot + ')';
  }
  if (cnt[0] !== 0) return '0단계 씨앗이 나왔다';
  units.weightNote = msg.join(' ') + ' (n=' + tot + ')';
  return true;
});

unit('U-11', 'R-3: 합쳐진 타일은 방금 놓은 칸으로 모인다', function () {
  var st = E.createGame({ seed: 3 });
  st.grid.fill(0);
  // 바닥 0,1열에 2단계 2개. 2열(=idx 2)에 2단계를 놓으면 셋이 맞닿는다.
  st.grid[0] = 2; st.grid[1] = 2;
  st.next = 2;
  var r = E.dropRow(st, 2);
  if (r !== 0) return 'dropRow=' + r;
  E.drop(st, 2);
  if (st.grid[2] !== 3) return '놓은 칸(idx 2)이 아니라 다른 곳에 모였다: ' + JSON.stringify(st.grid.slice(0, 5));
  if (st.grid[0] !== 0 || st.grid[1] !== 0) return '원래 칸이 비워지지 않았다';
  return true;
});

unit('U-12', 'R-6: 점수 = 칸 수 x 3^단계', function () {
  var st = E.createGame({ seed: 4 });
  st.grid.fill(0);
  st.grid[0] = 4; st.grid[1] = 4; st.grid[2] = 4; st.grid[3] = 4;   // 4단계 4칸
  st.score = 0; st.maxStage = 4;
  E.resolve(st, 0);
  var want = 4 * Math.pow(3, 4);   // 324
  return st.score === want ? true : 'score=' + st.score + ' want=' + want;
});

unit('U-13', 'D-2: 외부 CDN 참조 없음', function () {
  var html = require('fs').readFileSync(path.join(__dirname, '..', 'src', 'index.html'), 'utf8');
  var m = html.match(/https?:\/\/[^"'\s)]+/g);
  if (m) return '외부 URL: ' + m.join(', ');
  var srcs = html.match(/src\s*=\s*"[^"]*"/g) || [];
  for (var i = 0; i < srcs.length; i++) if (!/"engine\.js"/.test(srcs[i])) return '외부 src: ' + srcs[i];
  return true;
});

// ---------------------------------------------------------------- 실행
function pct(a, b) { return b === 0 ? 'n/a' : fx(a / b, 3); }

var out = {};
console.log('=== tile-bloom QA (독립 측정) ===');
console.log('engine:', path.join('games', 'tile-bloom', 'src', 'engine.js'));
console.log('node', process.version);
console.log('');

console.log('--- 단위 검사 ---');
units.forEach(function (u) {
  console.log((u.pass ? 'PASS' : 'FAIL') + '  ' + u.id + '  ' + u.desc + (u.note ? '  << ' + u.note : ''));
});
if (units.weightNote) console.log('      씨앗 분포: ' + units.weightNote);
console.log('');

function reportSet(label, seeds) {
  var r = {
    random: playMany('random', botRandom, seeds),
    stacker: playMany('stacker', function () { return botStacker(); }, seeds),
    greedyQA: playMany('greedyQA', function () { return botGreedyQA(); }, seeds),
    greedyPlain: playMany('greedyPlain', function () { return botGreedyPlain(); }, seeds)
  };
  if (implBots) {
    r.greedyImpl = playMany('greedyImpl(교차)', function (rng) { return function (st) { return implBots.greedy()(st, E); }; }, seeds);
    r.randomImpl = playMany('randomImpl(교차)', function (rng) { return function (st) { return implBots.random({ rng: rng })(st, E); }; }, seeds);
  }
  console.log('--- ' + label + ' (' + seeds.length + '시드: ' + seeds[0] + '..' + seeds[seeds.length - 1] + ') ---');
  console.log('bot            median   mean     min    max   stage(med/max) flower/N  drops(med/max) chainMax  bad  float  unres  acct  notOver  slowDrop');
  Object.keys(r).forEach(function (k) {
    var x = r[k];
    console.log(
      (k + '              ').slice(0, 15) +
      String(x.scoreMedian).padStart(7) +
      String(x.scoreMean).padStart(9) +
      String(x.scoreMin).padStart(7) +
      String(x.scoreMax).padStart(7) +
      (x.stageMedian + '/' + x.stageMax).padStart(14) +
      (x.flower + '/' + x.n).padStart(10) +
      (x.dropsMedian + '/' + x.dropsMax).padStart(16) +
      String(x.chainMax).padStart(10) +
      String(x.violations).padStart(5) +
      String(x.floats).padStart(7) +
      String(x.unresolved).padStart(7) +
      String(x.seedAccounting).padStart(6) +
      String(x.notOver).padStart(9) +
      (x.slowestDropMs + 'ms').padStart(11)
    );
  });
  console.log('  skill ratio  greedyQA/random     = x' + pct(r.greedyQA.scoreMedian, r.random.scoreMedian));
  console.log('  skill ratio  greedyPlain/random  = x' + pct(r.greedyPlain.scoreMedian, r.random.scoreMedian));
  console.log('  skill ratio  greedyQA/stacker    = x' + pct(r.greedyQA.scoreMedian, r.stacker.scoreMedian));
  if (r.greedyImpl) console.log('  skill ratio  greedyImpl/randomImpl = x' + pct(r.greedyImpl.scoreMedian, r.randomImpl.scoreMedian) + '  (구현 봇 교차 확인)');
  console.log('');
  return r;
}

out.A = reportSet('SET_A', SET_A);
out.B = reportSet('SET_B', SET_B);
out.WIDE = reportSet('SET_WIDE', SET_WIDE);

// 시드별 상세 (SET_A greedyQA / random) — 리포트에 숫자를 그대로 싣기 위해
console.log('--- SET_A 시드별 (greedyQA vs random) ---');
console.log('seed   greedy_score  greedy_stage  greedy_drops   random_score  random_stage');
SET_A.forEach(function (s, i) {
  var g = out.A.greedyQA.runs[i], rd = out.A.random.runs[i];
  console.log(String(s).padStart(4) + String(g.score).padStart(15) + String(g.maxStage).padStart(14) +
    String(g.drops).padStart(14) + String(rd.score).padStart(15) + String(rd.maxStage).padStart(14));
});
console.log('');

// DoD 판정
function verdict(ok) { return ok ? 'PASS' : 'FAIL'; }
var W = out.WIDE, A = out.A, B = out.B;
// DoD-4는 "합법 수를 두는 플레이"에 대한 조건이다.
// stacker는 일부러 꽉 찬 열만 계속 두는 퇴행 정책이라 수가 진행되지 않는다(엔진 버그 아님) — 별도 집계.
var allRuns = [].concat(W.random.runs, W.greedyQA.runs, W.greedyPlain.runs);
var stackerRuns = W.stacker.runs;
var totViol = allRuns.reduce(function (a, r) { return a + r.violations; }, 0);
var totFloat = allRuns.reduce(function (a, r) { return a + r.floats; }, 0);
var totUnres = allRuns.reduce(function (a, r) { return a + r.unresolved; }, 0);
var totAcct = allRuns.reduce(function (a, r) { return a + r.seedAccounting; }, 0);
var maxDrops = Math.max.apply(null, allRuns.map(function (r) { return r.drops; }));
var notOver = allRuns.filter(function (r) { return !r.over; }).length;
var slow = Math.max.apply(null, allRuns.map(function (r) { return r.slowestDropMs; }));

console.log('--- DoD 판정 (엔진 측정 가능 항목) ---');
var ratioA = A.greedyQA.scoreMedian / A.random.scoreMedian;
var ratioB = B.greedyQA.scoreMedian / B.random.scoreMedian;
var ratioW = W.greedyQA.scoreMedian / W.random.scoreMedian;
console.log('DoD-2  greedy/random 중앙값 >= 1.5 : SET_A x' + fx(ratioA, 3) + ' / SET_B x' + fx(ratioB, 3) + ' / 60시드 x' + fx(ratioW, 3) + '  -> ' + verdict(ratioA >= 1.5 && ratioB >= 1.5));
console.log('DoD-4  모든 판이 90수 안에 종료      : 최대 drops=' + maxDrops + ', 미종료=' + notOver + '/' + allRuns.length +
  ' (합법수 봇 180판)  | stacker(꽉 찬 열 반복) 미종료=' + stackerRuns.filter(function (r) { return !r.over; }).length + '/' + stackerRuns.length +
  '  -> ' + verdict(maxDrops <= 90 && notOver === 0));
console.log('DoD-5  격자 무결성 / 무한 루프       : bad=' + totViol + ', floating=' + totFloat + ', unresolved=' + totUnres + ', acct=' + totAcct + ', 최장 1수=' + fx(slow, 3) + 'ms  -> ' + verdict(totViol === 0 && totFloat === 0 && totUnres === 0 && totAcct === 0 && slow < DROP_MS_CAP));
console.log('DoD-6  greedy 20판 중 >=6판 꽃(6+)   : SET_A ' + A.greedyQA.flower + '/20, SET_B ' + B.greedyQA.flower + '/20, 60시드 ' + W.greedyQA.flower + '/60  -> ' + verdict(A.greedyQA.flower >= 6 && B.greedyQA.flower >= 6));
console.log('단위 검사 실패 수: ' + units.filter(function (u) { return !u.pass; }).length + '/' + units.length);

// C-2 보조 수치: 시드별 승패 (중앙값만으로 판정하지 않기 위해)
function winRate(set, label) {
  var w = 0, l = 0, t = 0;
  for (var i = 0; i < set.greedyQA.runs.length; i++) {
    var g = set.greedyQA.runs[i].score, r = set.random.runs[i].score;
    if (g > r) w++; else if (g < r) l++; else t++;
  }
  console.log('C-2 보조  ' + label + ' greedy 승/패/무 = ' + w + '/' + l + '/' + t +
    '  평균비 x' + fx(set.greedyQA.scoreMean / set.random.scoreMean, 3) +
    '  꽃+ ' + set.greedyQA.flower + ' vs ' + set.random.flower + ' / ' + set.greedyQA.n);
}
winRate(A, 'SET_A ');
winRate(B, 'SET_B ');
winRate(W, '60시드');

// 종료 사유 분포 (설계: 씨앗 소진 / 판 가득)
['random', 'greedyQA', 'greedyPlain'].forEach(function (k) {
  var b = W[k].runs.reduce(function (a, r) { a[r.overReason] = (a[r.overReason] || 0) + 1; return a; }, {});
  console.log('종료 사유  ' + (k + '        ').slice(0, 12) + JSON.stringify(b) + '  (60판)');
});
// C-1 보조: 첫 합성까지 몇 수가 걸리나 (탭 1.5초 가정 시 15초 ≈ 10수)
function firstMerge(makeBot, seeds) {
  var out = [];
  seeds.forEach(function (s) {
    var st = E.createGame({ seed: s });
    var bot = makeBot(qaRng((s * 2654435761) >>> 0)), guard = 0, found = 0;
    while (!st.over && guard++ < 200) {
      var c = bot(st, E);
      if (c < 0) break;
      var m0 = st.merges;
      if (E.drop(st, c) && st.merges > m0) { found = st.drops; break; }
      st.events.length = 0;
    }
    out.push(found || 999);
  });
  return out;
}
var fmG = firstMerge(function () { return botGreedyQA(); }, SET_WIDE);
var fmR = firstMerge(botRandom, SET_WIDE);
console.log('C-1 보조  첫 합성까지 수 (60시드): greedy 중앙값 ' + median(fmG) + ' (최대 ' + Math.max.apply(null, fmG) + '), random 중앙값 ' + median(fmR) + ' (최대 ' + Math.max.apply(null, fmR) + ')');
console.log('          greedy 10수 이내 첫 합성: ' + fmG.filter(function (x) { return x <= 10; }).length + '/60, random: ' + fmR.filter(function (x) { return x <= 10; }).length + '/60');
console.log('최고 도달 단계: greedyQA ' + W.greedyQA.stageMax + '(' + E.STAGE_NAMES[W.greedyQA.stageMax] + '), random ' + W.random.stageMax + '(' + E.STAGE_NAMES[W.random.stageMax] + ')');

if (process.argv.indexOf('--json') >= 0) {
  console.log('\n--- JSON ---');
  console.log(JSON.stringify({
    units: units,
    A: { random: A.random, greedyQA: A.greedyQA }, ratios: { A: ratioA, B: ratioB, WIDE: ratioW }
  }, null, 1).slice(0, 4000));
}
