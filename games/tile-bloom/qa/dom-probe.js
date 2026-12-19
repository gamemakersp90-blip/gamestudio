/* tile-bloom 입력·렌더 프로브 (2회차) — QA가 직접 쓴다 (B-1).
 * src/test/render-smoke.js도 src/test/input.js도 import하지 않는다. 자체 DOM/canvas 스텁으로
 * index.html의 인라인 스크립트를 vm에서 실행한다.
 *
 * 1회차 프로브는 구모델("누름 = 투하")을 전제해 pointerup을 보내지 않았다. 새 조작 계약
 * ("누름 = 예고 / 끌기 = 예고 이동 / 뗌 = 투하 / 격자 밖에서 뗌 = 취소")에 맞춰 다시 썼다.
 *   - pointerdown만 보낸 프레임 / 끌기 중 프레임 / pointerup 프레임을 각각 따로 관측한다
 *   - 화면에 그려진 글자 좌표로 격자를 역산해 "격자가 바뀌지 않았다"를 직접 확인한다
 *   - getBoundingClientRect를 canvas.style(=resize 결과)에서 계산해 DPR/뷰포트별 좌표 매핑을 본다
 *
 * 한계(리포트에 그대로 적는다): 실제 브라우저·실기기가 아니라 스텁이다. 픽셀 결과는 보지 않고,
 * 어떤 글자/도형이 어떤 상태로 그려졌는지만 본다. 지연은 "핸들러 + 다음 프레임 계산" 시간이고
 * 브라우저 합성·페인트 시간은 포함하지 않는다.
 *
 *   node games/tile-bloom/qa/dom-probe.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var SRC = path.join(__dirname, '..', 'src');
var HTML = path.join(SRC, 'index.html');
var ENGINE = path.join(SRC, 'engine.js');
var NAMES = require(ENGINE).STAGE_NAMES;   // 격자 역산용 (단계 이름 라벨)

/* 격자 사각형: design.md와 index.html 주석은 "y 262~790"이라고 적지만, 실제 코드는
 * BOARD_T = BOARD_B - ROWS*CELL = 790 - 7*66 = 328이다 (2회차 측정, BUG-7).
 * 프로브는 실제 값을 쓴다. 문서값과의 차이는 OUT-2에서 따로 관측한다. */
var BOARD_X = 30, BOARD_T = 328, BOARD_B = 790, CELL = 66, COLS = 5, ROWS = 7;
var DOC_TOP = 262;                      // 문서에 적힌 값 (실제와 다름)
var GHOST_LABEL_Y = BOARD_T - 18;       // 예고 "합쳐짐/N연쇄"가 그려지는 y (배너와 구분용)
function cellX(c) { return BOARD_X + (c + 0.5) * CELL; }
function cellY(r) { return BOARD_B - (r + 0.5) * CELL; }

