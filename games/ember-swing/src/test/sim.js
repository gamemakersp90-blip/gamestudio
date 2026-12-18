/* 시뮬레이션 러너 — 봇으로 한 판을 끝까지 돌리고 수치를 돌려준다. */
'use strict';

var E = require('../engine.js');
var bots = require('./bots.js');

var DT = 1 / 120; // 엔진 고정 스텝. 렌더러도 같은 값을 쓴다.

/**
 * @param {object} o  {seed, bot, maxSeconds, config, trackNaN}
 * @returns {object}  판 결과
 */
function playOne(o) {
  o = o || {};
  var seed = o.seed === undefined ? 1 : o.seed;
  var maxSeconds = o.maxSeconds === undefined ? 300 : o.maxSeconds;
  var st = E.createGame({ seed: seed, config: o.config });
  st.cfg.__dt = DT; // 봇의 반응 지연 계산용

  var botRng = E.makeRng((seed ^ 0x9e3779b9) >>> 0);
  var policy = typeof o.bot === 'function'
    ? o.bot
    : bots[o.bot || 'skilled']({ rng: botRng });

  var steps = Math.ceil(maxSeconds / DT);
  var badNumbers = 0;
  var maxEmbers = 0;

  for (var i = 0; i < steps && !st.over; i++) {
    var pressed = policy(st, E);
    E.step(st, DT, { pressed: pressed });
    st.events.length = 0; // 렌더러가 없으므로 이벤트는 버린다

    if (o.trackNaN) {
      var p = st.player;
      if (!isFinite(p.x) || !isFinite(p.y) || !isFinite(p.vx) || !isFinite(p.vy)) badNumbers++;
    }
    if (st.embers.length > maxEmbers) maxEmbers = st.embers.length;
  }

  return {
    seed: seed,
    bot: typeof o.bot === 'string' ? o.bot : 'custom',
    heightM: +E.heightM(st).toFixed(2),
    seconds: +st.t.toFixed(2),
    over: st.over,
    overReason: st.overReason,
    attaches: st.stats.attaches,
    releases: st.stats.releases,
    burnouts: st.stats.burnouts,
    whiffs: st.stats.whiffs,
    bounces: st.stats.bounces,
    starvedWorst: +st.stats.starvedWorst.toFixed(3),
    starvedTime: +st.stats.starvedTime.toFixed(2),
    badNumbers: badNumbers,
    maxEmbers: maxEmbers,
    frames: st.frame
  };
}

function median(a) {
  if (!a.length) return 0;
  var s = a.slice().sort(function (x, y) { return x - y; });
  var m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function mean(a) { return a.length ? a.reduce(function (x, y) { return x + y; }, 0) / a.length : 0; }

/** 여러 시드로 같은 봇을 돌린다. */
function playMany(o) {
  var seeds = o.seeds;
  var runs = seeds.map(function (s) {
    return playOne({ seed: s, bot: o.bot, maxSeconds: o.maxSeconds, config: o.config, trackNaN: o.trackNaN });
  });
  var h = runs.map(function (r) { return r.heightM; });
  var t = runs.map(function (r) { return r.seconds; });
  return {
    bot: o.bot,
    runs: runs,
    heightMedian: +median(h).toFixed(2),
    heightMean: +mean(h).toFixed(2),
    heightMin: +Math.min.apply(null, h).toFixed(2),
    heightMax: +Math.max.apply(null, h).toFixed(2),
    secondsMedian: +median(t).toFixed(2),
    secondsMin: +Math.min.apply(null, t).toFixed(2),
    secondsMax: +Math.max.apply(null, t).toFixed(2),
    starvedWorst: +Math.max.apply(null, runs.map(function (r) { return r.starvedWorst; })).toFixed(3),
    badNumbers: runs.reduce(function (a, r) { return a + r.badNumbers; }, 0)
  };
}

module.exports = { playOne: playOne, playMany: playMany, median: median, mean: mean, DT: DT, SEEDS: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10] };
