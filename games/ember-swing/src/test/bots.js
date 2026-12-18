/* 봇 정책 — 자동 QA가 사람 대신 플레이한다.
 * 각 봇은 (state, engine) -> boolean(누르고 있는가) 를 돌려준다.
 * 봇의 난수도 시드를 받는다 (AGREEMENTS D-4).
 */
'use strict';

/** 잘 하는 플레이: 닿으면 바로 잡고, 속도가 위를 향할 때 뗀다.
 *  사람처럼 반응 지연(react)을 둔다. 완벽한 봇은 사람의 난이도를 대변하지 못한다. */
function skilled(opts) {
  opts = opts || {};
  var react = opts.react === undefined ? 0.08 : opts.react;
  var pressed = false, timer = 0, wantRelease = false;
  return function (st, E) {
    var p = st.player;
    if (!p.attached) {
      wantRelease = false;
      if (pressed) { pressed = false; return false; } // 다음 부착을 위해 엣지를 만든다
      pressed = !!E.findAnchor(st);
      return pressed;
    }
    if (!wantRelease && E.isGoodRelease(st)) { wantRelease = true; timer = react; }
    if (wantRelease) {
      timer -= st.cfg.__dt || (1 / 120);
      if (timer <= 0) { pressed = false; return false; }
    }
    pressed = true;
    return true;
  };
}

/** 아무렇게나 하는 플레이: 무작위 간격으로 누르고 뗀다. */
function random(opts) {
  opts = opts || {};
  var rng = opts.rng;
  var pressed = false, until = 0;
  return function (st) {
    if (st.t >= until) {
      pressed = !pressed;
      until = st.t + 0.12 + rng() * 0.75;
    }
    return pressed;
  };
}

/** 계속 붙잡고 있는 플레이: 항상 자동 소멸(R-6)로 놓인다. */
function holder() {
  var pressed = false;
  return function (st, E) {
    if (!st.player.attached) {
      if (pressed) { pressed = false; return false; }
      pressed = !!E.findAnchor(st);
      return pressed;
    }
    pressed = true;
    return true;
  };
}

/** 잡자마자 바로 떼는 플레이. */
function panic(opts) {
  opts = opts || {};
  var hold = opts.hold === undefined ? 0.15 : opts.hold;
  var pressed = false, t0 = 0;
  return function (st, E) {
    if (!st.player.attached) {
      if (pressed) { pressed = false; return false; }
      pressed = !!E.findAnchor(st);
      if (pressed) t0 = st.t;
      return pressed;
    }
    if (st.t - t0 >= hold) { pressed = false; return false; }
    pressed = true;
    return true;
  };
}

/** 처음 잡아 보는 사람: 불씨는 노려서 잡지만 떼는 타이밍이 엉성하다.
 *  오너가 "너무 어렵다"고 한 지점의 모델이다. random(아무렇게나)은 사람을 대변하지 못한다.
 *  - 좋은 순간을 알아채는 데 react(0.3s) 걸리고, 거기에 ±jitter 만큼 흔들린다.
 *  - miss 확률로 아예 창을 놓치고 자동 소멸까지 붙잡고 있는다. */
function novice(opts) {
  opts = opts || {};
  var rng = opts.rng || Math.random;
  var react = opts.react === undefined ? 0.30 : opts.react;
  var jitter = opts.jitter === undefined ? 0.22 : opts.jitter;
  var miss = opts.miss === undefined ? 0.35 : opts.miss;
  var pressed = false, timer = 0, armed = false, thisMiss = false;
  return function (st, E) {
    var p = st.player;
    var dt = st.cfg.__dt || (1 / 120);
    if (!p.attached) {
      armed = false;
      if (pressed) { pressed = false; return false; }
      pressed = !!E.findAnchor(st);
      if (pressed) thisMiss = rng() < miss;   // 이번 판 이 불씨는 놓칠 것인가
      return pressed;
    }
    if (!armed && E.isGoodRelease(st)) {
      armed = true;
      timer = react + (rng() * 2 - 1) * jitter;
      if (timer < 0) timer = 0;
    }
    if (armed && !thisMiss) {
      timer -= dt;
      if (timer <= 0) { pressed = false; return false; }
    }
    pressed = true;
    return true;
  };
}

/** 입력을 전혀 하지 않는 플레이 (유예 뒤 바로 죽어야 정상). */
function idle() { return function () { return false; }; }

module.exports = {
  skilled: skilled, novice: novice, random: random,
  holder: holder, panic: panic, idle: idle
};