function boot(o) {
  o = o || {};
  var frames = [], cur = null;

  function newFrame() {
    cur = { texts: [], labels: [], rects: [], strokes: [], draws: 0 };
    frames.push(cur);
    if (frames.length > 300) frames.shift();
    return cur;
  }
  newFrame();

  var gradient = { addColorStop: function () {} };
  var ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, shadowColor: '', shadowBlur: 0, lineCap: '', lineJoin: '', globalCompositeOperation: '',
    createLinearGradient: function () { return gradient; },
    createRadialGradient: function () { return gradient; },
    measureText: function (s) { return { width: String(s).length * 8 }; }
  };
  ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill',
   'clearRect', 'strokeRect', 'translate', 'rotate', 'strokeText', 'clip',
   'quadraticCurveTo', 'bezierCurveTo', 'drawImage', 'rect', 'arcTo', 'ellipse'
  ].forEach(function (m) { ctx[m] = function () { cur.draws++; }; });

  var transforms = [];
  ctx.setTransform = function (a, b, c, d, e, f) { cur.draws++; transforms.push([a, b, c, d, e, f]); };
  ctx.scale = function () { cur.draws++; };
  ctx.stroke = function () { cur.draws++; cur.strokes.push({ style: String(ctx.strokeStyle), lw: ctx.lineWidth }); };
  ctx.fillRect = function (x, y, w, h) {
    cur.draws++; cur.rects.push({ x: x, y: y, w: w, h: h, style: String(ctx.fillStyle) });
  };
  ctx.fillText = function (s, x, y) {
    cur.draws++; cur.texts.push(String(s)); cur.labels.push({ s: String(s), x: x, y: y });
  };

  var listeners = {};
  function addL() { return function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); }; }

  var canvasEl = {
    width: 390, height: 844, style: {},
    getContext: function () { return ctx; },
    addEventListener: addL(),
    removeEventListener: function () {},
    setPointerCapture: function (id) { canvasEl.captured = id; },
    releasePointerCapture: function (id) { if (canvasEl.captured === id) canvasEl.captured = -1; },
    captured: -1,
    // 실제 레이아웃처럼 style(=resize 결과)에서 계산한다. 화면 가운데 정렬 (body flex center)
    getBoundingClientRect: function () {
      var w = parseFloat(canvasEl.style.width) || 390;
      var h = parseFloat(canvasEl.style.height) || 844;
      return {
        left: (sandbox.window.innerWidth - w) / 2,
        top: (sandbox.window.innerHeight - h) / 2,
        width: w, height: h
      };
    }
  };
  ctx.canvas = canvasEl;

  var rafQueue = [], nowMs = 0, store = {};
  var sandbox = {
    console: console, Math: Math, Date: Date, JSON: JSON, isFinite: isFinite,
    parseFloat: parseFloat, parseInt: parseInt, String: String, Number: Number,
    Object: Object, Array: Array,
    performance: { now: function () { return nowMs; } },
    requestAnimationFrame: function (fn) { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: function () {},
    localStorage: {
      getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
      setItem: function (k, v) { store[k] = String(v); },
      removeItem: function (k) { delete store[k]; }
    },
    document: {
      hidden: false,
      getElementById: function (id) { return id === 'c' ? canvasEl : null; },
      addEventListener: addL(),
      documentElement: { style: {} },
      body: { style: {} }
    }
  };
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.window.innerWidth = o.vw || 390;
  sandbox.window.innerHeight = o.vh || 844;
  sandbox.window.devicePixelRatio = o.dpr || 1;
  sandbox.window.addEventListener = addL();
  sandbox.window.removeEventListener = function () {};
  vm.createContext(sandbox);

  vm.runInContext(fs.readFileSync(ENGINE, 'utf8'), sandbox, { filename: 'engine.js' });
  if (!sandbox.TileBloom) throw new Error('engine.js가 window.TileBloom을 노출하지 않음');
  var html = fs.readFileSync(HTML, 'utf8');
  var inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!inline) throw new Error('index.html 인라인 스크립트 없음');
  vm.runInContext(inline[1], sandbox, { filename: 'index.html#inline' });

  // --- 구동 ---------------------------------------------------------------
  function pump(n) {
    var t0 = process.hrtime.bigint();
    for (var i = 0; i < n; i++) {
      nowMs += 1000 / 60;
      var q = rafQueue; rafQueue = [];
      if (!q.length) throw new Error('프레임 ' + i + ': requestAnimationFrame 재등록 없음 (루프 끊김)');
      newFrame();
      for (var j = 0; j < q.length; j++) q[j](nowMs);
    }
    return Number(process.hrtime.bigint() - t0) / 1e6;
  }
  function fire(type, ev) {
    var ls = listeners[type] || [];
    var t0 = process.hrtime.bigint();
    for (var i = 0; i < ls.length; i++) ls[i](ev || {});
    return Number(process.hrtime.bigint() - t0) / 1e6;
  }

  /** 로직 좌표(390x844) → 실제 이벤트 좌표(CSS px). resize 결과를 거친다. */
  function client(x, y) {
    var r = canvasEl.getBoundingClientRect();
    return { clientX: r.left + x * r.width / 390, clientY: r.top + y * r.height / 844 };
  }
  function ptEvent(x, y, id) {
    var c = client(x, y);
    return { clientX: c.clientX, clientY: c.clientY, pointerId: (id === undefined ? 1 : id),
             cancelable: true, preventDefault: function () {} };
  }
  function down(x, y, id) { return fire('pointerdown', ptEvent(x, y, id)); }
  function moveTo(x, y, id) { return fire('pointermove', ptEvent(x, y, id)); }
  function up(x, y, id) { return fire('pointerup', ptEvent(x, y, id)); }
  function cancelAt(id) { return fire('pointercancel', { pointerId: id === undefined ? 1 : id, cancelable: true, preventDefault: function () {} }); }
  function key(code) { return fire('keydown', { code: code, cancelable: true, preventDefault: function () {} }); }
  function colPt(c) { return { x: cellX(c), y: 700 }; }
  function downCol(c, id) { var p = colPt(c); return down(p.x, p.y, id); }
  function moveCol(c, id) { var p = colPt(c); return moveTo(p.x, p.y, id); }
  function upCol(c, id) { var p = colPt(c); return up(p.x, p.y, id); }

  // --- 관측 ---------------------------------------------------------------
  function lastFrame() { return frames[frames.length - 1]; }
  function texts(f) { return (f || lastFrame()).texts.join(' | '); }
  function seeds(f) {
    var m = /남은 씨앗 (\d+)/.exec(texts(f));
    return m ? parseInt(m[1], 10) : null;
  }
  /** 예고 열 강조. {col, pressed} 또는 null */
  function ghost(f) {
    f = f || lastFrame();
    var g = f.rects.filter(function (r) {
      return r.style.indexOf('180,255,210') >= 0 && Math.abs(r.w - CELL) < 0.01;
    })[0];
    if (!g) return null;
    return { col: Math.round((g.x - BOARD_X) / CELL), pressed: g.style.indexOf('0.085') >= 0 };
  }
  function landingStroke(f) {
    return (f || lastFrame()).strokes.some(function (s) { return s.style.indexOf('210,255,225') >= 0; });
  }
  function fullMark(f) {
    return (f || lastFrame()).strokes.some(function (s) { return s.style.indexOf('255,120,110') >= 0; });
  }
  /** 예고 라벨만 집는다 — y로 배너("N연쇄!", y≈222)와 구분한다. */
  function mergeLabel(f) {
    f = f || lastFrame();
    var L = f.labels.filter(function (l) {
      return Math.abs(l.y - GHOST_LABEL_Y) < 0.5 && /^(합쳐짐|\d+연쇄)$/.test(l.s);
    })[0];
    return L ? L.s : null;
  }
  /** 합성 뒤 뜨는 배너 글자 (예: "3연쇄!", "꽃 도달!") */
  function bannerText(f) {
    f = f || lastFrame();
    var L = f.labels.filter(function (l) { return l.y > 190 && l.y <= 226 && Math.abs(l.x - 195) < 0.5; })[0];
    return L ? L.s : null;
  }
  /** 그려진 글자 좌표로 격자를 역산한다: {"r,c": "단계이름"} */
  function board(f) {
    f = f || lastFrame();
    var out = {};
    f.labels.forEach(function (L) {
      if (NAMES.indexOf(L.s) <= 0) return;
      for (var c = 0; c < COLS; c++) {
        if (Math.abs(L.x - cellX(c)) > 6) continue;
        for (var r = 0; r < ROWS; r++) {
          var d = L.y - cellY(r);
          if (d >= 15 && d <= 30) out[r + ',' + c] = L.s;
        }
      }
    });
    return out;
  }
  function boardKey(f) { return JSON.stringify(board(f), Object.keys(board(f)).sort()); }
  function filled(f) { return Object.keys(board(f)).length; }
  function now() { return nowMs; }

  return {
    pump: pump, fire: fire, down: down, moveTo: moveTo, up: up, cancelAt: cancelAt, key: key,
    downCol: downCol, moveCol: moveCol, upCol: upCol, client: client,
    lastFrame: lastFrame, texts: texts, seeds: seeds, ghost: ghost, landingStroke: landingStroke,
    fullMark: fullMark, mergeLabel: mergeLabel, bannerText: bannerText,
    board: board, boardKey: boardKey, filled: filled,
    frames: frames, now: now, sandbox: sandbox, canvasEl: canvasEl,
    start: function () {                       // 타이틀 → 플레이 (제스처 1회, 씨앗 소모 없음)
      this.pump(2);
      this.down(195, 500);
      this.pump(1);
      this.up(195, 500);
      this.pump(1);
      return this;
    }
  };
}

