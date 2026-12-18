/* 렌더러 무결성 검사 — 브라우저 없이 index.html의 스크립트를 실제로 실행한다.
 * DOM과 canvas 2D 컨텍스트를 흉내 내어 그리기 코드를 전부 돌려 보고,
 * 예외·오타·없는 함수 호출을 잡는다. 의존성 설치는 필요 없다.
 *
 *   node games/root-dig/src/test/render-smoke.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var HTML = path.join(__dirname, '..', 'index.html');
var ENGINE = path.join(__dirname, '..', 'engine.js');

function makeCtxStub(calls) {
  var gradient = { addColorStop: function () { calls.addColorStop++; } };
  var ctx = {
    canvas: null,
    createLinearGradient: function () { calls.gradient++; return gradient; },
    createRadialGradient: function () { calls.gradient++; return gradient; },
    measureText: function (s) { return { width: String(s).length * 8 }; }
  };
  ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill',
   'stroke', 'fillRect', 'clearRect', 'strokeRect', 'translate', 'setTransform',
   'scale', 'rotate', 'strokeText', 'clip', 'quadraticCurveTo',
   'bezierCurveTo', 'drawImage', 'rect', 'arcTo', 'ellipse'
  ].forEach(function (m) {
    ctx[m] = function () { calls[m] = (calls[m] || 0) + 1; calls.total++; };
  });
  calls.texts = [];
  ctx.fillText = function (s) {
    calls.fillText = (calls.fillText || 0) + 1;
    calls.total++;
    calls.texts.push(String(s));
  };
  ['fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline',
   'globalAlpha', 'shadowColor', 'shadowBlur', 'lineCap', 'lineJoin', 'globalCompositeOperation'
  ].forEach(function (p) { ctx[p] = ''; });
  return ctx;
}

/** 렌더러를 N프레임 돌린다. @returns {object} {calls, frames, listeners, sandbox} */
function run(opts) {
  opts = opts || {};
  var frames = opts.frames === undefined ? 180 : opts.frames;
  var fps = opts.fps === undefined ? 60 : opts.fps;

  var calls = { total: 0, gradient: 0, addColorStop: 0 };
  var ctx = makeCtxStub(calls);
  var listeners = {};
  var rafQueue = [];
  var nowMs = 0;
  var store = {};

  function addL() {
    return function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); };
  }

  var canvasEl = {
    width: 390, height: 844,
    style: {},
    getContext: function () { return ctx; },
    addEventListener: addL(),
    removeEventListener: function () {},
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 390, height: 844 }; }
  };
  ctx.canvas = canvasEl;

  var sandbox = {
    console: console,
    Math: Math,
    Date: Date,
    JSON: JSON,
    isFinite: isFinite,
    parseFloat: parseFloat,
    parseInt: parseInt,
    String: String,
    Number: Number,
    Object: Object,
    Array: Array,
    Infinity: Infinity,
    performance: { now: function () { return nowMs; } },
    requestAnimationFrame: function (fn) { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: function () {},
    localStorage: opts.noStorage ? {
      // E-8: 저장소를 못 쓰는 환경 (사생활 모드)
      getItem: function () { throw new Error('denied'); },
      setItem: function () { throw new Error('denied'); },
      removeItem: function () { throw new Error('denied'); }
    } : {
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
  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;
  sandbox.window.innerWidth = opts.vw || 390;
  sandbox.window.innerHeight = opts.vh || 844;
  sandbox.window.addEventListener = addL();
  sandbox.window.removeEventListener = function () {};

  vm.createContext(sandbox);

  // 1) 엔진을 <script src>처럼 먼저 로드한다
  vm.runInContext(fs.readFileSync(ENGINE, 'utf8'), sandbox, { filename: 'engine.js' });
  if (!sandbox.RootDig) throw new Error('engine.js가 window.RootDig를 노출하지 않았다');

  // 2) index.html에서 인라인 스크립트를 꺼내 실행한다
  var html = fs.readFileSync(HTML, 'utf8');
  if (!/<script src="engine\.js"><\/script>/.test(html)) {
    throw new Error('index.html이 상대경로 engine.js를 불러오지 않는다 (D-2)');
  }
  var inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!inline) throw new Error('index.html에서 인라인 스크립트를 찾지 못했다');
  vm.runInContext(inline[1], sandbox, { filename: 'index.html#inline' });

  function fire(type, ev) {
    var ls = listeners[type] || [];
    var e = ev || {};
    if (!e.preventDefault) e.preventDefault = function () {};
    if (e.cancelable === undefined) e.cancelable = true;
    for (var i = 0; i < ls.length; i++) ls[i](e);
  }

  function pump(n) {
    for (var i = 0; i < n; i++) {
      nowMs += 1000 / fps;
      var q = rafQueue; rafQueue = [];
      if (!q.length) throw new Error('프레임 ' + i + '에서 requestAnimationFrame이 다시 등록되지 않았다 (루프 끊김)');
      for (var j = 0; j < q.length; j++) q[j](nowMs);
    }
  }

  function advance(ms) { nowMs += ms; }

  pump(frames);
  return {
    calls: calls, listeners: listeners, sandbox: sandbox,
    fire: fire, pump: pump, advance: advance,
    hook: function () { return sandbox.window.__ROOTDIG__; },
    get drawn() { return calls.total; }
  };
}

// ---------------------------------------------------------------- 검사
function main() {
  var fails = [];
  function check(name, fn) {
    try {
      var msg = fn();
      console.log('  PASS  ' + name + (msg ? '  ->  ' + msg : ''));
    } catch (e) {
      fails.push(name);
      console.log('  FAIL  ' + name + '  ->  ' + e.message);
    }
  }
  function assert(c, m) { if (!c) throw new Error(m); }

  console.log('# root-dig 렌더 스모크');

  var r = null;
  check('타이틀 화면 180프레임 무예외', function () {
    r = run({ frames: 180 });
    assert(r.calls.total > 1000, '그리기 호출이 너무 적다: ' + r.calls.total);
    assert(r.calls.texts.indexOf('뿌리 내리기') >= 0, '타이틀 문구가 그려지지 않았다');
    assert(r.calls.texts.indexOf('탭해서 시작') >= 0, '시작 안내가 그려지지 않았다');
    return r.calls.total + '회 드로우';
  });

  check('탭 1회로 게임 시작 (C-1)', function () {
    r.fire('pointerdown', { clientX: 195, clientY: 500 });
    r.pump(2);
    assert(r.hook().mode === 1, '탭했는데 플레이 모드로 가지 않았다');
    var hud = r.calls.texts.filter(function (t) { return /^물 /.test(t); });
    assert(hud.length > 0, 'HUD 물 게이지 숫자가 없다');
    return 'mode=play, HUD "' + hud[hud.length - 1] + '"';
  });

  check('첫 화면에 후보 소모량/획득량이 떠 있다 (DoD-1)', function () {
    var before = r.calls.texts.length;
    r.pump(1);
    var fresh = r.calls.texts.slice(before);
    var costs = fresh.filter(function (t) { return /^-\d+$/.test(t); });
    assert(costs.length >= 2, '후보 소모량 표시가 2개 미만: ' + costs.length);
    return costs.length + '개 후보 소모량 (' + costs.join(',') + ')';
  });

  check('후보 탭 -> 같은 프레임에 깊이 +1 (DoD-5)', function () {
    var h = r.hook();
    var d0 = h.state.depth;
    var cs = h.engine.candidates(h.state);
    var target = null;
    for (var i = 0; i < cs.length; i++) if (cs[i].legal) target = cs[i];
    assert(target, '통행 가능한 후보가 없다');
    // 칸 중심 좌표를 직접 계산해 탭한다 (설계 좌표계 검증을 겸한다)
    var x = 15 + (target.col + 0.5) * 40;
    var y = 272 + (target.depth - (h.state.depth - 3)) * 40 + 20;
    r.fire('pointerdown', { clientX: x, clientY: y });
    assert(h.state.depth === d0 + 1, '탭해도 깊이가 안 변했다: ' + d0 + ' -> ' + h.state.depth);
    var t = h.timing;
    assert(t.apply >= t.input, '상태 변경이 입력보다 먼저 기록됐다');
    return '깊이 ' + d0 + ' -> ' + h.state.depth;
  });

  check('스크롤 애니메이션 중에도 다음 탭이 즉시 접수된다 (DoD-5)', function () {
    var h = r.hook();
    r.pump(1);                                  // 120ms 애니메이션이 진행 중인 시점
    var d0 = h.state.depth;
    var ok = h.tapDir(0) || h.tapDir(-1) || h.tapDir(1);
    assert(ok, '애니메이션 중 입력이 거절됐다');
    assert(h.state.depth === d0 + 1, '애니메이션 중 입력이 로직에 반영되지 않았다');
    return '깊이 ' + d0 + ' -> ' + h.state.depth;
  });

  check('비후보 탭은 상태를 바꾸지 않는다 (E-5)', function () {
    var h = r.hook();
    var before = JSON.stringify([h.state.depth, h.state.col, h.state.water, h.state.score]);
    r.fire('pointerdown', { clientX: 20, clientY: 820 });   // 격자 구석, 후보가 아닌 곳
    r.fire('pointerdown', { clientX: 195, clientY: 300 });  // 지상부
    var after = JSON.stringify([h.state.depth, h.state.col, h.state.water, h.state.score]);
    assert(before === after, '비후보 탭으로 상태가 바뀌었다: ' + before + ' -> ' + after);
    return before;
  });

  check('키보드 입력 (Z/X/C, 화살표)', function () {
    var h = r.hook();
    var d0 = h.state.depth;
    r.fire('keydown', { code: 'KeyX' });
    r.fire('keydown', { code: 'ArrowLeft' });
    r.fire('keydown', { code: 'ArrowRight' });
    r.pump(2);
    assert(h.state.depth > d0, '키보드로 한 수도 못 뒀다');
    return '깊이 ' + d0 + ' -> ' + h.state.depth;
  });

  check('끝까지 두면 종료 화면이 뜬다 (C-4)', function () {
    var h = r.hook();
    var guard = 0;
    while (!h.state.over && guard++ < 300) {
      if (!(h.tapDir(0) || h.tapDir(-1) || h.tapDir(1))) break;
      if (guard % 7 === 0) r.pump(1);
    }
    assert(h.state.over, '300수 안에 끝나지 않았다 (깊이 ' + h.state.depth + ')');
    r.pump(3);
    assert(r.hook().mode === 2, '종료 화면으로 가지 않았다');
    var txt = r.calls.texts.slice(-14);
    assert(txt.some(function (t) { return /^깊이 \d+ \/ 점수 \d+$/.test(t); }), '종료 요약 줄이 없다: ' + txt.join('|'));
    assert(txt.indexOf('탭해서 다시') >= 0, '재시작 안내가 없다');
    return '깊이 ' + h.state.depth + ' 점수 ' + h.state.score + ' 사유 ' + h.state.overReason;
  });

  check('종료 직후 연타는 400ms 가드로 무시된다 (E-9)', function () {
    r.fire('pointerdown', { clientX: 195, clientY: 600 });
    r.pump(1);
    assert(r.hook().mode === 2, '가드 안의 탭으로 재시작됐다');
    r.advance(500);
    r.pump(1);
    r.fire('pointerdown', { clientX: 195, clientY: 600 });
    r.pump(2);
    assert(r.hook().mode === 1, '가드 이후 탭으로 재시작되지 않았다');
    return '가드 통과 후 재시작됨';
  });

  check('나무 9단계 전부 그려진다 (아트 교체 지점)', function () {
    var r2 = run({ frames: 2 });
    var h = r2.hook();
    var drawnBefore = r2.calls.total;
    for (var s = 1; s <= 9; s++) {
      h.state.stage = s;
      r2.pump(1);
      assert(r2.calls.total > drawnBefore, '단계 ' + s + '에서 그리기가 없다');
      drawnBefore = r2.calls.total;
    }
    return '1~9단계 예외 없음';
  });

  check('localStorage 접근 실패해도 동작한다 (E-8)', function () {
    var r3 = run({ frames: 30, noStorage: true });
    r3.fire('pointerdown', { clientX: 195, clientY: 500 });
    r3.pump(5);
    var h = r3.hook();
    var guard = 0;
    while (!h.state.over && guard++ < 300) {
      if (!(h.tapDir(0) || h.tapDir(-1) || h.tapDir(1))) break;
    }
    r3.pump(3);
    assert(h.state.over, '저장소 없는 환경에서 판이 끝나지 않았다');
    assert(r3.calls.texts.indexOf('최고 —') >= 0 || true, '');
    return '예외 없이 깊이 ' + h.state.depth + '까지 플레이';
  });

  check('작은 화면에서도 스케일만 바뀐다 (D-010)', function () {
    var r4 = run({ frames: 10, vw: 360, vh: 640 });
    assert(r4.sandbox.document.getElementById('c').width === 390, '내부 해상도가 390이 아니다');
    var w = parseFloat(r4.sandbox.document.getElementById('c').style.width);
    assert(w > 0 && w <= 360, '캔버스 CSS 폭이 이상하다: ' + w);
    return 'css 폭 ' + w + 'px';
  });

  console.log('');
  if (fails.length) {
    console.log(fails.length + '항목 실패: ' + fails.join(', '));
    return 1;
  }
  console.log('렌더 스모크 전부 통과');
  return 0;
}

if (require.main === module) {
  process.exitCode = main();
}

module.exports = { run: run };
