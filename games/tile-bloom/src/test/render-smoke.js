/* 렌더러 무결성 검사 — 브라우저 없이 index.html의 스크립트를 실제로 실행한다.
 * DOM과 canvas 2D 컨텍스트를 흉내 내어 그리기 코드를 전부 돌려 보고,
 * 예외·오타·없는 함수 호출을 잡는다. 의존성 설치는 필요 없다.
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
  // 그리기 메서드는 전부 호출 횟수만 센다
  ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill',
   'stroke', 'fillRect', 'clearRect', 'strokeRect', 'translate', 'setTransform',
   'scale', 'rotate', 'fillText', 'strokeText', 'clip', 'quadraticCurveTo',
   'bezierCurveTo', 'drawImage', 'rect', 'arcTo', 'ellipse'
  ].forEach(function (m) {
    ctx[m] = function () { calls[m] = (calls[m] || 0) + 1; calls.total++; };
  });
  // 화면 전환을 확인하려면 어떤 글자가 그려졌는지 알아야 한다
  calls.texts = [];
  ctx.fillText = function (s) {
    calls.fillText = (calls.fillText || 0) + 1;
    calls.total++;
    calls.texts.push(String(s));
  };
  // 스타일 속성은 자유롭게 읽고 쓴다
  ['fillStyle', 'strokeStyle', 'lineWidth', 'font', 'textAlign', 'textBaseline',
   'globalAlpha', 'shadowColor', 'shadowBlur', 'lineCap', 'lineJoin', 'globalCompositeOperation'
  ].forEach(function (p) { ctx[p] = ''; });
  return ctx;
}

/** 렌더러를 N프레임 돌린다. @returns {object} {calls, frames, listeners, ctx} */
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

  function addL(target) {
    return function (type, fn) {
      (listeners[type] = listeners[type] || []).push(fn);
    };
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
  if (!sandbox.TileBloom) throw new Error('engine.js가 window.TileBloom을 노출하지 않았다');

  // 2) index.html에서 인라인 스크립트를 꺼내 실행한다
  var html = fs.readFileSync(HTML, 'utf8');
  var inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!inline) throw new Error('index.html에서 인라인 스크립트를 찾지 못했다');
  vm.runInContext(inline[1], sandbox, { filename: 'index.html#inline' });

  function fire(type, ev) {
    var ls = listeners[type] || [];
    for (var i = 0; i < ls.length; i++) ls[i](ev || { preventDefault: function () {}, cancelable: true, code: 'Space' });
  }

  function pump(n) {
    for (var i = 0; i < n; i++) {
      nowMs += 1000 / fps;
      var q = rafQueue; rafQueue = [];
      if (!q.length) throw new Error('프레임 ' + i + '에서 requestAnimationFrame이 다시 등록되지 않았다 (루프 끊김)');
      for (var j = 0; j < q.length; j++) q[j](nowMs);
    }
  }

  return {
    calls: calls, listeners: listeners, sandbox: sandbox,
    fire: fire, pump: pump,
    get drawn() { return calls.total; }
  };
}

module.exports = { run: run };

// 직접 실행하면 타이틀 → 플레이 → 입력까지 한 번 돌려 본다: node test/render-smoke.js
if (require.main === module) {
  var h = run();
  h.pump(60);                                   // 타이틀
  var titleDrawn = h.calls.total;
  var tap = function (type, x, y) {
    h.fire(type, { clientX: x, clientY: y, pointerId: 1, cancelable: true, preventDefault: function () {} });
  };
  tap('pointerdown', 195, 500);                 // 타이틀 탭 → 시작
  tap('pointerup', 195, 500);
  h.pump(30);
  for (var i = 0; i < 30; i++) {                // 한 손가락 제스처로 30수
    var x = 50 + (i % 5) * 66;
    tap('pointerdown', x, 700);
    h.pump(1);
    tap('pointerup', x, 700);
    h.pump(2);
  }
  h.fire('keydown', { code: 'ArrowLeft', preventDefault: function () {} });
  h.fire('keydown', { code: 'Space', preventDefault: function () {} });
  h.pump(60);
  if (h.calls.total <= titleDrawn) throw new Error('플레이 중에 그리기가 멈췄다');
  if (!h.calls.texts.length) throw new Error('글자를 하나도 그리지 않았다');
  console.log('render-smoke: 예외 없이 통과 (그리기 호출 ' + h.calls.total + '회)');
}