// ------------------------------------------------------------------ 검사 틀
var results = [];
function check(id, desc, fn) {
  var pass = false, note = '';
  try { var r = fn(); pass = (r === true); note = (r === true) ? '' : String(r); }
  catch (e) { pass = false; note = 'throw: ' + e.message + (e.stack ? ' @' + e.stack.split('\n')[1] : ''); }
  results.push({ id: id, desc: desc, pass: pass, note: note });
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + id + '  ' + desc + (note ? '  << ' + note : ''));
  return pass;
}
function note(s) { console.log('      ' + s); }
function pct(a) { return a.toFixed(3); }
function maxOf(a) { return a.reduce(function (m, v) { return v > m ? v : m; }, 0); }
function medOf(a) { var s = a.slice().sort(function (x, y) { return x - y; }); var n = s.length;
  return n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; }

console.log('=== tile-bloom 입력/렌더 프로브 2회차 (headless vm 스텁) ===');
console.log('조작 계약: 누름=예고 / 끌기=예고 이동 / 뗌=투하 / 격자 밖에서 뗌=취소');
console.log('');

// ---------------------------------------------------------------- 렌더 기본
check('R-1', '렌더 루프가 300프레임 동안 예외 없이 돈다', function () {
  var g = boot();
  g.pump(300);
  return g.lastFrame().draws > 50 ? true : '마지막 프레임 그리기 ' + g.lastFrame().draws + '회';
});

check('R-2', '타이틀이 제목·규칙·조작·시작 안내를 그린다 (C-1)', function () {
  var g = boot(); g.pump(3);
  var t = g.texts();
  if (t.indexOf('자라는 씨앗') < 0) return '제목 없음';
  if (t.indexOf('같은 것 3개가 맞닿으면 자랍니다') < 0) return '규칙 안내 없음';
  if (t.indexOf('누르면 미리 보기, 떼면 떨어집니다') < 0) return '조작 안내 없음: ' + t;
  if (t.indexOf('아무 곳이나 탭') < 0) return '시작 안내 없음';
  if (g.seeds() !== null) return '타이틀인데 HUD가 보인다';
  return true;
});

// ---------------------------------------------------------------- DoD-1
check('DoD-1.0', '타이틀 탭 1번 → 다음 프레임에 플레이 화면(씨앗 90), 그 탭의 up은 투하하지 않음', function () {
  var g = boot(); g.pump(2);
  g.down(10, 40);                       // 격자 밖이어도 타이틀은 받는다
  g.pump(1);
  if (g.seeds() !== 90) return 'down 후 씨앗=' + g.seeds();
  if (g.filled() !== 0) return '시작 프레임에 타일 ' + g.filled() + '개';
  g.up(10, 40);
  g.pump(1);
  if (g.seeds() !== 90) return 'up 후 씨앗=' + g.seeds() + ' (타이틀 탭이 한 수를 먹었다)';
  if (g.filled() !== 0) return 'up 후 타일 ' + g.filled() + '개';
  return true;
});

check('DoD-1.1', '누른 프레임에 예고가 뜨고 씨앗·격자는 그대로다', function () {
  var g = boot().start();
  var s0 = g.seeds(), b0 = g.boardKey();
  if (s0 !== 90) return '시작 씨앗=' + s0;
  g.downCol(0);
  g.pump(1);
  var gh = g.ghost();
  if (!gh) return '누른 프레임에 열 강조 없음';
  if (gh.col !== 0) return '예고 열=' + gh.col + ' (기대 0)';
  if (!gh.pressed) return '누르는 중인데 강조가 hover 농도다';
  if (!g.landingStroke()) return '착지 칸 테두리 없음';
  if (g.seeds() !== s0) return '누름만으로 씨앗 ' + s0 + '→' + g.seeds();
  if (g.boardKey() !== b0) return '누름만으로 격자가 바뀜';
  return true;
});

check('DoD-1.2', '누른 채 끌면 예고가 따라오고, 끄는 동안에도 씨앗·격자는 그대로다', function () {
  var g = boot().start();
  var s0 = g.seeds(), b0 = g.boardKey();
  g.downCol(0); g.pump(1);
  var seq = [1, 2, 3, 4, 3, 0], obs = [];
  for (var i = 0; i < seq.length; i++) {
    g.moveCol(seq[i]); g.pump(1);
    var gh = g.ghost();
    obs.push(gh ? gh.col : null);
    if (!gh || gh.col !== seq[i]) return '끌기 ' + seq[i] + '열인데 예고=' + (gh ? gh.col : 'none');
    if (g.seeds() !== s0) return '끄는 중 씨앗이 줄었다 (' + seq[i] + '열)';
    if (g.boardKey() !== b0) return '끄는 중 격자가 바뀌었다';
  }
  note('끌기 ' + JSON.stringify(seq) + ' → 예고 열 ' + JSON.stringify(obs) + ', 씨앗 ' + s0 + ' 고정');
  return true;
});

check('DoD-1.3', '뗀 프레임에 예고 열로 투하되고 씨앗이 정확히 1 줄어든다', function () {
  var g = boot().start();
  var obs = [];
  for (var c = 0; c < COLS; c++) {
    var s0 = g.seeds(), n0 = g.filled();
    g.downCol(c); g.pump(1);
    if (g.seeds() !== s0) return c + '열: 누름이 씨앗을 먹음';
    g.upCol(c); g.pump(1);
    var s1 = g.seeds();
    if (s1 !== s0 - 1) return c + '열: 씨앗 ' + s0 + '→' + s1;
    var b = g.board();
    // 빈 판에서 시작하므로 각 열 r=0이 착지 칸이다. 그 자리에 타일이 그려져야 한다
    // (즉시 합성이 걸리면 합쳐진 타일도 R-3에 따라 같은 칸에 모인다 → 그래도 r0에 있다)
    if (!b['0,' + c]) return c + '열: 착지 칸(r0,c' + c + ')에 타일이 안 그려짐 / board=' + JSON.stringify(b);
    var d = g.filled() - n0;
    if (d > 1) return c + '열: 타일 수 ' + n0 + '→' + g.filled() + ' (한 수에 2칸 이상 생김)';
    obs.push('c' + c + ':' + b['0,' + c] + (d <= 0 ? '(합성)' : ''));
  }
  note('5열 각각 1제스처 = 1수. 착지 칸 r0 ' + obs.join(' ') + ', 씨앗 90→85');
  return g.seeds() === 85 ? true : '최종 씨앗=' + g.seeds();
});

