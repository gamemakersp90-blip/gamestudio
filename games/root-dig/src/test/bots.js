/* 봇 정책 — 자동 QA가 사람 대신 둔다 (design.md "봇 정의").
 * 각 봇은 (state, engine) -> 열 번호 를 돌려준다. 둘 수 없으면 -1.
 * 이 게임의 실력은 타이밍이 아니라 **어느 갈래를 고르는가** 하나다 (AGREEMENTS A-7).
 * 봇의 난수는 맵 생성과 분리된 스트림을 쓴다 (D-4).
 */
'use strict';

/** 통행 가능하고 물도 충분한 후보 중 균등 무작위. "아무렇게나 누르는 플레이"의 기준선. */
function random(opts) {
  opts = opts || {};
  var rng = opts.rng;
  if (!rng) throw new Error('random 봇은 시드 rng를 받아야 한다 (D-4)');
  return function (st, E) {
    var ok = E.legalMoves(st);
    if (!ok.length) return -1;
    var i = Math.floor(rng() * ok.length);
    if (i >= ok.length) i = ok.length - 1;
    return ok[i].col;
  };
}

// engine.CELL의 사본. planner의 내부 루프에서 문자열 비교를 피하려고 쓴다.
// 엔진과 어긋나면 planner가 조용히 틀리므로 정책 호출 시 한 번 검증한다.
var C = { SOIL: 0, CLAY: 1, ROCK: 2, WATER: 3, NUTRIENT: 4, MINERAL: 5 };
function assertCells(E) {
  for (var k in C) {
    if (E.CELL[k] !== C[k]) throw new Error('bots.js의 CELL 사본이 engine.CELL과 다르다: ' + k);
  }
}

// 1행만 보는 선호 순서: WATER > NUTRIENT > MINERAL > SOIL > CLAY
var GREEDY_RANK = { WATER: 5, NUTRIENT: 4, MINERAL: 3, SOIL: 2, CLAY: 1 };
// 동점이면 가운데(↓), 그다음 왼쪽(↙)
var DIR_RANK = { '0': 2, '-1': 1, '1': 0 };

/** 1행만 본다. 눈앞의 것만 집는 플레이. */
function greedy() {
  return function (st, E) {
    var ok = E.legalMoves(st);
    if (!ok.length) return -1;
    var best = null;
    for (var i = 0; i < ok.length; i++) {
      var m = ok[i];
      var r = GREEDY_RANK[m.cellName] || 0;
      var d = DIR_RANK[String(m.dir)];
      if (!best || r > best.r || (r === best.r && d > best.d)) {
        best = { r: r, d: d, col: m.col };
      }
    }
    return best.col;
  };
}

/** 아래 N행까지 DP로 본다. 상태는 (행, 열), 값은 "그 칸에 도달했을 때의 최대 남은 물".
 *  최대 N x GRID_W 상태라 분기 폭발이 없다. "경로를 읽는 플레이".
 *
 *  살아서 끝까지 간 경로를 먼저 보고(물이 말라 중간에 멈추는 경로는 더 나쁘다),
 *  그다음 남은 물, 그다음 양분 합으로 비교한다. 첫 수가 같으면 가운데(↓).
 */
function planner(opts) {
  opts = opts || {};
  var LOOK = opts.lookahead;
  var checked = false;
  return function (st, E) {
    if (!checked) { assertCells(E); checked = true; }
    var cfg = st.cfg;
    var look = LOOK || cfg.PLANNER_LOOKAHEAD;
    var first = E.legalMoves(st);
    if (!first.length) return -1;
    if (first.length === 1) return first[0].col;

    var best = null;
    for (var f = 0; f < first.length; f++) {
      var m = first[f];
      var s0 = applyMove({
        col: m.col, water: st.water, cap: st.cap, nut: 0, rows: 1
      }, cfg, m.depth, m.cell, m.cost);
      var r = search(st, E, cfg, s0, look);
      var d = DIR_RANK[String(m.dir)];
      var cand = { rows: r.rows, water: r.water, nut: r.nut, d: d, col: m.col };
      if (!best || better(cand, best)) best = cand;
    }
    return best.col;
  };

  function better(a, b) {
    if (a.rows !== b.rows) return a.rows > b.rows;
    if (a.water !== b.water) return a.water > b.water;
    if (a.nut !== b.nut) return a.nut > b.nut;
    return a.d > b.d;
  }

  /** 한 칸 밟은 결과를 상태에 반영한다. 엔진의 dig와 같은 순서(소모 먼저, 회복 나중). */
  function applyMove(s, cfg, depth, cell, cost) {
    var water = s.water - cost;
    var cap = s.cap;
    var nut = s.nut;
    if (cell === C.WATER) {
      water = Math.min(cap, water + cfg.WATER_GAIN);
    } else if (cell === C.NUTRIENT) {
      nut += layerNut(cfg, depth);
    } else if (cell === C.MINERAL) {
      cap = Math.min(cfg.WATER_CAP_MAX, cap + cfg.MINERAL_CAP_GAIN);
    }
    return { col: s.col, water: water, cap: cap, nut: nut, rows: s.rows };
  }

  function layerNut(cfg, depth) {
    for (var i = 0; i < cfg.LAYERS.length; i++) {
      if (depth >= cfg.LAYERS[i].from && depth <= cfg.LAYERS[i].to) return cfg.LAYERS[i].nutrient;
    }
    return cfg.LAYERS[cfg.LAYERS.length - 1].nutrient;
  }

  /** 첫 수 이후를 DP로 look행까지 민다. @returns 가장 좋은 말단 {rows, water, nut} */
  function search(st, E, cfg, s0, look) {
    var frontier = {};
    frontier[s0.col] = s0;
    var bestDead = null;

    for (var step = 1; step < look; step++) {
      var d = st.depth + step + 1;
      var row = E.rowAt(st, d);
      var next = {};
      var anyAlive = false;

      for (var key in frontier) {
        if (!Object.prototype.hasOwnProperty.call(frontier, key)) continue;
        var s = frontier[key];
        var moved = false;
        for (var k = -1; k <= 1; k++) {
          var c = s.col + k;
          if (c < 0 || c >= cfg.GRID_W) continue;
          var cell = row[c];
          if (cell === C.ROCK) continue;               // 암반은 통행 불가 (R-3)
          var cost = E.costOf(cfg, d, cell);
          if (cost > s.water) continue;                // 물 부족 — 못 간다
          moved = true;
          anyAlive = true;
          var ns = applyMove({ col: c, water: s.water, cap: s.cap, nut: s.nut, rows: s.rows + 1 },
                             cfg, d, cell, cost);
          var prev = next[c];
          if (!prev || ns.water > prev.water || (ns.water === prev.water && ns.nut > prev.nut)) {
            next[c] = ns;
          }
        }
        if (!moved) {                                  // 여기서 마른다
          if (!bestDead || s.rows > bestDead.rows ||
              (s.rows === bestDead.rows && s.water > bestDead.water)) {
            bestDead = s;
          }
        }
      }
      if (!anyAlive) break;
      frontier = next;
    }

    var best = null;
    for (var kk in frontier) {
      if (!Object.prototype.hasOwnProperty.call(frontier, kk)) continue;
      var t = frontier[kk];
      if (!best || t.rows > best.rows || (t.rows === best.rows && t.water > best.water) ||
          (t.rows === best.rows && t.water === best.water && t.nut > best.nut)) best = t;
    }
    if (!best) best = bestDead || s0;
    return { rows: best.rows, water: best.water, nut: best.nut };
  }
}

module.exports = { random: random, greedy: greedy, planner: planner };
