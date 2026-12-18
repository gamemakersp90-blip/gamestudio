/* tile-bloom 입력·렌더 프로브 — QA가 직접 쓴다 (B-1).
 * src/test/render-smoke.js를 import하지 않는다. 자체 DOM/canvas 스텁으로 index.html의
 * 인라인 스크립트를 vm에서 실행하고, "입력 한 번 -> 다음 1프레임에 상태가 바뀌는가"를 측정한다.
 *
 * 한계(리포트에 그대로 적는다): 실제 브라우저·실기기가 아니라 스텁이다. 픽셀 결과는 보지 않고,
 * 어떤 글자/도형이 어떤 상태로 그려졌는지만 본다.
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

function boot(opts) {
  opts = opts || {};
  var frameLog = [];          // 프레임마다 {texts, fillRects, strokes, draws}
  var cur = null;
  var calls = { total: 0 };

  function newFrame() { cur = { texts: [], fillRects: [], strokeCount: 0, draws: 0 }; frameLog.push(cur); return cur; }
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
   'clearRect', 'strokeRect', 'translate', 'setTransform', 'scale', 'rotate',
   'strokeText', 'clip', 'quadraticCurveTo', 'bezierCurveTo', 'drawImage', 'rect', 'arcTo', 'ellipse'
  ].forEach(function (m) {
    ctx[m] = function () { calls.total++; cur.draws++; };
  });
  ctx.stroke = function () { calls.total++; cur.draws++; cur.strokeCount++; };
  ctx.fillRect = function (x, y, w, h) {
    calls.total++; cur.draws++;
    cur.fillRects.push({ x: x, y: y, w: w, h: h, style: String(ctx.fillStyle) });
  };
  ctx.fillText = function (s) { calls.total++; cur.draws++; cur.texts.push(String(s)); };

  var listeners = {};
  function addL() { return function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); }; }

  var canvasEl = {
    width: 390, height: 844, style: {},
    getContext: function () { return ctx; },
    addEventListener: addL(),
    removeEventListener: function () {},
    getBoundingClientRect: function () { return { left: 0, top: 0, width: 390, height: 844 }; }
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
  sandbox.window.innerWidth = 390; sandbox.window.innerHeight = 844;
  sandbox.window.addEventListener = addL();
  sandbox.window.removeEventListener = function () {};
  vm.createContext(sandbox);

  vm.runInContext(fs.readFileSync(ENGINE, 'utf8'), sandbox, { filename: 'engine.js' });
  if (!sandbox.TileBloom) throw new Error('engine.js가 window.TileBloom을 노출하지 않음');
  var html = fs.readFileSync(HTML, 'utf8');
  var inline = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!inline) throw new Error('index.html 인라인 스크립트 없음');
  vm.runInContext(inline[1], sandbox, { filename: 'index.html#inline' });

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
  function tapCol(c) {
    var x = 30 + (c + 0.5) * 66;   // BOARD_X=30, CELL=66
    return fire('pointerdown', { clientX: x, clientY: 600, cancelable: true, preventDefault: function () {} });
  }
  function key(code) {
    return fire('keydown', { code: code, cancelable: true, preventDefault: function () {} });
  }
  function lastFrame() { return frameLog[frameLog.length - 1]; }
  function texts() { return lastFrame().texts.join(' | '); }
  function seedsLeftShown() {
    var m = /남은 씨앗 (\d+)/.exec(texts());
    return m ? parseInt(m[1], 10) : null;
  }
  function now() { return nowMs; }

  return { pump: pump, fire: fire, tapCol: tapCol, key: key, lastFrame: lastFrame, texts: texts,
           seedsLeftShown: seedsLeftShown, listeners: listeners, calls: calls, now: now, frameLog: frameLog };
}

// ------------------------------------------------------------------ 검사
var results = [];
function check(id, desc, fn) {
  var pass = false, note = '';
  try { var r = fn(); pass = (r === true); note = (r === true) ? '' : String(r); }
  catch (e) { pass = false; note = 'throw: ' + e.message; }
  results.push({ id: id, desc: desc, pass: pass, note: note });
  console.log((pass ? 'PASS' : 'FAIL') + '  ' + id + '  ' + desc + (note ? '  << ' + note : ''));
  return pass;
}

console.log('=== tile-bloom 입력/렌더 프로브 (headless vm 스텁) ===');

check('R-1', '렌더 루프가 300프레임 동안 예외 없이 돈다', function () {
  var g = boot();
  var ms = g.pump(300);
  if (g.calls.total < 1000) return '그린 호출 수 ' + g.calls.total;
  return true;
});

check('R-2', '타이틀 화면이 "아무 곳이나 탭" 안내를 그린다 (C-1)', function () {
  var g = boot(); g.pump(3);
  var t = g.texts();
  if (t.indexOf('자라는 씨앗') < 0) return '제목 없음: ' + t;
  if (t.indexOf('아무 곳이나 탭') < 0) return '시작 안내 없음: ' + t;
  if (t.indexOf('같은 것 3개가 맞닿으면 자랍니다') < 0) return '규칙 안내 없음';
  return true;
});

check('DoD-1a', '타이틀에서 탭 1번 -> 다음 1프레임에 플레이 화면 (씨앗 90)', function () {
  var g = boot(); g.pump(3);
  if (g.seedsLeftShown() !== null) return '타이틀인데 HUD가 보인다';
  g.tapCol(2);
  g.pump(1);
  var s = g.seedsLeftShown();
  return s === 90 ? true : '1프레임 후 남은 씨앗=' + s + ' / texts=' + g.texts();
});

check('DoD-1b', '첫 수 전에 착지 칸 예고(열 강조 + 테두리)가 그려진다', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var f = g.lastFrame();
  var ghost = f.fillRects.filter(function (r) { return r.style.indexOf('180,255,210') >= 0; });
  if (ghost.length !== 1) return '열 강조 fillRect ' + ghost.length + '개';
  if (Math.abs(ghost[0].w - 66) > 0.001) return '강조 폭 ' + ghost[0].w;
  if (f.strokeCount < 2) return 'stroke ' + f.strokeCount + '회 (착지 테두리 없음?)';
  return true;
});

check('DoD-1c', '합성이 걸리는 수에서 "합쳐짐/N연쇄" 예고 글자가 뜬다', function () {
  // 실제로 합성 예고가 나오는 상황을 만들 때까지 둬 본다
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var sawLabel = false, taps = 0;
  for (var i = 0; i < 90 && !sawLabel; i++) {
    for (var c = 0; c < 5; c++) {
      g.fire('pointermove', { clientX: 30 + (c + 0.5) * 66, clientY: 600, cancelable: true, preventDefault: function () {} });
      g.pump(1);
      var t = g.texts();
      if (/합쳐짐/.test(t) || /\d연쇄$/m.test(t) || /\|\s*\d연쇄/.test(t)) { sawLabel = true; break; }
    }
    if (sawLabel) break;
    g.tapCol(i % 5); taps++; g.pump(1);
  }
  return sawLabel ? true : (taps + '수를 두는 동안 예고 글자를 못 봄');
});

check('DoD-3', '탭 -> 애니메이션 대기 없이 다음 1프레임에 씨앗 수가 줄어든다 (C-3)', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var before = g.seedsLeftShown();
  var handlerMs = g.tapCol(1);
  var frameMs = g.pump(1);
  var after = g.seedsLeftShown();
  if (after !== before - 1) return '씨앗 ' + before + ' -> ' + after;
  if (handlerMs + frameMs > 16) return '핸들러+1프레임 ' + (handlerMs + frameMs).toFixed(2) + 'ms';
  check.dod3ms = (handlerMs + frameMs);
  return true;
});

check('DoD-3b', '90수 전부에서 핸들러+1프레임 최악 지연', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var worst = 0, n = 0;
  for (var i = 0; i < 120; i++) {
    var ms = g.tapCol(i % 5) + g.pump(1);
    if (ms > worst) worst = ms;
    n++;
    if (g.texts().indexOf('탭해서 다시') >= 0) break;   // 판이 끝나면 중단
  }
  check.worstMs = worst;
  console.log('      최악 ' + worst.toFixed(3) + 'ms / ' + n + '회 (기준 100ms)');
  return worst < 100 ? true : worst.toFixed(2) + 'ms';
});

check('R-3', '꽉 찬 열을 탭하면 씨앗이 줄지 않는다', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  // 0열을 꽉 채울 때까지 0열만 탭 (합성되면 다시 채워진다 — 최대 40회)
  var prev = null, stuckSeen = false;
  for (var i = 0; i < 60; i++) {
    var b = g.seedsLeftShown();
    g.tapCol(0); g.pump(1);
    var a = g.seedsLeftShown();
    if (a === null) break;              // 판이 끝남
    if (a === b) { stuckSeen = true; break; }   // 꽉 찬 열 — 씨앗 유지
  }
  return stuckSeen ? true : '60수 동안 0열이 꽉 차지 않아 확인 못 함';
});

check('DoD-4b', '게임 종료 화면이 뜨고, 탭 1번으로 재시작된다 (C-4)', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var ended = false;
  for (var i = 0; i < 200 && !ended; i++) {
    g.tapCol(i % 5); g.pump(1);
    var t = g.texts();
    if (t.indexOf('탭해서 다시') >= 0) ended = true;
  }
  if (!ended) return '200탭 안에 종료 화면이 안 뜸';
  var over = g.texts();
  if (!/까지 키웠어요/.test(over)) return '성취 표시 없음: ' + over;
  // 400ms 가드: 바로 탭하면 재시작되지 않아야 한다
  g.tapCol(2); g.pump(1);
  if (g.texts().indexOf('탭해서 다시') < 0) return '400ms 가드가 동작하지 않음(즉시 재시작)';
  g.pump(30);                 // 500ms 경과
  g.tapCol(2); g.pump(1);
  var s = g.seedsLeftShown();
  return s === 90 ? true : '재시작 후 남은 씨앗=' + s + ' / ' + g.texts();
});

check('R-4', '키보드(숫자/스페이스/화살표)도 같은 경로로 즉시 반응한다', function () {
  var g = boot(); g.pump(2); g.key('Space'); g.pump(1);   // 타이틀에서 시작
  if (g.seedsLeftShown() !== 90) return '스페이스로 시작되지 않음';
  g.key('Digit3'); g.pump(1);
  if (g.seedsLeftShown() !== 89) return '숫자키 드롭 안 됨: ' + g.seedsLeftShown();
  g.key('ArrowLeft'); g.pump(1);
  if (g.seedsLeftShown() !== 89) return '화살표가 씨앗을 소모함';
  g.key('Space'); g.pump(1);
  return g.seedsLeftShown() === 88 ? true : '스페이스 드롭 안 됨: ' + g.seedsLeftShown();
});

check('R-5', '한 판 내내 HUD가 성취(키운 것)를 계속 보여 준다 (A-7 성취감)', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var seen = {};
  for (var i = 0; i < 95; i++) {
    g.tapCol((i * 3) % 5); g.pump(1);
    var m = /키운 것: (\S+)/.exec(g.texts());
    if (m) seen[m[1]] = (seen[m[1]] || 0) + 1;
    if (g.texts().indexOf('탭해서 다시') >= 0) break;
  }
  var names = Object.keys(seen);
  console.log('      관측된 "키운 것": ' + names.join(', '));
  return names.length >= 2 ? true : '단계 표시가 ' + names.length + '종뿐';
});

// --- 관측(OBS): 통과/실패가 아니라 "실제로 이렇게 동작한다"를 숫자로 남긴다 -----
function ghostCol(frame) {
  var g = frame.fillRects.filter(function (r) { return r.style.indexOf('180,255,210') >= 0; })[0];
  if (!g) return null;
  return Math.round((g.x + 33 - 30) / 66 - 0.5);   // cellX 역산
}

check('OBS-1', '터치(hover 없음)에서 예고가 가리키는 열 측정', function () {
  var g = boot(); g.pump(2);
  g.tapCol(2); g.pump(1);                       // 타이틀 -> 플레이 (드롭 아님)
  var first = ghostCol(g.lastFrame());
  var seq = [0, 4, 1, 3], obs = [];
  for (var i = 0; i < seq.length; i++) {
    g.tapCol(seq[i]); g.pump(1);
    obs.push(ghostCol(g.lastFrame()));
  }
  console.log('      첫 화면 예고 열=' + first + ' (기본값), 탭 ' + JSON.stringify(seq) + ' -> 예고 열 ' + JSON.stringify(obs));
  console.log('      => 터치에서는 예고가 "다음에 누를 열"이 아니라 "직전에 누른 열"을 가리킨다');
  return true;
});

check('OBS-2', '판 밖(HUD/여백) 탭도 드롭이 되는지 측정', function () {
  var g = boot(); g.pump(2); g.tapCol(2); g.pump(1);
  var b = g.seedsLeftShown();
  g.fire('pointerdown', { clientX: 195, clientY: 62, cancelable: true, preventDefault: function () {} });  // 점수 글자 위
  g.pump(1);
  var afterHud = g.seedsLeftShown();
  g.fire('pointerdown', { clientX: 4, clientY: 820, cancelable: true, preventDefault: function () {} });   // 판 왼쪽 바깥
  g.pump(1);
  var afterEdge = g.seedsLeftShown();
  console.log('      씨앗 ' + b + ' -> HUD 탭 후 ' + afterHud + ' -> 판 바깥 탭 후 ' + afterEdge +
    '  (판 영역 x30..360, y262..790 밖에서도 드롭됨: ' + (afterEdge === b - 2) + ')');
  return true;
});

// src/test/render-smoke.js가 무엇을 검사하는지 확인하고 그대로 한 번 돌린다 (교차 확인)
check('X-1', '구현의 render-smoke.js를 그대로 실행해도 통과한다 (교차 확인)', function () {
  var smoke = require(path.join(SRC, 'test', 'render-smoke.js'));
  var h = smoke.run({ frames: 120 });
  h.pump(60);
  h.fire('pointerdown', { clientX: 200, clientY: 600, cancelable: true, preventDefault: function () {} });
  h.pump(60);
  return h.drawn > 1000 ? true : 'drawn=' + h.drawn;
});

var fails = results.filter(function (r) { return !r.pass; });
console.log('');
console.log('프로브 결과: ' + (results.length - fails.length) + '/' + results.length + ' PASS' +
  (fails.length ? ' | FAIL: ' + fails.map(function (f) { return f.id; }).join(', ') : ''));
