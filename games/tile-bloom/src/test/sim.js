/* 시뮬레이션 러너 — 봇으로 한 판을 끝까지 두고 수치를 돌려준다. */
'use strict';

var E = require('../engine.js');
var bots = require('./bots.js');

function playOne(o) {
  o = o || {};
  var seed = o.seed === undefined ? 1 : o.seed;
  var maxDrops = o.maxDrops === undefined ? 4000 : o.maxDrops;
  var st = E.createGame({ seed: seed, config: o.config });

  var botRng = E.makeRng((seed ^ 0x9e3779b9) >>> 0);
  var policy = typeof o.bot === 'function'
    ? o.bot
    : bots[o.bot || 'greedy']({ rng: botRng });

  var blocked = 0, bad = 0;
  while (!st.over && st.drops < maxDrops) {
    var c = policy(st, E);
    if (typeof c !== 'number' || c < 0 || c >= st.cfg.COLS) { bad++; break; }
    var okBefore = E.canDrop(st, c);
    E.drop(st, c);
    st.events.length = 0;
    if (!okBefore) {
      // 꽉 찬 열을 고르면 수가 진행되지 않는다. 무한 루프를 막기 위해 센다.
      if (++blocked > 50) break;
    } else {
      blocked = 0;
    }
    // 무결성: 격자에 이상한 값이 생기지 않았는가
    for (var i = 0; i < st.grid.length; i++) {
      var v = st.grid[i];
      if (!isFinite(v) || v < 0 || v > st.cfg.MAX_STAGE || v !== (v | 0)) { bad++; break; }
    }
  }

  return {
    seed: seed,
    bot: typeof o.bot === 'string' ? o.bot : 'custom',
    score: st.score,
    maxStage: st.maxStage,
    stageName: E.STAGE_NAMES[st.maxStage],
    merges: st.merges,
    bestChain: st.bestChain,
    drops: st.drops,
    over: st.over,
    overReason: st.overReason,
    filled: E.filledCount(st),
    badCells: bad,
    stuck: blocked > 50
  };
}

function median(a) {
  var s = a.slice().sort(function (x, y) { return x - y; });
  var m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function mean(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }

function playMany(o) {
  o = o || {};
  var seeds = o.seeds || SEEDS;
  var runs = seeds.map(function (s) {
    return playOne({ seed: s, bot: o.bot, config: o.config, maxDrops: o.maxDrops });
  });
  var sc = runs.map(function (r) { return r.score; });
  var stg = runs.map(function (r) { return r.maxStage; });
  var dr = runs.map(function (r) { return r.drops; });
  return {
    bot: o.bot,
    runs: runs,
    scoreMedian: median(sc),
    scoreMin: Math.min.apply(null, sc),
    scoreMax: Math.max.apply(null, sc),
    stageMedian: median(stg),
    stageMax: Math.max.apply(null, stg),
    dropsMedian: median(dr),
    chainMax: Math.max.apply(null, runs.map(function (r) { return r.bestChain; })),
    badCells: runs.reduce(function (a, r) { return a + r.badCells; }, 0),
    stuck: runs.filter(function (r) { return r.stuck; }).length,
    notOver: runs.filter(function (r) { return !r.over; }).length
  };
}

var SEEDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

module.exports = { playOne: playOne, playMany: playMany, median: median, mean: mean, SEEDS: SEEDS };