check('DoD-1.4', '격자 안에서 눌러 격자 밖으로 끌고 나가 떼면 취소된다', function () {
  var g = boot().start();
  var out = [[195, 62], [4, 820], [195, 800], [195, 250], [370, 700]];
  for (var i = 0; i < out.length; i++) {
    var s0 = g.seeds(), b0 = g.boardKey();
    g.downCol(2); g.pump(1);
    if (!g.ghost()) return '누름 예고가 안 뜸';
    g.moveTo(out[i][0], out[i][1]); g.pump(1);
    if (g.ghost()) return '격자 밖으로 끌었는데 예고가 남음 (' + out[i] + ')';
    g.up(out[i][0], out[i][1]); g.pump(1);
    if (g.seeds() !== s0) return '격자 밖 뗌인데 씨앗 ' + s0 + '→' + g.seeds() + ' (' + out[i] + ')';
    if (g.boardKey() !== b0) return '격자 밖 뗌인데 격자가 바뀜 (' + out[i] + ')';
    if (g.ghost()) return '취소 후에도 예고가 남음 (' + out[i] + ')';
  }
  note('취소 좌표 ' + JSON.stringify(out) + ' 전부: 씨앗 ' + g.seeds() + ' 고정, 격자 불변, 예고 소멸');
  return true;
});

check('DoD-1.5', '예고의 "합쳐짐 / N연쇄" 표시가 뜨고, 실제 결과와 일치한다', function () {
  var g = boot().start();
  var sawMerge = 0, sawChain = 0, checked = 0, restarts = 0;
  for (var i = 0; i < 400 && (sawMerge < 3 || sawChain < 1); i++) {
    var c = i % COLS;
    g.downCol(c); g.pump(1);
    var lab = g.mergeLabel();
    var wasFull = g.fullMark();                     // 꽉 찬 열은 투하 자체가 없다 → 비교 대상 아님
    var before = g.filled(), s0 = g.seeds();
    if (s0 === null) break;
    g.upCol(c); g.pump(1);
    if (g.seeds() === null) {                       // 판 종료 → 재시작하고 계속
      g.pump(30); g.down(195, 500); g.pump(1); g.up(195, 500); g.pump(1);
      restarts++;
      continue;
    }
    var after = g.filled();
    if (wasFull) {
      if (g.seeds() !== s0 || after !== before) return '꽉 찬 열인데 씨앗/타일이 변했다';
      continue;
    }
    if (g.seeds() !== s0 - 1) return '정상 열인데 씨앗 ' + s0 + '→' + g.seeds();
    if (lab) {
      checked++;
      // 예고가 "합쳐짐"이라고 했으면 실제로 칸 수가 늘지 않아야 한다 (1개 놓고 3개 이상 사라짐)
      if (after > before) return '"' + lab + '" 예고 뒤 타일 수 ' + before + '→' + after + ' (합성 없음)';
      if (/연쇄$/.test(lab)) {
        var b = g.bannerText();                     // 예고 "3연쇄" → 결과 배너 "3연쇄!"
        if (b !== lab + '!') return '예고 "' + lab + '" 인데 결과 배너 "' + b + '"';
        sawChain++;
      } else sawMerge++;
    } else {
      // 예고가 없었으면 칸이 정확히 1개 늘어야 한다
      if (after !== before + 1) return '예고 없는 수인데 타일 ' + before + '→' + after + ' (숨은 합성)';
    }
  }
  note('예고 라벨 검증 ' + checked + '회 (합쳐짐 ' + sawMerge + '회 / N연쇄 ' + sawChain + '회, 재시작 ' + restarts + '회)');
  if (sawMerge < 3) return '"합쳐짐" 라벨 ' + sawMerge + '회뿐';
  if (sawChain < 1) return '"N연쇄" 라벨을 못 봄 (합쳐짐은 ' + sawMerge + '회 관측)';
  return true;
});

// ---------------------------------------------------------------- 격자 밖 입력
check('OUT-1', '격자 밖 좌표는 누름에도 예고가 안 뜨고 뗌에도 씨앗이 안 준다', function () {
  var g = boot().start();
  var pts = [[195, 62], [195, 92], [195, 124], [195, 152], [4, 820], [195, 800],
             [29, 700], [361, 700], [195, 261], [195, 791], [0, 0], [389, 843]];
  var s0 = g.seeds(), b0 = g.boardKey();
  for (var i = 0; i < pts.length; i++) {
    g.down(pts[i][0], pts[i][1]); g.pump(1);
    if (g.ghost()) return '(' + pts[i] + ') 누름에 예고가 뜸 (열 ' + g.ghost().col + ')';
    g.up(pts[i][0], pts[i][1]); g.pump(1);
    if (g.seeds() !== s0) return '(' + pts[i] + ') 탭으로 씨앗 ' + s0 + '→' + g.seeds();
    if (g.boardKey() !== b0) return '(' + pts[i] + ') 탭으로 격자가 바뀜';
  }
  note(pts.length + '개 격자 밖 좌표 전부: 예고 없음 / 씨앗 ' + s0 + ' 고정 / 격자 불변');
  return true;
});

