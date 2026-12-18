/* root-dig 엔진 — 순수 로직. 브라우저(window.RootDig)와 Node(module.exports) 양쪽에서 쓴다.
 * AGREEMENTS D-3(로직/렌더 분리), D-4(시드 난수), D-5(수치는 한곳).
 *
 * 좌표: depth d는 지하 행 번호(1부터). col c는 0..GRID_W-1, c=0이 맨 왼쪽.
 * 한 수는 정확히 1행을 내려간다 (R-1). 되돌아가기·제자리가 구조적으로 불가능하다.
 * 타이머도 물리도 없다. 상태는 오직 dig() 한 번으로만 바뀐다 (AGREEMENTS A-7).
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RootDig = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  // --- 수치표 (design.md의 TUNING 블록을 그대로 옮긴 것, D-5) -------------
  var TUNING = {
    SEED_DEFAULT: 1,

    // 격자 / 화면
    GRID_W: 9,            // 열 (조정범위 7~11)
    VIEW_ROWS: 14,        // 보이는 행 (12~16)
    CELL: 40,             // 칸 픽셀 (36~44)
    TIP_VIEW_ROW: 4,      // 뿌리 끝이 고정되는 화면 행 (3~5) -> 아래 10행 선견
    LAYOUT: { HUD_H: 52, SKY_H: 216, GROUND_Y: 268, GROUND_H: 4, GRID_Y: 272, GRID_X: 15 },
    SCROLL_MS: 120,       // 렌더 전용 (0~180)

    // 물
    WATER_START: 12,      // 시작 물량 (10~16)
    WATER_CAP_BASE: 20,   // 기본 저수량 (16~24)
    WATER_CAP_MAX: 40,    // 광물로 올릴 수 있는 상한 (32~48)
    WATER_GAIN: 5,        // 물방울 1칸 회복량 (4~6)
    MINERAL_CAP_GAIN: 2,  // 광물 1개당 저수량 증가 (1~3)
    LOW_WATER_WARN: 5,    // 이하일 때 게이지 경고 (3~7)
    CLAY_COST_MULT: 2,    // 점토 소모 배수 (2~3)

    // 생성 보정
    MAX_ROCK_PER_ROW: 5,  // 한 행 암반 상한, 9열 기준 (4~6)
    DEPTH_HARD_CAP: 200,  // 검증용 안전 상한. 정상 플레이는 111 이전에 끝난다

    // 층: 깊이 구간별 기본 물 소모 / 양분 획득량 / 칸 등장 가중치 (합 100)
    LAYERS: [
      { name: '표토', from:  1, to:  20, cost: 1, nutrient:  3,
        w: { SOIL: 62, CLAY:  4, ROCK: 16, WATER: 8, NUTRIENT: 8, MINERAL: 2 } },
      { name: '심토', from: 21, to:  50, cost: 2, nutrient:  4,
        w: { SOIL: 54, CLAY:  9, ROCK: 20, WATER: 8, NUTRIENT: 6, MINERAL: 3 } },
      { name: '암반', from: 51, to:  90, cost: 4, nutrient:  6,
        w: { SOIL: 44, CLAY: 13, ROCK: 26, WATER: 8, NUTRIENT: 5, MINERAL: 4 } },
      { name: '심층', from: 91, to: Infinity, cost: 7, nutrient: 10,
        w: { SOIL: 36, CLAY: 16, ROCK: 31, WATER: 7, NUTRIENT: 4, MINERAL: 6 } }
    ],

    // 나무 성장 사다리 (누적 양분 임계치)
    // D-014: 임계치를 전부 절반으로 낮췄다 (0/3/7/12/18/25/33/42/52 -> 아래).
    // 완벽한 플레이로 얻을 수 있는 양분의 20시드 중앙값이 24라서 옛 사다리로는 7단계가 0/20이었다.
    // 칸당 양분량(LAYERS.nutrient)과 점수 공식은 그대로 둔다.
    STAGES: [
      { n: '씨앗',   need:  0 },
      { n: '싹',     need:  2 },
      { n: '떡잎',   need:  4 },
      { n: '줄기',   need:  6 },
      { n: '가지',   need:  9 },
      { n: '잎사귀', need: 13 },
      { n: '꽃',     need: 17 },
      { n: '열매',   need: 21 },
      { n: '거목',   need: 26 }
    ],

    // 점수
    SCORE: { DEPTH: 10, NUTRIENT: 12, MINERAL: 100, STAGE_SQ: 20 },

    // 기타
    RESTART_GUARD_MS: 400,
    PLANNER_LOOKAHEAD: 6 // planner 봇 선견 행수 (4~8)
  };

  // --- 칸 종류 ----------------------------------------------------------
  // 추첨 순서를 고정하기 위해 배열 순서가 곧 코드다. 바꾸면 같은 시드의 맵이 달라진다.
  var CELL_NAMES = ['SOIL', 'CLAY', 'ROCK', 'WATER', 'NUTRIENT', 'MINERAL'];
  var CELL = { SOIL: 0, CLAY: 1, ROCK: 2, WATER: 3, NUTRIENT: 4, MINERAL: 5 };
  var CELL_LABEL = ['흙', '점토', '암반', '물방울', '양분', '광물'];

  var STAGE_NAMES = ['', '씨앗', '싹', '떡잎', '줄기', '가지', '잎사귀', '꽃', '열매', '거목'];

  // --- 시드 PRNG (mulberry32, D-004) ------------------------------------
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  /** (seed, depth) -> 32bit. 행마다 독립 스트림을 만들기 위한 혼합 함수.
   *  행 생성을 하나의 스트림에서 계속 당겨 쓰면 "언제 그 행을 만들었는가"에 따라
   *  결과가 달라져 결정성이 깨진다 (R-10: 생성은 시드와 깊이만의 함수여야 한다). */
  function hash2(seed, depth) {
    var h = ((seed >>> 0) ^ 0x9E3779B9) >>> 0;
    h = Math.imul(h ^ (depth >>> 0), 0x85EBCA6B) >>> 0;
    h ^= h >>> 13;
    h = Math.imul(h, 0xC2B2AE35) >>> 0;
    h ^= h >>> 16;
    return (h || 1) >>> 0;
  }

  // --- 층 / 비용 --------------------------------------------------------
  function layerAt(cfg, depth) {
    var L = cfg.LAYERS;
    for (var i = 0; i < L.length; i++) {
      if (depth >= L[i].from && depth <= L[i].to) return L[i];
    }
    return L[L.length - 1];
  }

  /** 깊이 depth의 cell을 밟는 데 드는 물 (R-4). 점토만 배수 2. */
  function costOf(cfg, depth, cell) {
    var base = layerAt(cfg, depth).cost;
    return base * (cell === CELL.CLAY ? cfg.CLAY_COST_MULT : 1);
  }

  function isPassable(cell) { return cell !== CELL.ROCK; }

  // --- 행 생성 (R-10) ---------------------------------------------------
  /** 시드 하나에 대한 행 공급기. 캐시는 메모이즈일 뿐, 결과는 (seed, depth)만의 함수다. */
  function makeRowSource(seed, cfg) {
    seed = seed >>> 0;
    var cache = [];           // cache[d] = Int8Array 비슷한 배열
    var surface = null;

    function surfaceRow() {
      if (!surface) {
        surface = new Array(cfg.GRID_W);
        for (var c = 0; c < cfg.GRID_W; c++) surface[c] = CELL.SOIL;
      }
      return surface;
    }

    function pick(rng, w) {
      var tot = 0, i;
      for (i = 0; i < CELL_NAMES.length; i++) tot += (w[CELL_NAMES[i]] || 0);
      var x = rng() * tot;
      for (i = 0; i < CELL_NAMES.length; i++) {
        x -= (w[CELL_NAMES[i]] || 0);
        if (x <= 0) return i;
      }
      return CELL.SOIL;
    }

    function build(d) {
      var rng = makeRng(hash2(seed, d));
      var layer = layerAt(cfg, d);
      var W = cfg.GRID_W;
      var row = new Array(W), c;

      // ① 가중치 추첨
      for (c = 0; c < W; c++) row[c] = pick(rng, layer.w);

      // ② 암반 상한 보정 — 초과분을 왼쪽부터 흙으로
      var rocks = 0;
      for (c = 0; c < W; c++) if (row[c] === CELL.ROCK) rocks++;
      if (rocks > cfg.MAX_ROCK_PER_ROW) {
        var excess = rocks - cfg.MAX_ROCK_PER_ROW;
        for (c = 0; c < W && excess > 0; c++) {
          if (row[c] === CELL.ROCK) { row[c] = CELL.SOIL; excess--; }
        }
      }

      // ③ 막힘 방지 보정 — 윗 행의 통행 가능한 칸마다 아래 후보가 하나는 남게 한다
      var up = get(d - 1);
      for (c = 0; c < W; c++) {
        if (!isPassable(up[c])) continue;
        var open = false;
        for (var k = -1; k <= 1; k++) {
          var cc = c + k;
          if (cc < 0 || cc >= W) continue;
          if (isPassable(row[cc])) { open = true; break; }
        }
        if (!open) row[c] = CELL.SOIL;   // 가운데는 항상 격자 안이므로 반드시 뚫린다
      }
      return row;
    }

    function get(d) {
      if (d <= 0) return surfaceRow();
      if (cache[d]) return cache[d];
      // 보정 ③이 윗 행을 참조하므로 1행부터 차례로 채운다 (재귀 깊이 회피)
      var start = d;
      while (start > 1 && !cache[start - 1]) start--;
      for (var i = start; i <= d; i++) {
        if (!cache[i]) cache[i] = build(i);
      }
      return cache[d];
    }

    return { get: get, seed: seed, cfg: cfg };
  }

  // --- 상태 -------------------------------------------------------------
  function stageFor(cfg, nutrient) {
    var s = 1;
    for (var i = 0; i < cfg.STAGES.length; i++) {
      if (nutrient >= cfg.STAGES[i].need) s = i + 1;
    }
    return s;
  }

  function scoreOf(st) {
    var S = st.cfg.SCORE;
    return st.depth * S.DEPTH
         + st.nutrient * S.NUTRIENT
         + st.minerals * S.MINERAL
         + (st.stage - 1) * (st.stage - 1) * S.STAGE_SQ;
  }

  function createGame(opts) {
    opts = opts || {};
    var cfg = Object.assign({}, TUNING, opts.config || {});
    var seed = (opts.seed === undefined ? cfg.SEED_DEFAULT : opts.seed) >>> 0;
    var st = {
      cfg: cfg,
      seed: seed,
      rows: makeRowSource(seed, cfg),
      depth: 0,
      col: (cfg.GRID_W - 1) >> 1,     // 지표면 한가운데서 시작
      water: cfg.WATER_START,
      cap: cfg.WATER_CAP_BASE,
      nutrient: 0,
      stage: 1,
      minerals: 0,
      waters: 0,
      clays: 0,
      spent: 0,
      wasted: 0,                      // 저수량 초과로 버린 물 (E-4)
      score: 0,
      moves: 0,
      maxDepth: 0,
      path: [],                       // 지나온 칸 {depth, col, cell}
      over: false,
      overReason: null,
      forcedEnd: false,
      events: [],
      trace: null,                    // opts.trace일 때만 채운다
      t: 0
    };
    if (opts.trace) st.trace = [];
    st.score = scoreOf(st);
    checkOver(st);
    return st;
  }

  // --- 조회 -------------------------------------------------------------
  /** 깊이 d의 행 (읽기 전용으로 쓸 것). d<=0이면 지표면(전부 흙). */
  function rowAt(st, d) { return st.rows.get(d); }
  function cellAt(st, d, c) {
    if (c < 0 || c >= st.cfg.GRID_W) return null;
    return st.rows.get(d)[c];
  }

  /** 뿌리 끝 아래의 후보 칸 전부 (R-1, R-2). 격자 밖은 빠지고 암반도 들어 있다.
   *  렌더러는 암반/잠긴 칸을 보여 줘야 하므로 여기서 거르지 않는다 (E-2, E-5). */
  function candidates(st) {
    var cfg = st.cfg, d = st.depth + 1, out = [];
    for (var k = -1; k <= 1; k++) {
      var c = st.col + k;
      if (c < 0 || c >= cfg.GRID_W) continue;
      var cell = st.rows.get(d)[c];
      var rock = !isPassable(cell);
      var cost = rock ? null : costOf(cfg, d, cell);
      out.push({
        dir: k,                       // -1 ↙ / 0 ↓ / +1 ↘
        col: c,
        depth: d,
        cell: cell,
        cellName: CELL_NAMES[cell],
        rock: rock,
        cost: cost,
        locked: !rock && cost > st.water,            // 물 부족 (E-2)
        legal: !rock && cost <= st.water,
        gain: cell === CELL.WATER ? cfg.WATER_GAIN
            : cell === CELL.NUTRIENT ? layerAt(cfg, d).nutrient
            : 0
      });
    }
    return out;
  }

  /** 통행 가능한 후보 (암반 제외). DoD-9의 "통행 가능 후보 수"가 이 길이다. */
  function passableCandidates(st) {
    return candidates(st).filter(function (x) { return !x.rock; });
  }

  /** 실제로 둘 수 있는 수 (암반도 아니고 물도 충분한 것). */
  function legalMoves(st) {
    return candidates(st).filter(function (x) { return x.legal; });
  }

  function canDig(st, col) {
    if (st.over) return false;
    var cs = candidates(st);
    for (var i = 0; i < cs.length; i++) if (cs[i].col === col) return cs[i].legal;
    return false;
  }

  // --- 종료 판정 (R-9) --------------------------------------------------
  /** 남은 물 < 모든 통행 가능 후보의 소모량 최솟값이면 그 즉시 종료. */
  function checkOver(st) {
    if (st.over) return true;
    if (st.depth >= st.cfg.DEPTH_HARD_CAP) {        // E-10 (이론상 도달하지 않는다)
      st.over = true;
      st.forcedEnd = true;
      st.overReason = 'cap';
      st.events.push({ type: 'over', reason: 'cap' });
      return true;
    }
    var ps = passableCandidates(st);
    if (!ps.length) {                               // R-10 불변식상 발생하지 않아야 한다
      st.over = true;
      st.overReason = 'blocked';
      st.events.push({ type: 'over', reason: 'blocked' });
      return true;
    }
    var min = Infinity;
    for (var i = 0; i < ps.length; i++) if (ps[i].cost < min) min = ps[i].cost;
    if (st.water < min) {
      st.over = true;
      st.overReason = 'water';
      st.events.push({ type: 'over', reason: 'water' });
      return true;
    }
    return false;
  }

  // --- 한 수 -----------------------------------------------------------
  /** 뿌리를 col 쪽 아래 칸으로 뻗는다. 상태는 이 함수 바깥에서 바뀌지 않는다.
   *  둘 수 없는 칸이면 아무것도 바꾸지 않고 false (E-5: 물도 줄지 않는다). */
  function dig(st, col) {
    if (st.over) return false;
    var cfg = st.cfg;
    var cs = candidates(st);
    var pick = null, i;
    for (i = 0; i < cs.length; i++) if (cs[i].col === col) pick = cs[i];
    if (!pick || !pick.legal) {
      st.events.push({
        type: 'reject', col: col,
        reason: !pick ? 'notcandidate' : (pick.rock ? 'rock' : 'water')
      });
      return false;
    }

    var candidateCount = 0;
    for (i = 0; i < cs.length; i++) if (!cs[i].rock) candidateCount++;

    var waterBefore = st.water;
    var d = pick.depth, cell = pick.cell;

    // R-5: 소모 먼저
    st.water -= pick.cost;
    st.spent += pick.cost;
    if (st.water < 0) st.water = 0;    // 방어. legal 판정상 도달하지 않는다.

    st.depth = d;
    st.col = pick.col;
    st.moves++;
    if (d > st.maxDepth) st.maxDepth = d;
    st.path.push({ depth: d, col: pick.col, cell: cell });
    if (cell === CELL.CLAY) st.clays++;
    st.events.push({ type: 'dig', depth: d, col: pick.col, cell: cell, cost: pick.cost });

    // 회복 나중 (R-5). 저수량 초과분은 버린다 (E-4).
    if (cell === CELL.WATER) {
      var afterCost = st.water;
      var want = afterCost + cfg.WATER_GAIN;
      var got = Math.min(st.cap, want);
      var waste = want - got;
      st.water = got;
      st.waters++;
      if (waste > 0) st.wasted += waste;
      st.events.push({ type: 'water', gain: got - afterCost, waste: waste });
    } else if (cell === CELL.NUTRIENT) {
      var n = layerAt(cfg, d).nutrient;
      st.nutrient += n;
      var ns = stageFor(cfg, st.nutrient);
      st.events.push({ type: 'nutrient', amount: n, total: st.nutrient });
      if (ns > st.stage) {                                   // E-6: 9단계 이후엔 안 오른다
        st.stage = ns;
        st.events.push({ type: 'stage', stage: ns, name: STAGE_NAMES[ns] });
      }
    } else if (cell === CELL.MINERAL) {
      st.minerals++;
      var capBefore = st.cap;
      st.cap = Math.min(cfg.WATER_CAP_MAX, st.cap + cfg.MINERAL_CAP_GAIN);  // E-7
      st.events.push({ type: 'mineral', cap: st.cap, capGain: st.cap - capBefore });
    }

    st.score = scoreOf(st);

    if (st.trace) {
      st.trace.push({
        depth: st.depth,
        col: st.col,
        cellType: CELL_NAMES[cell],
        costPaid: pick.cost,
        waterBefore: waterBefore,
        waterAfter: st.water,
        cap: st.cap,
        nutrient: st.nutrient,
        stage: st.stage,
        score: st.score,
        candidateCount: candidateCount
      });
    }

    checkOver(st);
    return true;
  }

  /** 종료 리포트. QA가 그대로 읽는다. */
  function summary(st) {
    return {
      seed: st.seed,
      overReason: st.overReason,
      forcedEnd: st.forcedEnd,
      finalDepth: st.depth,
      finalScore: st.score,
      finalStage: st.stage,
      finalStageName: STAGE_NAMES[st.stage],
      mineralCount: st.minerals,
      nutrient: st.nutrient,
      waterCells: st.waters,
      clayCells: st.clays,
      wastedWater: st.wasted,
      moves: st.moves,
      over: st.over
    };
  }

  /** 연출 시간만 흐르게 한다. 로직은 step에 의존하지 않는다 (A-7). */
  function step(st, dt) { st.t += dt; return st; }

  // --- 화면 좌표 보조 (순수 계산. DOM을 건드리지 않는다) ----------------
  /** 화면 맨 위에 보이는 행의 깊이. 뿌리 끝은 항상 TIP_VIEW_ROW번째 행이다. */
  function topDepth(st) { return st.depth - (st.cfg.TIP_VIEW_ROW - 1); }
  /** 깊이 d의 화면 행 인덱스(0부터). */
  function viewRow(st, d) { return d - topDepth(st); }

  return {
    TUNING: TUNING,
    CONFIG: TUNING,
    CELL: CELL,
    CELL_NAMES: CELL_NAMES,
    CELL_LABEL: CELL_LABEL,
    STAGE_NAMES: STAGE_NAMES,
    makeRng: makeRng,
    hash2: hash2,
    makeRowSource: makeRowSource,
    layerAt: layerAt,
    costOf: costOf,
    isPassable: isPassable,
    stageFor: stageFor,
    scoreOf: scoreOf,
    createGame: createGame,
    rowAt: rowAt,
    cellAt: cellAt,
    candidates: candidates,
    passableCandidates: passableCandidates,
    legalMoves: legalMoves,
    canDig: canDig,
    dig: dig,
    checkOver: checkOver,
    summary: summary,
    step: step,
    topDepth: topDepth,
    viewRow: viewRow
  };
});
