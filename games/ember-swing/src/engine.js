/* ember-swing — 순수 게임 로직 (렌더링 없음)
 * AGREEMENTS D-3: 브라우저(window.EmberSwing)와 Node(module.exports) 양쪽에서 쓴다.
 * AGREEMENTS D-4: 모든 난수는 시드 PRNG에서 나온다. Math.random()을 쓰지 않는다.
 * AGREEMENTS D-5: 수치는 CONFIG 한곳에만 둔다.
 *
 * 좌표: x는 오른쪽, y는 위쪽이 양수. y가 곧 높이다.
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.EmberSwing = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var CONFIG = {
    W: 390,
    H: 844,

    GRAVITY: -1500,           // px/s^2
    AIR_DRAG: 0.9995,         // 자유 비행 중 수평 감쇠
    ROPE_DAMP: 0.999,         // 줄에 매달린 동안 감쇠

    ATTACH_RANGE: 200,        // 줄이 닿는 거리
    GRAB_BUFFER: 0.28,        // 누름 버퍼 (R-12): 범위 밖에서 눌러도 이 시간 안에
                              // 불씨가 범위에 들어오면 걸린다. 초보의 "조금 이른 입력"을 살린다.
    MIN_ROPE: 42,
    MAX_ROPE: 200,
    ANCHOR_X_PENALTY: 0.35,   // 앵커 선택 시 수평 거리에 주는 벌점 (R-1)
    MAX_SPEED: 1100,          // 속도 상한 (줄 걸 때 빠르기 보존이 폭주하지 않도록)

    BURN_TIME: 2.0,           // 불씨가 버티는 시간 (s)
    RELEASE_BOOST: 300,       // 뗄 때 속도 방향으로 더해지는 추진력 (px/s)
    RELEASE_LIFT: 120,        // 뗄 때 항상 위로 더해지는 양 (안전망, 주 상승원이 아니다)
    BURNOUT_BOOST_MULT: 0.45, // 자동 소멸 시 배율

    // 붙잡고 있는 동안 줄이 저절로 감긴다. 이것이 유일한 "펌프"다.
    // 진자는 앵커보다 높이 못 올라가므로, 줄을 당겨 반경을 줄여야 위로 돌아 오를 수 있다.
    REEL_RATE: 95,            // px/s 로 줄이 짧아진다
    REEL_SPIN: 1.0,           // 각운동량 보존 지수 (1 = 물리적으로 정확)

    WALL_L: 18,
    WALL_R: 372,
    WALL_BOUNCE: 0.5,

    GRACE: 2.5,               // 시작 유예 (s)
    FLOOR_Y: 30,              // 유예 중 보이지 않는 발판

    HAZARD_START: -140,
    HAZARD_BASE: 62,          // px/s
    HAZARD_WARMUP: 12,        // 유예 직후 이 시간 동안 어둠이 천천히 붙는다 (입문 구간, R-13)
    HAZARD_WARMUP_MULT: 0.45, // 워밍업 시작 배율. 12초에 걸쳐 1.0으로 선형 복귀한다.
    HAZARD_RAMP: 0.010,       // 최고 높이 px당 추가 속도
    HAZARD_MAX_GAP: 720,      // 어둠이 최고 높이에서 뒤처질 수 있는 최대치

    // 불씨는 왼쪽/오른쪽 두 기둥으로 생성한다. 어느 x에서도 반드시 하나는 닿는다 (R-11).
    BAND_MIN: 100,            // 구간 수직 간격
    BAND_MAX: 128,
    BAND_JITTER: 16,          // 좌우 불씨의 높이 어긋남
    COL_L_MIN: 62,
    COL_L_MAX: 152,
    COL_R_MIN: 238,
    COL_R_MAX: 328,

    SPAWN_AHEAD: 1300,        // 최고 높이보다 이만큼 위까지 미리 만든다
    CULL_BELOW: 320,          // 어둠보다 이만큼 아래면 지운다

    PX_PER_M: 40,        // 40px = 1m. 점수가 사람이 읽을 만한 자릿수로 나오게 맞췄다.
    MAX_DT: 0.05,             // dt가 튀는 것을 막는다

    // 첫 불씨는 비스듬히 위에 두고 플레이어에게 수평 속도를 준다.
    // 바로 위에 두면 접선 속도가 0이라 흔들리지 않고 매달리기만 한다.
    START_X: 150,
    START_Y: 90,
    START_VX: 300,
    START_VY: 280,
    FIRST_EMBER_DX: 95,
    FIRST_EMBER_DY: 125
  };

  // --- 시드 PRNG (mulberry32) -----------------------------------------
  function makeRng(seed) {
    var a = (seed >>> 0) || 1;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      var t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function rand(st, lo, hi) { return lo + st.rng() * (hi - lo); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  // --- 생성 -------------------------------------------------------------
  function createGame(opts) {
    opts = opts || {};
    var cfg = Object.assign({}, CONFIG, opts.config || {});
    var seed = (opts.seed === undefined ? 1 : opts.seed) >>> 0;
    var st = {
      cfg: cfg,
      seed: seed,
      rng: makeRng(seed),
      t: 0,
      frame: 0,
      pressing: false,
      player: {
        x: cfg.START_X, y: cfg.START_Y,
        vx: cfg.START_VX, vy: cfg.START_VY,
        attached: false, anchorId: -1, ropeLen: 0, holdT: 0,
        grabBuf: 0            // 남은 누름 버퍼 시간 (R-12)
      },
      embers: [],
      nextId: 0,
      genY: 0,
      genX: cfg.START_X,
      hazardY: cfg.HAZARD_START,
      maxHeight: cfg.START_Y,
      over: false,
      overReason: null,
      events: [],
      stats: {
        attaches: 0, releases: 0, burnouts: 0, whiffs: 0, bounces: 0,
        starvedTime: 0,   // 붙잡을 불씨가 범위에 없던 누적 시간
        starvedWorst: 0,  // 그 상태가 연속으로 이어진 최장 시간
        starvedRun: 0
      }
    };
    // 첫 불씨는 반드시 즉시 닿는 자리에 둔다 (C-1: 첫 입력이 바로 통해야 한다)
    spawnEmber(st, cfg.START_X + cfg.FIRST_EMBER_DX, cfg.START_Y + cfg.FIRST_EMBER_DY);
    st.genY = cfg.START_Y + cfg.FIRST_EMBER_DY;
    ensureEmbers(st);
    return st;
  }

  function spawnEmber(st, x, y) {
    var e = { id: st.nextId++, x: x, y: y, alive: true, usedBy: 0 };
    st.embers.push(e);
    return e;
  }

  function ensureEmbers(st) {
    var cfg = st.cfg;
    var limit = st.maxHeight + cfg.SPAWN_AHEAD;
    var guard = 0;
    while (st.genY < limit && guard++ < 500) {
      st.genY += rand(st, cfg.BAND_MIN, cfg.BAND_MAX);
      // R-11: 한 구간마다 좌/우 기둥에 하나씩. 어느 x에 있어도 하나는 범위 안에 든다.
      // R-12: 둘의 높이를 어긋나게 해 "어느 쪽에 걸 것인가"라는 선택을 만든다.
      var j = rand(st, -cfg.BAND_JITTER, cfg.BAND_JITTER);
      spawnEmber(st, rand(st, cfg.COL_L_MIN, cfg.COL_L_MAX), st.genY + j);
      spawnEmber(st, rand(st, cfg.COL_R_MIN, cfg.COL_R_MAX), st.genY - j);
    }
  }

  // --- 조회 -------------------------------------------------------------
  /** 지금 누르면 걸릴 불씨 (R-1).
   *  범위 안 살아있는 것 중 점수 = y - 0.35 * |dx| 가 가장 큰 것.
   *  높은 쪽을 우선하되 수평으로 너무 먼 것은 피한다. 손가락이 기대하는 쪽이 잡힌다. */
  function findAnchor(st) {
    var p = st.player, cfg = st.cfg, best = null, bestScore = -Infinity;
    var r2 = cfg.ATTACH_RANGE * cfg.ATTACH_RANGE;
    for (var i = 0; i < st.embers.length; i++) {
      var e = st.embers[i];
      if (!e.alive) continue;
      var dx = e.x - p.x, dy = e.y - p.y;
      if (dx * dx + dy * dy > r2) continue;
      var score = e.y - cfg.ANCHOR_X_PENALTY * Math.abs(dx);
      if (score > bestScore) { bestScore = score; best = e; }
    }
    return best;
  }

  function emberById(st, id) {
    for (var i = 0; i < st.embers.length; i++) {
      if (st.embers[i].id === id) return st.embers[i];
    }
    return null;
  }

  /** 지금 떼면 좋은 타이밍인가. UI 교육 장치이자 skilled 봇의 판단 기준. */
  function isGoodRelease(st) {
    var p = st.player;
    if (!p.attached) return false;
    if (p.vy <= 0) return false;
    var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (sp < 180) return false;
    var ang = Math.atan2(p.vy, Math.abs(p.vx)); // 0 = 수평, PI/2 = 수직 위
    return ang > 0.95;                          // 약 54도 이상 위를 향함
  }

  function heightM(st) {
    return Math.max(0, st.maxHeight - st.cfg.START_Y) / st.cfg.PX_PER_M;
  }

  // --- 동작 -------------------------------------------------------------
  /** @param {boolean} [quiet] 실패를 헛손질로 세지 않는다 (누름 버퍼가 다시 시도할 때 쓴다) */
  function attach(st, quiet) {
    var p = st.player;
    if (p.attached || st.over) return false;
    var e = findAnchor(st);
    if (!e) {
      if (!quiet) {
        st.stats.whiffs++;
        st.events.push({ type: 'whiff', x: p.x, y: p.y });
      }
      return false;
    }
    p.grabBuf = 0;
    var cfg = st.cfg;
    var d = Math.sqrt((e.x - p.x) * (e.x - p.x) + (e.y - p.y) * (e.y - p.y));
    p.attached = true;
    p.anchorId = e.id;
    p.ropeLen = clamp(d, cfg.MIN_ROPE, cfg.MAX_ROPE);
    p.holdT = 0;

    // 줄이 걸리는 순간 속도를 접선 방향으로 꺾되 **빠르기는 보존한다**.
    // 반경 성분을 그냥 지우면 앵커 쪽으로 날아가 잡았을 때 속도가 거의 0이 되어
    // 벽에 부딪힌 느낌이 난다. 보존하면 "줄이 낚아채 휘두른다"는 느낌이 난다.
    // 물리적으로 정확하진 않지만 아케이드 스윙의 손맛은 이쪽이다. 과속은 MAX_SPEED로 막는다.
    if (d > 1e-6) {
      var nx = (p.x - e.x) / d, ny = (p.y - e.y) / d;   // 반경 방향 (앵커 → 플레이어)
      var tx = -ny, ty = nx;                            // 접선 방향
      var sp0 = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
      var tangential = p.vx * tx + p.vy * ty;
      var dir = tangential >= 0 ? 1 : -1;
      // 앵커를 거의 정면으로 향해 날아가는 중이면 두 접선 모두 현재 속도와 수직이라
      // 방향이 사실상 임의가 된다. 이때는 **위로 향하는 쪽**을 고른다.
      // 그렇지 않으면 위로 날아가다 잡았는데 아래로 내던져지는 일이 생긴다.
      if (Math.abs(tangential) < 0.35 * sp0) dir = (ty >= 0) ? 1 : -1;
      var sp = Math.min(sp0, cfg.MAX_SPEED);
      p.vx = tx * dir * sp;
      p.vy = ty * dir * sp;
    }
    e.usedBy++;
    st.stats.attaches++;
    st.events.push({ type: 'attach', x: e.x, y: e.y, id: e.id });
    return true;
  }

  function release(st, burnout) {
    var p = st.player, cfg = st.cfg;
    if (!p.attached) return false;
    var e = emberById(st, p.anchorId);
    if (e) e.alive = false;                      // R-4: 불씨는 꺼진다
    var boost = cfg.RELEASE_BOOST * (burnout ? cfg.BURNOUT_BOOST_MULT : 1);
    var sp = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
    if (sp < 1) {
      p.vy += boost;                             // 예외: 정지 상태면 똑바로 위로
    } else {
      p.vx += (p.vx / sp) * boost;               // R-5: 속도 방향으로 추진
      p.vy += (p.vy / sp) * boost;
    }
    p.vy += cfg.RELEASE_LIFT * (burnout ? cfg.BURNOUT_BOOST_MULT : 1);
    p.attached = false;
    p.anchorId = -1;
    p.holdT = 0;
    st.stats.releases++;
    if (burnout) st.stats.burnouts++;
    st.events.push({
      type: burnout ? 'burnout' : 'release',
      x: e ? e.x : p.x, y: e ? e.y : p.y,
      px: p.x, py: p.y
    });
    return true;
  }

  // --- 한 스텝 ----------------------------------------------------------
  function step(st, dt, input) {
    var cfg = st.cfg, p = st.player;
    if (dt > cfg.MAX_DT) dt = cfg.MAX_DT;
    if (dt <= 0) return st;
    var pressed = !!(input && input.pressed);

    if (st.over) { st.pressing = pressed; return st; }

    st.t += dt;
    st.frame++;

    // 입력은 상태 변화(엣지)로만 처리한다
    if (pressed && !st.pressing) {
      // 바로 걸리지 않으면 헛손질로 끝내지 않고 버퍼를 켠다 (R-12)
      if (!attach(st, true)) p.grabBuf = cfg.GRAB_BUFFER;
    } else if (!pressed && st.pressing) {
      release(st, false);
      p.grabBuf = 0;
    }
    st.pressing = pressed;

    // R-12: 누른 채로 있는 동안, 불씨가 범위에 들어오는 순간 걸린다.
    // 버퍼가 다 지나도록 못 걸면 그때 헛손질로 센다.
    if (p.grabBuf > 0 && !p.attached) {
      p.grabBuf -= dt;
      if (!attach(st, true) && p.grabBuf <= 0) {
        p.grabBuf = 0;
        st.stats.whiffs++;
        st.events.push({ type: 'whiff', x: p.x, y: p.y });
      }
    }

    // 물리
    if (p.attached) {
      p.holdT += dt;
      // 줄 감기: 반경이 줄면 각운동량 보존으로 접선 속도가 빨라진다 (펌프)
      if (p.ropeLen > cfg.MIN_ROPE) {
        var oldLen = p.ropeLen;
        p.ropeLen = Math.max(cfg.MIN_ROPE, p.ropeLen - cfg.REEL_RATE * dt);
        var gain = Math.pow(oldLen / p.ropeLen, cfg.REEL_SPIN);
        var spNow = Math.sqrt(p.vx * p.vx + p.vy * p.vy);
        if (spNow * gain > cfg.MAX_SPEED && spNow > 0) gain = cfg.MAX_SPEED / spNow;
        if (gain > 1) { p.vx *= gain; p.vy *= gain; }
      }
      p.vy += cfg.GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;

      var e = emberById(st, p.anchorId);
      if (!e) {
        p.attached = false; p.anchorId = -1; p.holdT = 0; // 방어: 앵커 소실
      } else {
        var dx = p.x - e.x, dy = p.y - e.y;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d > p.ropeLen && d > 1e-6) {
          // R-3: 밧줄은 팽팽할 때만 당긴다
          var nx = dx / d, ny = dy / d;
          p.x = e.x + nx * p.ropeLen;
          p.y = e.y + ny * p.ropeLen;
          var radial = p.vx * nx + p.vy * ny;
          if (radial > 0) { p.vx -= radial * nx; p.vy -= radial * ny; }
          p.vx *= cfg.ROPE_DAMP; p.vy *= cfg.ROPE_DAMP;
        }
        if (p.holdT >= cfg.BURN_TIME) release(st, true); // R-6
      }
    } else {
      p.vy += cfg.GRAVITY * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= cfg.AIR_DRAG;
    }

    // R-7: 벽
    if (p.x < cfg.WALL_L) {
      p.x = cfg.WALL_L;
      if (p.vx < 0) {
        p.vx = -p.vx * cfg.WALL_BOUNCE;
        st.stats.bounces++;
        st.events.push({ type: 'bounce', x: p.x, y: p.y });
      }
    } else if (p.x > cfg.WALL_R) {
      p.x = cfg.WALL_R;
      if (p.vx > 0) {
        p.vx = -p.vx * cfg.WALL_BOUNCE;
        st.stats.bounces++;
        st.events.push({ type: 'bounce', x: p.x, y: p.y });
      }
    }

    // R-10: 유예 중 발판
    if (p.y < cfg.FLOOR_Y && st.hazardY < cfg.FLOOR_Y) {
      p.y = cfg.FLOOR_Y;
      if (p.vy < 0) p.vy = 0;
    }

    if (p.y > st.maxHeight) st.maxHeight = p.y;

    // R-8, R-9: 어둠
    if (st.t > cfg.GRACE) {
      // R-13: 유예 직후에는 어둠이 천천히 붙는다. 첫 판에서 조작을 익힐 시간을 준다.
      var warm = 1;
      if (cfg.HAZARD_WARMUP > 0) {
        var wf = clamp((st.t - cfg.GRACE) / cfg.HAZARD_WARMUP, 0, 1);
        warm = cfg.HAZARD_WARMUP_MULT + (1 - cfg.HAZARD_WARMUP_MULT) * wf;
      }
      st.hazardY += (cfg.HAZARD_BASE + cfg.HAZARD_RAMP * Math.max(0, st.maxHeight)) * warm * dt;
      var minHaz = st.maxHeight - cfg.HAZARD_MAX_GAP;
      if (st.hazardY < minHaz) st.hazardY = minHaz;
    }

    ensureEmbers(st);

    // 지난 불씨 정리
    if (st.embers.length > 40) {
      var cut = st.hazardY - cfg.CULL_BELOW;
      var kept = [];
      for (var i = 0; i < st.embers.length; i++) {
        if (st.embers[i].y >= cut || st.embers[i].id === p.anchorId) kept.push(st.embers[i]);
      }
      st.embers = kept;
    }

    // DoD-4 계측: 붙잡을 것이 없는 상태가 이어지는 시간
    if (!p.attached && !findAnchor(st)) {
      st.stats.starvedTime += dt;
      st.stats.starvedRun += dt;
      if (st.stats.starvedRun > st.stats.starvedWorst) st.stats.starvedWorst = st.stats.starvedRun;
    } else {
      st.stats.starvedRun = 0;
    }

    // 사망
    if (st.t > cfg.GRACE && p.y <= st.hazardY) {
      st.over = true;
      st.overReason = 'caught';
      st.events.push({ type: 'death', x: p.x, y: p.y });
    }

    return st;
  }

  function drainEvents(st) { var e = st.events; st.events = []; return e; }

  return {
    CONFIG: CONFIG,
    createGame: createGame,
    step: step,
    attach: attach,
    release: release,
    findAnchor: findAnchor,
    isGoodRelease: isGoodRelease,
    heightM: heightM,
    drainEvents: drainEvents,
    makeRng: makeRng
  };
});