check('OUT-2', '35칸 전부가 눌리고, 그려진 판 밖은 안 눌린다 (경계 매핑)', function () {
  function colAt(x, y) {
    var g = boot().start();
    g.down(x, y); g.pump(1);
    var gh = g.ghost();
    return gh ? gh.col : -1;
  }
  // 1) 35칸 중심 전부가 제 열로 매핑되는가
  for (var r = 0; r < ROWS; r++) {
    for (var c = 0; c < COLS; c++) {
      var got = colAt(cellX(c), cellY(r));
      if (got !== c) return '칸 (r' + r + ',c' + c + ') 중심 (' + cellX(c) + ',' + cellY(r) + ') → ' + got;
    }
  }
  // 2) 실제 경계
  var cases = [[BOARD_X, BOARD_T, 0], [BOARD_X, BOARD_B, 0], [359.9, BOARD_B, 4],
               [195, BOARD_T - 1, -1], [195, BOARD_B + 1, -1], [BOARD_X - 1, 700, -1],
               [360, 700, -1], [96, 700, 1], [95.9, 700, 0]];
  var obs = [];
  for (var i = 0; i < cases.length; i++) {
    var v = colAt(cases[i][0], cases[i][1]);
    obs.push('(' + cases[i][0] + ',' + cases[i][1] + ')→' + v);
    if (v !== cases[i][2]) return '(' + cases[i][0] + ',' + cases[i][1] + ') 기대 ' + cases[i][2] + ', 실제 ' + v;
  }
  note('경계 ' + obs.join('  '));
  // 3) 문서에 적힌 사각형(y 262~790)과 실제(y 328~790)의 차이 — 관측만 하고 BUG로 적는다
  var docBand = [[195, DOC_TOP], [195, 300], [195, 327]];
  var bandObs = docBand.map(function (p) { return '(' + p[0] + ',' + p[1] + ')→' + colAt(p[0], p[1]); });
  note('문서값 y=' + DOC_TOP + '~327 띠: ' + bandObs.join('  ') + '  (문서는 격자 안이라고 적지만 실제는 밖 = BUG-7)');
  return true;
});

check('OUT-3', '격자 안 → 밖 → 다시 안으로 끌고 와서 떼면 되돌아온 열에 투하된다', function () {
  var g = boot().start();
  var s0 = g.seeds();
  g.downCol(1); g.pump(1);
  g.moveTo(195, 62); g.pump(1);                  // 격자 밖으로
  if (g.ghost()) return '격자 밖인데 예고가 남음';
  g.moveCol(3); g.pump(1);                       // 다시 격자 안(3열)으로
  var gh = g.ghost();
  if (!gh || gh.col !== 3) return '복귀 후 예고 열=' + (gh ? gh.col : 'none');
  if (!gh.pressed) return '여전히 누르는 중인데 hover 농도로 그려짐';
  if (g.seeds() !== s0) return '끄는 중 씨앗이 줄었다';
  g.upCol(3); g.pump(1);
  if (g.seeds() !== s0 - 1) return '복귀 후 뗌인데 투하 안 됨: ' + g.seeds();
  if (!g.board()['0,3']) return '3열이 아닌 곳에 놓임: ' + JSON.stringify(g.board());
  note('1열 누름 → 격자 밖 → 3열 복귀 → 뗌 = 3열 투하, 씨앗 ' + s0 + '→' + g.seeds());
  return true;
});

// ---------------------------------------------------------------- 취소 경로
check('CAN-1', 'pointercancel이 오면 투하하지 않는다', function () {
  var g = boot().start();
  var s0 = g.seeds(), b0 = g.boardKey();
  g.downCol(1); g.pump(1);
  if (!g.ghost()) return '누름 예고 없음';
  g.cancelAt(1); g.pump(1);
  if (g.seeds() !== s0) return 'cancel만으로 씨앗이 줄었다';
  g.upCol(1); g.pump(1);
  if (g.seeds() !== s0) return 'cancel 후 up이 투하됨: ' + s0 + '→' + g.seeds();
  if (g.boardKey() !== b0) return 'cancel 후 격자가 바뀜';
  var gh = g.ghost();
  note('cancel 후 예고: ' + (gh ? ('열 ' + gh.col + ' 남아 있음(pressed=' + gh.pressed + ')') : '소멸'));
  return true;
});

check('CAN-2', '꽉 찬 열을 눌렀다 떼도 씨앗·격자가 그대로다', function () {
  var g = boot().start();
  var fullCol = -1;
  // 0열만 계속 쌓아 꽉 채운다 (합성되면 다시 쌓인다)
  for (var i = 0; i < 80 && fullCol < 0; i++) {
    var s0 = g.seeds(), b0 = g.boardKey();
    g.downCol(0); g.pump(1);
    var marked = g.fullMark();
    g.upCol(0); g.pump(1);
    if (g.seeds() === null) break;
    if (g.seeds() === s0 && g.boardKey() === b0) {
      fullCol = 0;
      if (!marked) return '꽉 찬 열인데 누름 프레임에 X 표시가 없다';
      // 한 번 더: 꽉 찬 열에서 뗌 → 100ms 안에 씨앗/격자 불변이 화면에 반영
      var ms = g.downCol(0) + g.pump(1) + g.upCol(0) + g.pump(1);
      if (g.seeds() !== s0) return '2회차에서 씨앗이 줄었다';
      if (g.boardKey() !== b0) return '2회차에서 격자가 바뀌었다';
      var gh = g.ghost();
      note('0열 꽉 참 (타일 ' + g.filled() + '개). 눌렀다 떼기 지연 ' + pct(ms) + 'ms, 씨앗 ' + s0 + ' 고정, 격자 불변');
      note('  꽉 찬 열에서 뗀 뒤 예고 상태: ' + (gh ? ('열 ' + gh.col + ' 유지 (X 표시 ' + g.fullMark() + ')') : '소멸'));
    }
  }
  return fullCol === 0 ? true : '80수 동안 0열이 꽉 차지 않아 확인 못 함';
});

// ---------------------------------------------------------------- 멀티터치
check('MT-1', '두 손가락 동시 입력이 한 제스처로 두 수를 넣지 않는다', function () {
  var g = boot().start();
  var s0 = g.seeds();
  g.downCol(0, 11); g.pump(1);                 // 손가락 A
  g.downCol(3, 22); g.pump(1);                 // 손가락 B (동시에 누름)
  if (g.seeds() !== s0) return '두 번째 누름이 투하됨';
  g.upCol(0, 11); g.pump(1);                   // A를 뗀다 → 무시돼야 한다
  var sA = g.seeds();
  g.upCol(3, 22); g.pump(1);                   // B를 뗀다 → 여기서만 1수
  var sB = g.seeds();
  note('A누름/B누름/A뗌/B뗌 → 씨앗 ' + s0 + ' → ' + sA + ' → ' + sB);
  if (sB !== s0 - 1) return '두 손가락으로 ' + (s0 - sB) + '수가 들어감 (기대 1수)';
  return true;
});

