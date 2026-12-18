/* tile-bloom 엔진 — 순수 로직. 브라우저(window.TileBloom)와 Node(module.exports) 양쪽에서 쓴다.
 * AGREEMENTS D-3(로직/렌더 분리), D-4(시드 난수), D-5(수치는 CONFIG 한곳).
 *
 * 격자 좌표: r=0이 맨 아래, c=0이 맨 왼쪽. 타일은 아래로 떨어진다.
 * 물리도 타이머도 없다. 상태는 오직 "떨어뜨리기" 한 번으로만 바뀐다 (AGREEMENTS A-7).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.TileBloom = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    COLS: 5,
    ROWS: 7,
    MERGE_MIN: 3,             // 같은 단계가 이만큼 맞닿으면 합쳐진다 (상하좌우)
    MAX_STAGE: 9,             // 나무. 여기 도달하면 더 자라지 않는다.
    // 씨앗 종류가 적으면 아무 데나 놔도 저절로 합쳐져 판단이 개입할 여지가 없다.
    // 4종을 고르게 뿌려야 "어디에 모을지"가 실력이 된다 (측정: greedy/random 1.13배 → 1.73배).
    SPAWN_WEIGHTS: [34, 26, 22, 18],
    SCORE_BASE: 3,            // 합성 점수 = 칸 수 x SCORE_BASE^단계
    // 합성이 칸을 줄이기 때문에 판은 좀처럼 꽉 차지 않는다. 끝을 만드는 것은 씨앗 개수다.
    // 시간 제한이 아니라 자원 제한이라 서두를 이유가 없다 (A-7).
    SEED_BUDGET: 90
  };

  var STAGE_NAMES = ['', '씨앗', '새싹', '잎', '덩굴', '봉오리', '꽃', '만개', '열매', '나무'];

  // --- 시드 PRNG (mulberry32) — 같은 시드는 항상 같은 판 (D-4) -----------
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function at(cfg, r, c) { return r * cfg.COLS + c; }

  function rollStage(st) {
    var w = st.cfg.SPAWN_WEIGHTS, tot = 0, i;
    for (i = 0; i < w.length; i++) tot += w[i];
    var x = st.rng() * tot;
    for (i = 0; i < w.length; i++) { x -= w[i]; if (x <= 0) return i + 1; }
    return 1;
  }

  // --- 생성 -------------------------------------------------------------
  function createGame(opts) {
    opts = opts || {};
    var cfg = Object.assign({}, CONFIG, opts.config || {});
    var seed = (opts.seed === undefined ? 1 : opts.seed) >>> 0;
    var st = {
      cfg: cfg,
      seed: seed,
      rng: makeRng(seed),
      grid: new Array(cfg.COLS * cfg.ROWS).fill(0),
      next: 0,          // 지금 떨어뜨릴 단계
      queue: 0,         // 그 다음 (미리 보여 준다)
      score: 0,
      maxStage: 1,
      merges: 0,
      bestChain: 0,
      drops: 0,
      seedsLeft: cfg.SEED_BUDGET,
      over: false,
      overReason: null,
      events: [],
      t: 0
    };
    st.next = rollStage(st);
    st.queue = rollStage(st);
    return st;
  }

  // --- 조회 -------------------------------------------------------------
  /** 이 열에서 타일이 멈출 행. 꽉 찼으면 -1. */
  function dropRow(st, c) {
    if (c < 0 || c >= st.cfg.COLS) return -1;
    for (var r = 0; r < st.cfg.ROWS; r++) {
      if (st.grid[at(st.cfg, r, c)] === 0) return r;
    }
    return -1;
  }
  function canDrop(st, c) { return dropRow(st, c) >= 0; }

  function filledCount(st) {
    var n = 0;
    for (var i = 0; i < st.grid.length; i++) if (st.grid[i] !== 0) n++;
    return n;
  }

  /** start와 같은 단계로 맞닿아 있는 칸 전부 (상하좌우). */
  function groupAt(st, start, seen) {
    var cfg = st.cfg, stage = st.grid[start];
    var stack = [start], out = [];
    seen[start] = 1;
    while (stack.length) {
      var i = stack.pop();
      out.push(i);
      var r = (i / cfg.COLS) | 0, c = i % cfg.COLS;
      var nb = [];
      if (r > 0) nb.push(i - cfg.COLS);
      if (r < cfg.ROWS - 1) nb.push(i + cfg.COLS);
      if (c > 0) nb.push(i - 1);
      if (c < cfg.COLS - 1) nb.push(i + 1);
      for (var k = 0; k < nb.length; k++) {
        var j = nb[k];
        if (!seen[j] && st.grid[j] === stage) { seen[j] = 1; stack.push(j); }
      }
    }
    return out;
  }

  // --- 동작 -------------------------------------------------------------
  /** 빈 칸을 메우며 타일을 아래로 내린다. */
  function applyGravity(st) {
    var cfg = st.cfg, moved = false;
    for (var c = 0; c < cfg.COLS; c++) {
      var write = 0;
      for (var r = 0; r < cfg.ROWS; r++) {
        var v = st.grid[at(cfg, r, c)];
        if (v !== 0) {
          if (r !== write) {
            st.grid[at(cfg, write, c)] = v;
            st.grid[at(cfg, r, c)] = 0;
            moved = true;
          }
          write++;
        }
      }
    }
    return moved;
  }

  /** 합칠 게 없을 때까지 반복한다. 중력으로 새로 맞닿은 것도 이어서 합친다(연쇄).
   *  @param {number} origin 방금 놓은 칸. 그 자리로 모이게 해서 "내가 만들었다"를 보이게 한다.
   *  @returns {number} 연쇄 횟수 */
  function resolve(st, origin) {
    var chain = 0;
    for (;;) {
      var seen = {}, groups = [], i;
      for (i = 0; i < st.grid.length; i++) {
        if (st.grid[i] === 0 || seen[i]) continue;
        var g = groupAt(st, i, seen);
        if (g.length >= st.cfg.MERGE_MIN) groups.push(g);
      }
      if (!groups.length) break;
      chain++;

      for (var gi = 0; gi < groups.length; gi++) {
        var grp = groups[gi];
        var stage = st.grid[grp[0]];
        // 모이는 자리: 방금 놓은 칸이 그 안에 있으면 거기, 아니면 가장 아래·왼쪽 (결정적)
        var target = grp[0];
        if (origin >= 0 && grp.indexOf(origin) >= 0) {
          target = origin;
        } else {
          for (var k = 1; k < grp.length; k++) if (grp[k] < target) target = grp[k];
        }
        for (var k2 = 0; k2 < grp.length; k2++) st.grid[grp[k2]] = 0;

        var grown = Math.min(stage + 1, st.cfg.MAX_STAGE);
        st.grid[target] = grown;
        st.merges++;
        st.score += grp.length * Math.pow(st.cfg.SCORE_BASE, stage);
        if (grown > st.maxStage) {
          st.maxStage = grown;
          st.events.push({ type: 'newstage', stage: grown });
        }
        st.events.push({ type: 'merge', cells: grp, target: target, stage: grown, chain: chain });
      }

      origin = -1;        // 연쇄부터는 자연스러운 자리로 모인다
      applyGravity(st);
    }
    if (chain > st.bestChain) st.bestChain = chain;
    if (chain > 1) st.events.push({ type: 'chain', n: chain });
    return chain;
  }

  function checkOver(st) {
    var room = false;
    for (var c = 0; c < st.cfg.COLS; c++) {
      if (canDrop(st, c)) { room = true; break; }
    }
    if (room && st.seedsLeft > 0) return false;
    st.over = true;
    st.overReason = room ? 'budget' : 'full';   // 씨앗을 다 썼거나, 판이 꽉 찼거나
    st.events.push({ type: 'over', reason: st.overReason });
    return true;
  }

  /** 한 수. 이 함수 바깥에서는 상태가 바뀌지 않는다. */
  function drop(st, c) {
    if (st.over) return false;
    var r = dropRow(st, c);
    if (r < 0) {
      st.events.push({ type: 'blocked', col: c });   // 꽉 찬 열 — 수를 쓰지 않는다
      return false;
    }
    var i = at(st.cfg, r, c);
    st.grid[i] = st.next;
    st.drops++;
    st.seedsLeft--;
    st.events.push({ type: 'drop', row: r, col: c, stage: st.next });

    resolve(st, i);

    st.next = st.queue;
    st.queue = rollStage(st);
    checkOver(st);
    return true;
  }

  /** 이 열에 떨어뜨리면 어떻게 되는지 미리 계산한다. 난수를 쓰지 않아 상태를 건드리지 않는다.
   *  봇의 판단 근거이자, 렌더러가 착지 위치를 보여 주는 데 쓴다. */
  function previewDrop(st, c) {
    if (st.over) return null;
    var r = dropRow(st, c);
    if (r < 0) return null;
    var sim = {
      cfg: st.cfg,
      grid: st.grid.slice(),
      score: 0,
      maxStage: st.maxStage,
      merges: 0,
      bestChain: 0,
      events: []
    };
    sim.grid[at(st.cfg, r, c)] = st.next;
    var chain = resolve(sim, at(st.cfg, r, c));
    return {
      col: c, row: r, chain: chain, merges: sim.merges,
      score: sim.score, maxStage: sim.maxStage,
      filled: filledCount(sim), grid: sim.grid
    };
  }

  /** 연출 시간만 흐르게 한다. 로직은 step에 의존하지 않는다. */
  function step(st, dt) { st.t += dt; return st; }

  return {
    CONFIG: CONFIG,
    STAGE_NAMES: STAGE_NAMES,
    makeRng: makeRng,
    createGame: createGame,
    drop: drop,
    previewDrop: previewDrop,
    dropRow: dropRow,
    canDrop: canDrop,
    filledCount: filledCount,
    resolve: resolve,
    applyGravity: applyGravity,
    step: step
  };
});
