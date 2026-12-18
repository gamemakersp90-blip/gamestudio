/* 봇 정책 — 자동 QA가 사람 대신 둔다.
 * 각 봇은 (state, engine) -> 열 번호 를 돌려준다.
 * 이 게임의 실력은 타이밍이 아니라 **어디에 놓는가** 하나다 (AGREEMENTS A-7).
 * 봇의 난수도 시드를 받는다 (D-4).
 */
'use strict';

/** 아무 칸에나 놓는다. 실력의 하한. */
function random(opts) {
  opts = opts || {};
  var rng = opts.rng || Math.random;
  return function (st, E) {
    var ok = [];
    for (var c = 0; c < st.cfg.COLS; c++) if (E.canDrop(st, c)) ok.push(c);
    if (!ok.length) return 0;
    return ok[Math.floor(rng() * ok.length) % ok.length];
  };
}

/** 항상 같은 칸에만 놓는다. 가장 멍청한 수. */
function stacker() {
  return function () { return 0; };
}

/** 빈 칸이 가장 많은 열에 놓는다. 합성은 노리지 않고 버티기만 한다. */
function spread() {
  return function (st, E) {
    var bestC = -1, bestR = -1;
    for (var c = 0; c < st.cfg.COLS; c++) {
      var r = E.dropRow(st, c);
      if (r < 0) continue;
      if (r > bestR) { bestR = r; bestC = c; }   // 가장 낮게 쌓인 열
    }
    return bestC < 0 ? 0 : bestC;
  };
}

/** 한 수 앞을 본다: 이 수로 무엇이 합쳐지는지 전부 계산해 가장 좋은 칸을 고른다.
 *  사람이 눈으로 하는 판단과 같은 정보만 쓴다 (previewDrop은 난수를 보지 않는다). */
function greedy(opts) {
  opts = opts || {};
  var wMerge = opts.wMerge === undefined ? 120 : opts.wMerge;
  var wChain = opts.wChain === undefined ? 260 : opts.wChain;
  var wStage = opts.wStage === undefined ? 900 : opts.wStage;
  var wFill = opts.wFill === undefined ? 26 : opts.wFill;
  return function (st, E) {
    var bestC = -1, bestV = -Infinity;
    for (var c = 0; c < st.cfg.COLS; c++) {
      var pv = E.previewDrop(st, c);
      if (!pv) continue;
      var v = pv.merges * wMerge
            + Math.max(0, pv.chain - 1) * wChain
            + (pv.maxStage > st.maxStage ? wStage : 0)
            + pv.score
            - pv.filled * wFill;         // 판이 덜 차는 수를 선호한다
      if (v > bestV) { bestV = v; bestC = c; }
    }
    return bestC < 0 ? 0 : bestC;
  };
}

module.exports = { greedy: greedy, spread: spread, random: random, stacker: stacker };