check('MT-2', '먼저 뗀 손가락이 다른 손가락의 열을 투하하지 않는다 (역순)', function () {
  var g = boot().start();
  var s0 = g.seeds();
  g.downCol(1, 31); g.pump(1);
  g.downCol(4, 32); g.pump(1);
  g.upCol(4, 32); g.pump(1);                   // 두 번째 손가락 먼저 뗌 → 1수 (4열)
  var s1 = g.seeds();
  var b1 = g.board();
  g.upCol(1, 31); g.pump(1);                   // 첫 손가락 뗌 → 무시
  var s2 = g.seeds();
  note('씨앗 ' + s0 + ' → ' + s1 + ' → ' + s2 + ', 착지 ' + JSON.stringify(b1));
  if (s1 !== s0 - 1) return '두 번째 손가락 뗌에서 투하되지 않음';
  if (s2 !== s1) return '첫 손가락 뗌이 한 수 더 넣음';
  if (!b1['0,4']) return '4열이 아니라 다른 열에 놓였다: ' + JSON.stringify(b1);
  return true;
});

check('MT-3', '격자 밖을 누르는 둘째 손가락이 첫 손가락의 수를 망치지 않는다 (관측)', function () {
  var g = boot().start();
  var s0 = g.seeds();
  g.downCol(2, 41); g.pump(1);
  var g1 = g.ghost();
  g.down(195, 62, 42); g.pump(1);              // 둘째 손가락이 HUD를 누름
  var g2 = g.ghost();
  g.up(195, 62, 42); g.pump(1);
  var sMid = g.seeds();
  g.upCol(2, 41); g.pump(1);
  var sEnd = g.seeds(), b = g.board();
  note('첫 손가락 예고 열 ' + (g1 ? g1.col : 'none') + ' → 둘째가 격자 밖 누른 뒤 예고 ' + (g2 ? g2.col : '소멸') +
       ' → 씨앗 ' + s0 + '/' + sMid + '/' + sEnd);
  if (sMid !== s0) return '격자 밖 둘째 손가락이 수를 소모함';
  if (sEnd !== s0 - 1) return '첫 손가락 뗌으로 투하되지 않음 (' + s0 + '→' + sEnd + ')';
  if (!b['0,2']) return '2열이 아닌 곳에 놓임: ' + JSON.stringify(b);
  return true;
});

// ---------------------------------------------------------------- DPR
check('DPR-1', 'DPR 1/2/3/5에서 백버퍼 크기 (상한 3)', function () {
  var g = boot().start();
  var obs = [];
  var cases = [[1, 390, 844], [2, 780, 1688], [3, 1170, 2532], [5, 1170, 2532]];
  for (var i = 0; i < cases.length; i++) {
    g.sandbox.window.devicePixelRatio = cases[i][0];
    g.fire('resize', {});
    g.pump(1);
    obs.push('dpr' + cases[i][0] + '→' + g.canvasEl.width + 'x' + g.canvasEl.height);
    if (g.canvasEl.width !== cases[i][1] || g.canvasEl.height !== cases[i][2]) {
      return 'dpr ' + cases[i][0] + ': ' + g.canvasEl.width + 'x' + g.canvasEl.height +
             ' (기대 ' + cases[i][1] + 'x' + cases[i][2] + ')';
    }
  }
  note(obs.join('  '));
  return true;
});

check('DPR-2', 'DPR 1/2/3/5 x 뷰포트 3종에서 탭 좌표 → 열 매핑이 어긋나지 않는다', function () {
  var views = [[390, 844], [360, 780], [430, 932]];
  var dprs = [1, 2, 3, 5];
  var obs = [];
  for (var v = 0; v < views.length; v++) {
    for (var d = 0; d < dprs.length; d++) {
      var g = boot({ vw: views[v][0], vh: views[v][1], dpr: dprs[d] }).start();
      var s0 = g.seeds();
      if (s0 !== 90) return '시작 실패 (vw' + views[v][0] + ' dpr' + dprs[d] + ')';
      for (var c = 0; c < COLS; c++) {
        g.downCol(c); g.pump(1);
        var gh = g.ghost();
        if (!gh || gh.col !== c) {
          return 'vw' + views[v][0] + ' dpr' + dprs[d] + ': ' + c + '열 탭 → 예고 ' + (gh ? gh.col : 'none');
        }
        g.upCol(c); g.pump(1);
        if (!g.board()['0,' + c]) return 'vw' + views[v][0] + ' dpr' + dprs[d] + ': ' + c + '열 투하가 r0c' + c + '에 안 놓임';
      }
      if (g.seeds() !== s0 - 5) return '5수 후 씨앗=' + g.seeds();
      obs.push('vw' + views[v][0] + '/dpr' + dprs[d] + ' OK(' + g.canvasEl.width + 'x' + g.canvasEl.height +
               ', css ' + g.canvasEl.style.width + ')');
    }
  }
  note(obs.join('  '));
  return true;
});

// ---------------------------------------------------------------- 키보드/hover
check('KEY-1', '키보드: ←/→ 예고 이동, 스페이스 투하, 숫자 1~5 직접 투하', function () {
  var g = boot(); g.pump(2);
  g.key('Space'); g.pump(1);
  if (g.seeds() !== 90) return '스페이스로 시작되지 않음';
  var gh0 = g.ghost();
  if (!gh0) return '시작 직후 예고 없음';
  g.key('ArrowRight'); g.pump(1);
  var gh1 = g.ghost();
  if (!gh1 || gh1.col !== gh0.col + 1) return '→ 후 예고 ' + (gh1 ? gh1.col : 'none') + ' (기대 ' + (gh0.col + 1) + ')';
  if (g.seeds() !== 90) return '화살표가 씨앗을 소모함';
  g.key('ArrowLeft'); g.pump(1);
  var gh2 = g.ghost();
  if (!gh2 || gh2.col !== gh0.col) return '← 후 예고 ' + (gh2 ? gh2.col : 'none');
  g.key('Space'); g.pump(1);
  if (g.seeds() !== 89) return '스페이스 투하 실패: ' + g.seeds();
  if (!g.board()['0,' + gh0.col]) return '스페이스 투하가 예고 열에 안 놓임: ' + JSON.stringify(g.board());
  for (var n = 1; n <= 5; n++) {
    var s = g.seeds();
    g.key('Digit' + n); g.pump(1);
    if (g.seeds() !== s - 1) return 'Digit' + n + ' 투하 실패';
    var gh = g.ghost();
    if (!gh || gh.col !== n - 1) return 'Digit' + n + ' 후 예고 열=' + (gh ? gh.col : 'none');
  }
  g.key('ArrowDown'); g.pump(1);
  if (g.seeds() !== 83) return 'ArrowDown 투하 실패: ' + g.seeds();
  note('Space/Enter 시작, ←→ 이동(씨앗 불변), Space·ArrowDown·Digit1~5 투하 전부 1프레임 반영');
  return true;
});

check('HOV-1', '데스크톱 hover: 누르지 않은 pointermove로 예고가 따라오고 투하는 안 된다', function () {
  var g = boot().start();
  var s0 = g.seeds();
  var seq = [4, 0, 3, 1, 2];
  for (var i = 0; i < seq.length; i++) {
    g.moveCol(seq[i]); g.pump(1);
    var gh = g.ghost();
    if (!gh || gh.col !== seq[i]) return 'hover ' + seq[i] + '열인데 예고=' + (gh ? gh.col : 'none');
    if (gh.pressed) return '누르지 않았는데 누름 농도로 그려짐';
    if (g.seeds() !== s0) return 'hover가 씨앗을 소모함';
  }
  g.moveTo(195, 62); g.pump(1);               // 격자 밖으로 hover
  if (g.ghost()) return '격자 밖 hover인데 예고가 남음';
  g.moveCol(2); g.pump(1);
  if (!g.ghost()) return '격자 안으로 되돌아왔는데 예고가 안 뜸';
  // 데스크톱 클릭(= down+up 같은 자리)
  g.downCol(2); g.pump(1); g.upCol(2); g.pump(1);
  return g.seeds() === s0 - 1 ? true : '클릭 투하 실패: ' + g.seeds();
});

// ---------------------------------------------------------------- DoD-3a / 3b
check('DoD-3a', '누름 → 예고: 20회 전수 최댓값 <= 100ms', function () {
  var g = boot().start();
  var press = [], dragv = [];
  var n = 0, guard = 0;
  while (n < 20 && guard++ < 200) {
    var c = n % COLS;
    var t = g.downCol(c) + g.pump(1);           // 핸들러 + 다음 프레임
    var gh = g.ghost();
    if (!gh || gh.col !== c) return (n + 1) + '회차: 누름 프레임에 예고 없음/열 불일치';
    if (!g.landingStroke() && !g.fullMark()) return (n + 1) + '회차: 착지 테두리도 X 표시도 없음';
    press.push(t);
    // 같은 누름 안에서 열을 옮긴다 (DoD-3a 후단: pointermove → 새 열 예고)
    var c2 = (c + 2) % COLS;
    var t2 = g.moveCol(c2) + g.pump(1);
    var gh2 = g.ghost();
    if (!gh2 || gh2.col !== c2) return (n + 1) + '회차: 끌기 후 예고 열=' + (gh2 ? gh2.col : 'none');
    dragv.push(t2);
    g.upCol(c2); g.pump(1);
    if (g.seeds() === null) { g.pump(30); g.downCol(2); g.pump(1); g.upCol(2); g.pump(1); }  // 끝나면 재시작
    n++;
  }
  check.press = press; check.dragv = dragv;
  note('누름→예고   n=' + press.length + '  최대 ' + pct(maxOf(press)) + 'ms  중앙 ' + pct(medOf(press)) + 'ms');
  note('끌기→예고이동 n=' + dragv.length + '  최대 ' + pct(maxOf(dragv)) + 'ms  중앙 ' + pct(medOf(dragv)) + 'ms');
  if (press.length < 20) return '측정 ' + press.length + '회뿐';
  if (maxOf(press) > 100) return '누름 최대 ' + pct(maxOf(press)) + 'ms';
  if (maxOf(dragv) > 100) return '끌기 최대 ' + pct(maxOf(dragv)) + 'ms';
  return true;
});

check('DoD-3b', '뗌 → 투하 결과: 20회 전수 최댓값 <= 100ms', function () {
  var g = boot().start();
  var rel = [], n = 0, guard = 0;
  while (n < 20 && guard++ < 300) {
    var c = (n * 3) % COLS;
    g.downCol(c); g.pump(1);
    if (g.fullMark()) { g.upCol(c); g.pump(1); continue; }   // 꽉 찬 열은 3b 대상 아님
    var s0 = g.seeds(), n0 = g.filled();
    var t = g.upCol(c) + g.pump(1);                          // 뗌 핸들러 + 다음 프레임
    var s1 = g.seeds();
    if (s1 === null) {                                       // 판 종료 → 재시작하고 이어서 측정
      g.pump(30); g.downCol(2); g.pump(1); g.upCol(2); g.pump(1);
      continue;
    }
    if (s1 !== s0 - 1) return (n + 1) + '회차: 씨앗 ' + s0 + '→' + s1 + ' (뗀 프레임에 반영 안 됨)';
    rel.push(t);
    n++;
  }
  check.rel = rel;
  note('뗌→투하결과 n=' + rel.length + '  최대 ' + pct(maxOf(rel)) + 'ms  중앙 ' + pct(medOf(rel)) + 'ms');
  if (rel.length < 20) return '측정 ' + rel.length + '회뿐';
  return maxOf(rel) <= 100 ? true : '최대 ' + pct(maxOf(rel)) + 'ms';
});

check('DoD-3c-i', '취소(격자 밖 뗌): 뗀 뒤 100ms 안에 예고 소멸 + 씨앗·격자 불변', function () {
  var g = boot().start();
  var outs = [], fulls = [];
  for (var i = 0; i < 10; i++) {               // 격자 밖에서 떼기 10회
    var s0 = g.seeds(), b0 = g.boardKey();
    g.downCol(i % COLS); g.pump(1);
    g.moveTo(195, 62); g.pump(1);
    var t = g.up(195, 62) + g.pump(1);
    if (g.ghost()) return i + '회차: 취소 후에도 예고가 남음';
    if (g.seeds() !== s0) return i + '회차: 취소인데 씨앗 ' + s0 + '→' + g.seeds();
    if (g.boardKey() !== b0) return i + '회차: 취소인데 격자가 바뀜';
    outs.push(t);
  }
  note('격자 밖 뗌 n=' + outs.length + '  최대 ' + pct(maxOf(outs)) + 'ms  (예고 소멸·씨앗·격자 전부 확인)');
  return maxOf(outs) <= 100 ? true : '최대 ' + pct(maxOf(outs)) + 'ms';
});

check('DoD-3c-ii', '무효 입력(꽉 찬 열에서 뗌): 100ms 안에 예고 소멸 + 씨앗·격자 불변', function () {
  var g = boot().start();
  var s0 = null, b0 = null, found = false, lat = [];
  for (var i = 0; i < 120 && !found; i++) {
    s0 = g.seeds(); b0 = g.boardKey();
    g.downCol(0); g.pump(1);
    var marked = g.fullMark();
    g.upCol(0); g.pump(1);
    if (g.seeds() === null) return '0열이 꽉 차기 전에 판이 끝나 확인 못 함';
    if (marked && g.seeds() === s0 && g.boardKey() === b0) found = true;
  }
  if (!found) return '120수 동안 0열이 꽉 차지 않아 확인 못 함';
  // 꽉 찬 상태에서 3회 반복 측정
  var ghostAfter = null;
  for (var k = 0; k < 3; k++) {
    s0 = g.seeds(); b0 = g.boardKey();
    g.downCol(0); g.pump(1);
    if (!g.fullMark()) return '꽉 찬 열인데 누름 프레임에 X 표시 없음';
    var t = g.upCol(0) + g.pump(1);
    lat.push(t);
    if (g.seeds() !== s0) return '씨앗 ' + s0 + '→' + g.seeds();
    if (g.boardKey() !== b0) return '격자가 바뀜';
    ghostAfter = g.ghost();
  }
  note('꽉 찬 열 뗌 n=3  최대 ' + pct(maxOf(lat)) + 'ms, 씨앗 ' + s0 + ' 고정, 격자 불변');
  note('  뗀 뒤 예고: ' + (ghostAfter ? ('열 ' + ghostAfter.col + ' 강조 유지 + X 표시 ' + g.fullMark()) : '소멸'));
  if (maxOf(lat) > 100) return '지연 ' + pct(maxOf(lat)) + 'ms';
  if (ghostAfter) return '씨앗·격자는 불변이지만 예고(열 강조+X)가 사라지지 않는다 → BUG-6 (S4)';
  return true;
});

// ---------------------------------------------------------------- DoD-4
check('DoD-4b', '한 판이 끝나고, 탭 1번으로 재시작된다 (400ms 가드 포함)', function () {
  var g = boot().start();
  var moves = 0, ended = false;
  for (var i = 0; i < 300 && !ended; i++) {
    g.downCol(i % COLS); g.pump(1);
    g.upCol(i % COLS); g.pump(1);
    moves++;
    if (g.texts().indexOf('탭해서 다시') >= 0) ended = true;
  }
  if (!ended) return '300제스처 안에 종료 화면이 안 뜸';
  if (!/까지 키웠어요/.test(g.texts())) return '성취 표시 없음: ' + g.texts();
  // 400ms 가드: 즉시 탭하면 재시작되지 않는다
  g.downCol(2); g.pump(1); g.upCol(2); g.pump(1);
  if (g.texts().indexOf('탭해서 다시') < 0) return '400ms 가드 미동작 (즉시 재시작)';
  g.pump(30);                                   // 500ms 경과
  g.down(10, 40); g.pump(1);                    // 종료 화면은 격자 밖도 받는다
  var s1 = g.seeds();
  g.up(10, 40); g.pump(1);
  var s2 = g.seeds();
  note('종료까지 ' + moves + '제스처. 재시작 down 후 씨앗 ' + s1 + ', 그 up 후 ' + s2);
  if (s1 !== 90) return '재시작 후 씨앗=' + s1;
  if (s2 !== 90) return '재시작 탭의 up이 한 수를 먹음: ' + s2;
  return true;
});

check('HUD-1', 'HUD가 성취(키운 것)를 보여 주고, 빈 판에서는 "—"다 (BUG-5)', function () {
  var g = boot().start();
  var first = /키운 것: (\S+)/.exec(g.texts());
  if (!first) return 'HUD에 "키운 것" 없음';
  if (first[1] !== '—') return '빈 판 HUD = "' + first[1] + '" (기대 —)';
  var seen = {};
  for (var i = 0; i < 95; i++) {
    g.downCol((i * 3) % COLS); g.pump(1);
    g.upCol((i * 3) % COLS); g.pump(1);
    var m = /키운 것: (\S+)/.exec(g.texts());
    if (m) seen[m[1]] = (seen[m[1]] || 0) + 1;
    if (g.texts().indexOf('탭해서 다시') >= 0) break;
  }
  var names = Object.keys(seen);
  note('관측된 "키운 것": ' + names.join(', '));
  return names.length >= 2 ? true : '단계 표시가 ' + names.length + '종뿐';
});

// ---------------------------------------------------------------- 교차 확인
check('X-1', '구현의 render-smoke.js / input.js가 현재 코드에서 예외 없이 돈다 (교차 확인)', function () {
  var smoke = require(path.join(SRC, 'test', 'render-smoke.js'));
  var h = smoke.run({ frames: 0 });
  h.pump(60);
  h.fire('pointerdown', { clientX: 200, clientY: 600, pointerId: 1, cancelable: true, preventDefault: function () {} });
  h.pump(1);
  h.fire('pointerup', { clientX: 200, clientY: 600, pointerId: 1, cancelable: true, preventDefault: function () {} });
  h.pump(60);
  return h.calls.total > 1000 ? true : 'drawn=' + h.calls.total;
});

// ---------------------------------------------------------------- 요약
var fails = results.filter(function (r) { return !r.pass; });
console.log('');
console.log('프로브 결과: ' + (results.length - fails.length) + '/' + results.length + ' PASS' +
  (fails.length ? ' | FAIL: ' + fails.map(function (f) { return f.id; }).join(', ') : ''));
if (check.press) {
  console.log('지연 요약 (핸들러 + 다음 프레임 계산, 브라우저 페인트 제외):');
  console.log('  누름→예고      최대 ' + pct(maxOf(check.press)) + 'ms  (n=' + check.press.length + ')');
  console.log('  끌기→예고이동  최대 ' + pct(maxOf(check.dragv)) + 'ms  (n=' + check.dragv.length + ')');
  if (check.rel) console.log('  뗌→투하결과    최대 ' + pct(maxOf(check.rel)) + 'ms  (n=' + check.rel.length + ')');
}
process.exitCode = fails.length ? 1 : 0;
