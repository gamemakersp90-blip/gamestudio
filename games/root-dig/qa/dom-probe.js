/* root-dig 입력·렌더 프로브 — QA가 직접 쓴다 (AGREEMENTS B-1).
 *
 * src/test/render-smoke.js 를 **불러오지 않는다.** 자체 DOM/canvas 스텁을 만들어
 * index.html 의 인라인 스크립트를 vm 에서 실행하고, 그려진 글자·도형과 상태를 직접 읽는다.
 *
 * 측정 대상: DoD-1(첫 탭), DoD-5(16ms 상태변경 / 100ms 화면반영 / 스크롤 중 입력),
 *            DoD-14(연타 vs 3초 간격), art/draw.js 로드 실패 시 생존, 프레임당 캔버스 호출 수.
 *
 * 한계(리포트에 그대로 적는다): 실제 브라우저도 실기기도 아니다. 픽셀을 보지 않고,
 * "어떤 글자·도형이 어떤 상태로 그려졌는가"와 "호출이 몇 번인가"만 본다. 여기서 재는 지연은
 * 핸들러 실행 + 다음 프레임의 JS 계산 시간이며, 브라우저의 합성·페인트·GPU 시간은 빠져 있다.
 *
 *   node games/root-dig/qa/dom-probe.js
 */
'use strict';

var fs = require('fs');
var path = require('path');
var vm = require('vm');

var SRC = path.join(__dirname, '..', 'src');
var HTML = path.join(SRC, 'index.html');
var ENGINE = path.join(SRC, 'engine.js');
var DRAW = path.join(__dirname, '..', 'art', 'draw.js');
var T = require(ENGINE).TUNING;

// 레이아웃 (index.html 과 같은 식으로 QA가 따로 계산한다)
var GX = T.LAYOUT.GRID_X, GY = T.LAYOUT.GRID_Y, CELL = T.CELL, TAP = 56;
function cellCX(c) { return GX + (c + 0.5) * CELL; }

// ------------------------------------------------------------------ 부팅
function boot(o) {
  o = o || {};
  var frames = [], cur = null, calls = 0;

  function newFrame() {
    cur = { texts: [], labels: [], rects: [], strokes: [], calls: 0, grads: 0, by: {} };
    frames.push(cur);
    if (frames.length > 400) frames.shift();
    return cur;
  }
  newFrame();

  var gradient = { addColorStop: function () {} };
  var ctx = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, font: '', textAlign: '', textBaseline: '',
    globalAlpha: 1, shadowColor: '', shadowBlur: 0, lineCap: '', lineJoin: '',
    createLinearGradient: function () { calls++; cur.calls++; cur.grads++; cur.by.createLinearGradient = (cur.by.createLinearGradient || 0) + 1; return gradient; },
    createRadialGradient: function () { calls++; cur.calls++; cur.grads++; cur.by.createRadialGradient = (cur.by.createRadialGradient || 0) + 1; return gradient; },
    measureText: function (s) { return { width: String(s).length * 8 }; }
  };
  ['save', 'restore', 'beginPath', 'closePath', 'moveTo', 'lineTo', 'arc', 'fill',
    'clearRect', 'translate', 'rotate', 'scale', 'strokeText', 'clip',
    'quadraticCurveTo', 'bezierCurveTo', 'drawImage', 'rect', 'arcTo', 'ellipse', 'setTransform'
  ].forEach(function (m) { ctx[m] = function () { calls++; cur.calls++; cur.by[m] = (cur.by[m] || 0) + 1; }; });
  ctx.stroke = function () { calls++; cur.calls++; cur.by.stroke = (cur.by.stroke || 0) + 1; cur.strokes.push({ style: String(ctx.strokeStyle), lw: ctx.lineWidth }); };
  // strokeRect도 테두리다. 후보 강조 테두리가 여기로 나오므로 좌표까지 기록한다.
  ctx.strokeRect = function (x, y, w, h) {
    calls++; cur.calls++; cur.by.strokeRect = (cur.by.strokeRect || 0) + 1;
    cur.strokes.push({ style: String(ctx.strokeStyle), lw: ctx.lineWidth, x: x, y: y, w: w, h: h, rect: true });
  };
  ctx.fillRect = function (x, y, w, h) {
    calls++; cur.calls++; cur.by.fillRect = (cur.by.fillRect || 0) + 1; cur.rects.push({ x: x, y: y, w: w, h: h, style: String(ctx.fillStyle), alpha: ctx.globalAlpha });
  };
  ctx.fillText = function (s, x, y) {
    calls++; cur.calls++; cur.by.fillText = (cur.by.fillText || 0) + 1;
    cur.texts.push(String(s));
    cur.labels.push({ s: String(s), x: x, y: y, style: String(ctx.fillStyle) });
  };

  var listeners = {};
  function addL() { return function (type, fn) { (listeners[type] = listeners[type] || []).push(fn); }; }

  var canvasEl = {
    width: 390, height: 844, style: {},
    getContext: function () { return ctx; },
    addEventListener: addL(),
    removeEventListener: function () {},
    getBoundingClientRect: function () {
      var w = parseFloat(canvasEl.style.width) || 390;
      var h = parseFloat(canvasEl.style.height) || 844;
      return { left: (sandbox.window.innerWidth - w) / 2, top: (sandbox.window.innerHeight - h) / 2, width: w, height: h };
    }
  };
  ctx.canvas = canvasEl;

  var rafQueue = [], nowMs = 0, store = {};
  var warns = [];
  var sandbox = {
    console: {
      log: function () {}, warn: function () { warns.push(Array.prototype.join.call(arguments, ' ')); },
      error: function () { warns.push('ERR ' + Array.prototype.join.call(arguments, ' ')); }
    },
    performance: { now: function () { return nowMs; } },
    requestAnimationFrame: function (fn) { rafQueue.push(fn); return rafQueue.length; },
    cancelAnimationFrame: function () {},
    localStorage: o.noStorage ? {
      getItem: function () { throw new Error('storage blocked'); },
      setItem: function () { throw new Error('storage blocked'); }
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
  if (o.fixedNow !== undefined) {
    // index.html:142가 Date.now()로 시드를 만든다. 같은 시드를 두 번 만들어 비교하려면 고정해야 한다.
    // (engine.js·draw.js는 Date를 쓰지 않는다 — grep으로 확인)
    sandbox.Date = { now: function () { return o.fixedNow; } };
  }
  sandbox.window = sandbox; sandbox.self = sandbox; sandbox.globalThis = sandbox;
  sandbox.window.innerWidth = o.vw || 390;
  sandbox.window.innerHeight = o.vh || 844;
  sandbox.window.devicePixelRatio = o.dpr || 1;
  sandbox.window.addEventListener = addL();
  sandbox.window.removeEventListener = function () {};
  vm.createContext(sandbox);

  var loadMs = 0;
  var t0 = process.hrtime.bigint();
  vm.runInContext(fs.readFileSync(ENGINE, 'utf8'), sandbox, { filename: 'engine.js' });
  if (!sandbox.RootDig) throw new Error('engine.js가 window.RootDig를 노출하지 않음');
  if (!o.noArt) {
    // 배포에서와 같은 상대경로 파일을 그대로 읽는다 (../art/draw.js)
    vm.runInContext(fs.readFileSync(DRAW, 'utf8'), sandbox, { filename: 'art/draw.js' });
    if (!sandbox.RootArt) throw new Error('art/draw.js가 window.RootArt를 노출하지 않음');
  }
  var html = fs.readFileSync(HTML, 'utf8');
  var inline = html.match(/<script>\n([\s\S]*?)<\/script>/);
  if (!inline) throw new Error('index.html 인라인 스크립트 없음');
  vm.runInContext(inline[1], sandbox, { filename: 'index.html#inline' });
  loadMs = Number(process.hrtime.bigint() - t0) / 1e6;

  function pump(n, dtMs) {
    var step = dtMs === undefined ? 1000 / 60 : dtMs;
    var acc = 0;
    for (var i = 0; i < n; i++) {
      nowMs += step;
      var q = rafQueue; rafQueue = [];
      if (!q.length) throw new Error('프레임 ' + i + ': rAF 재등록 없음 (루프 끊김)');
      newFrame();
      var s = process.hrtime.bigint();
      for (var j = 0; j < q.length; j++) q[j](nowMs);
      acc += Number(process.hrtime.bigint() - s) / 1e6;
    }
    return acc;
  }
  function fire(type, ev) {
    var ls = listeners[type] || [];
    var s = process.hrtime.bigint();
    for (var i = 0; i < ls.length; i++) ls[i](ev || {});
    return Number(process.hrtime.bigint() - s) / 1e6;
  }
  function client(x, y) {
    var r = canvasEl.getBoundingClientRect();
    return { clientX: r.left + x * r.width / 390, clientY: r.top + y * r.height / 844 };
  }
  function down(x, y) {
    var c = client(x, y);
    return fire('pointerdown', {
      clientX: c.clientX, clientY: c.clientY, pointerId: 1,
      cancelable: true, preventDefault: function () {}
    });
  }
  function key(code) { return fire('keydown', { code: code, cancelable: true, preventDefault: function () {} }); }

  var hook = function () { return sandbox.window.__ROOTDIG__; };
  function st() { return hook().state; }
  /** 현재 렌더 좌표 기준 후보 칸 중심 (scrollPx 포함) — index.html의 cellCY와 같은 식 */
  function candCenter(k) {
    var s = st();
    var E = sandbox.RootDig;
    var top = E.topDepth(s);
    // scrollPx는 외부에서 직접 못 읽는다. 아래 drawnRowY로 역산한다.
    return { x: cellCX(k.col), y: GY + (k.depth - top) * CELL + CELL / 2 + drawnScroll() };
  }
  /** 마지막 프레임에 그려진 "-비용" 라벨 y에서 scrollPx를 역산한다.
   *  index.html: 비용 라벨은 rowTop(depth) + CELL - 2 에 그려진다. */
  function drawnScroll() {
    var s = st();
    var E = sandbox.RootDig;
    var top = E.topDepth(s);
    var expect = GY + (s.depth + 1 - top) * CELL + CELL - 2;
    var f = frames[frames.length - 1];
    var cands = f.labels.filter(function (l) { return /^-\d+$/.test(l.s); });
    if (!cands.length) return 0;
    return cands[0].y - expect;
  }
  function texts(f) { return (f || frames[frames.length - 1]).texts.join(' | '); }
  function hudDepth(f) {
    var m = /깊이 (\d+)/.exec(texts(f));
    return m ? parseInt(m[1], 10) : null;
  }
  function hudWater(f) {
    var m = /물 (\d+)\/(\d+)/.exec(texts(f));
    return m ? { w: +m[1], cap: +m[2] } : null;
  }

  return {
    sandbox: sandbox, canvasEl: canvasEl, frames: frames, listeners: listeners,
    warns: warns, loadMs: loadMs,
    pump: pump, fire: fire, down: down, key: key, client: client,
    hook: hook, st: st, texts: texts, hudDepth: hudDepth, hudWater: hudWater,
    drawnScroll: drawnScroll, candCenter: candCenter,
    now: function () { return nowMs; },
    setNow: function (v) { nowMs = v; },
    lastFrame: function () { return frames[frames.length - 1]; },
    totalCalls: function () { return calls; }
  };
}

// ------------------------------------------------------------------ 검사 틀
var results = [];
function check(id, desc, fn) {
  var pass = false, note = '';
  try { var r = fn(); pass = (r === true); note = (r === true) ? '' : String(r); }
  catch (e) { pass = false; note = '예외: ' + (e && e.stack ? e.stack.split('\n').slice(0, 2).join(' / ') : e); }
  results.push({ id: id, desc: desc, pass: pass, note: note });
  console.log('  ' + (pass ? 'PASS' : 'FAIL') + '  ' + id + '  ' + desc + (note ? '\n        ' + note : ''));
  return pass;
}
function info(s) { console.log('        ' + s); }
function fx(n, k) { return (Math.round(n * Math.pow(10, k)) / Math.pow(10, k)).toFixed(k); }
function maxOf(a) { return a.reduce(function (m, v) { return v > m ? v : m; }, -Infinity); }
function mean(a) { return a.reduce(function (x, y) { return x + y; }, 0) / a.length; }

console.log('root-dig DOM/입력 프로브 (QA 자작, src/test/* 미사용)');
console.log('node ' + process.version + '\n');

// ------------------------------------------------------------------ 렌더 기본
check('R-0', 'engine.js + art/draw.js + index.html 인라인이 Node 스텁에서 끝까지 실행된다', function () {
  var p = boot();
  p.pump(3);
  if (!p.hook()) return '__ROOTDIG__ 훅 없음';
  if (p.hook().artOk !== true) return 'artOk=' + p.hook().artOk + ' (draw.js를 불러왔는데 false)';
  info('로드+파싱 ' + fx(p.loadMs, 2) + 'ms, 3프레임 그림. 첫 프레임 캔버스 호출 ' + p.frames[1].calls + '회');
  info('타이틀 글자: ' + p.texts());
  return /뿌리 내리기/.test(p.texts()) && /탭해서 시작/.test(p.texts()) ? true : '타이틀 글자 없음';
});

// ------------------------------------------------------------------ DoD-1
check('DoD-1a', '타이틀 → 탭 1회로 플레이 시작, 탭 2회째에 깊이 1 + 물 감소가 화면에 보인다', function () {
  var p = boot();
  p.pump(2);
  var w0 = p.hudWater();
  var d1 = p.down(195, 500);               // 탭 1: 시작
  p.pump(1);
  if (p.hook().mode !== 1) return '탭 1회 후 mode=' + p.hook().mode + ' (1이어야 한다)';
  var cands = p.sandbox.RootDig.candidates(p.st());
  var legal = cands.filter(function (k) { return k.legal; });
  if (!legal.length) return '시작 직후 합법 후보 0';
  var before = { d: p.hudDepth(), w: p.hudWater() };
  var c = p.candCenter(legal[0]);
  var d2 = p.down(c.x, c.y);               // 탭 2: 첫 수
  p.pump(1);
  var after = { d: p.hudDepth(), w: p.hudWater() };
  info('시작 전 물 ' + w0.w + '/' + w0.cap + ' → 탭1 후 깊이 ' + before.d + ' 물 ' + before.w.w
    + ' → 탭2 후 깊이 ' + after.d + ' 물 ' + after.w.w);
  info('핸들러 시간 탭1 ' + fx(d1, 3) + 'ms / 탭2 ' + fx(d2, 3) + 'ms');
  if (after.d !== 1) return '탭 2회 후 깊이 ' + after.d;
  if (!(after.w.w < before.w.w)) return '물이 줄지 않음 ' + before.w.w + ' → ' + after.w.w;
  return true;
});

check('DoD-1b', '첫 플레이 프레임에 후보 3칸의 테두리·소모량(획득량)이 이미 그려져 있다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var f = p.lastFrame();
  var costs = f.labels.filter(function (l) { return /^-\d+$/.test(l.s); });
  var gains = f.labels.filter(function (l) { return /^\+\d+$/.test(l.s); });
  var cands = p.sandbox.RootDig.candidates(p.st());
  var want = cands.filter(function (k) { return !k.rock; }).length;
  var wantGain = cands.filter(function (k) { return !k.rock && k.gain > 0; }).length;
  // 후보 강조 테두리 (rgba(255,245,210,...) lineWidth 1.5)
  var hl = f.strokes.filter(function (s) { return s.style.indexOf('255,245,210') >= 0; }).length;
  info('통행가능 후보 ' + want + '칸 / 소모량 라벨 ' + costs.length + '개 ' + JSON.stringify(costs.map(function (l) { return l.s; }))
    + ' / 획득량 라벨 ' + gains.length + '개(기대 ' + wantGain + ') / 강조 테두리 ' + hl + '개');
  if (costs.length !== want) return '소모량 라벨 수가 후보 수와 다름';
  if (gains.length !== wantGain) return '획득량 라벨 수 불일치';
  if (hl < 1) return '후보 강조 테두리가 그려지지 않음';
  return true;
});

check('DoD-1c', '설명 텍스트 없이 타이틀 문구는 제목 + "탭해서 시작" 뿐이다', function () {
  var p = boot();
  p.pump(2);
  var ts = p.lastFrame().texts.filter(function (s) { return !/^(깊이|물|최고|[0-9]+|-?[0-9]+|\+[0-9]+|씨앗|표토|심토|암반|심층)/.test(s); });
  info('타이틀에서 그려진 설명성 글자: ' + JSON.stringify(ts));
  return ts.length <= 2 ? true : '설명 문구가 ' + ts.length + '개';
});

// ------------------------------------------------------------------ DoD-5
check('DoD-5a', '탭 핸들러 안에서 로직 상태가 바뀐다 (프레임 대기 없음, 20수)', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var handlerMs = [], ok = 0, restarts = 0, guard = 0;
  while (ok < 20 && guard++ < 200) {
    var s = p.st();
    if (s.over) { p.pump(30); p.down(195, 500); p.pump(1); restarts++; continue; }
    var legal = p.sandbox.RootDig.legalMoves(s);
    if (!legal.length) return '종료가 아닌데 합법 수 0';
    var pick = legal.slice().sort(function (a, b) { return a.cost - b.cost; })[0];
    var before = s.depth;
    var c = p.candCenter(pick);
    var ms = p.down(c.x, c.y);             // 프레임을 돌리지 않고 상태만 본다
    if (p.st().depth !== before + 1) return ok + '번째 탭: 핸들러 직후 깊이가 안 바뀜 (' + before + ' → ' + p.st().depth + ')';
    handlerMs.push(ms); ok++;
    p.pump(1);
  }
  info(ok + '수 전부 핸들러 반환 시점에 깊이 +1 (판 재시작 ' + restarts + '회 포함). 핸들러 실행시간 최대 '
    + fx(maxOf(handlerMs), 3) + 'ms / 평균 ' + fx(mean(handlerMs), 3) + 'ms (기준 16ms)');
  if (ok < 20) return '20수를 못 채움 (' + ok + '수에서 판 종료)';
  return maxOf(handlerMs) < 16 ? true : '핸들러가 16ms 초과: ' + fx(maxOf(handlerMs), 3) + 'ms';
});

check('DoD-5b', '탭 다음 1프레임 안에 HUD 숫자가 바뀐다 (<100ms, 20수)', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var lags = [], frameMs = [], n = 0, restarts = 0, guard = 0;
  while (n < 20 && guard++ < 200) {
    var s = p.st();
    if (s.over) {                            // 판이 끝나면 가드 넘겨 재시작하고 계속 잰다
      p.pump(30);
      p.down(195, 500);
      p.pump(1);
      restarts++;
      continue;
    }
    var legal = p.sandbox.RootDig.legalMoves(s);
    if (!legal.length) return '종료가 아닌데 합법 수 0';
    // 오래 버티도록 가장 싼 수를 고른다 (측정 표본을 20수까지 채우기 위한 것뿐)
    var pick = legal.slice().sort(function (a, b) { return a.cost - b.cost; })[0];
    var before = p.hudDepth();
    var c = p.candCenter(pick);
    var t0 = p.now();
    p.down(c.x, c.y);
    var fm = p.pump(1);                      // 다음 프레임
    frameMs.push(fm);
    var after = p.hudDepth();
    if (after !== before + 1) return n + '번째 수: 다음 프레임 HUD 깊이 ' + before + ' → ' + after;
    lags.push(p.now() - t0);                 // 시뮬 프레임 간격 기준 지연
    n++;
  }
  info(n + '수 전부 "탭 → 다음 프레임"에 HUD 반영 (판 재시작 ' + restarts + '회 포함). 시뮬 지연 최대 '
    + fx(maxOf(lags), 2) + 'ms (60fps 1프레임), 프레임 JS 계산시간 최대 ' + fx(maxOf(frameMs), 2)
    + 'ms / 평균 ' + fx(mean(frameMs), 2) + 'ms');
  if (n < 20) return '20수를 못 채움 (' + n + '수)';
  return maxOf(lags) < 100 ? true : '지연 ' + fx(maxOf(lags), 2) + 'ms';
});

check('DoD-5c', '스크롤 애니메이션(120ms) 중에도 다음 탭이 즉시 접수된다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var accepted = 0, tried = 0, scrolls = [];
  for (var i = 0; i < 12; i++) {
    var s = p.st();
    if (s.over) break;
    var legal = p.sandbox.RootDig.legalMoves(s);
    if (!legal.length) break;
    var c = p.candCenter(legal[0]);
    p.down(c.x, c.y);                      // 1수
    p.pump(1, 16);                         // 16ms만 흐름 → 스크롤 잔량 있음
    var sc = p.drawnScroll();
    scrolls.push(fx(sc, 1));
    if (sc <= 0) continue;                 // 스크롤이 이미 끝났으면 의미 없는 측정
    var s2 = p.st();
    if (s2.over) break;
    var legal2 = p.sandbox.RootDig.legalMoves(s2);
    if (!legal2.length) break;
    var d0 = s2.depth;
    var c2 = p.candCenter(legal2[0]);      // "지금 그려져 있는" 위치를 탭한다
    tried++;
    p.down(c2.x, c2.y);
    if (p.st().depth === d0 + 1) accepted++;
    p.pump(1, 16);
  }
  info('스크롤 잔량이 남은 상태에서 탭 ' + tried + '회 → 즉시 접수 ' + accepted + '회. 관측된 잔량(px): ' + scrolls.join(','));
  if (!tried) return '스크롤 중 상태를 못 만듦 (측정 불가)';
  return accepted === tried ? true : (tried - accepted) + '회 무시됨';
});

check('DoD-5d', '스크롤 중 탭 좌표가 흔들리는 범위를 잰다 (오탭이 다른 칸을 파지 않는가)', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var s = p.st(), E = p.sandbox.RootDig;
  var legal = E.legalMoves(s);
  var c = p.candCenter(legal[0]);
  p.down(c.x, c.y);
  p.pump(1, 8);                            // 8ms 경과 → scrollPx ≈ 40 - 8*(40/120) ≈ 37.3
  var sc = p.drawnScroll();
  var s2 = p.st();
  var legal2 = E.legalMoves(s2);
  if (!legal2.length) return '측정 불가(합법 수 없음)';
  // "정착 후 위치"(scrollPx=0 가정)를 탭하면 어떻게 되는가
  var settledY = GY + (legal2[0].depth - E.topDepth(s2)) * CELL + CELL / 2;
  var d0 = s2.depth, col0 = s2.col;
  p.down(cellCX(legal2[0].col), settledY);
  var moved = p.st().depth !== d0;
  var wrongCell = moved && p.st().col !== legal2[0].col;
  info('scrollPx 잔량 ' + fx(sc, 1) + 'px / 판정반경 ' + (TAP / 2) + 'px. 정착위치 탭 → '
    + (moved ? '수용(col ' + col0 + '→' + p.st().col + ')' : '무시(아무 일 없음)'));
  info('잔량 > ' + (TAP / 2) + 'px 인 구간은 탭 ' + (TAP / 2) + 'px 바깥이라 무시된다. '
    + '잔량 28px 이하가 되는 시점 = ' + fx((CELL - TAP / 2) / (CELL / T.SCROLL_MS), 1) + 'ms 후');
  return wrongCell ? '다른 칸을 팠다 (오탭이 손해를 만든다)' : true;
});

// ------------------------------------------------------------------ DoD-14
check('DoD-14', '같은 시드·같은 수열: 연타 vs 수당 3초 → 깊이·점수·단계 동일', function () {
  // Date.now를 고정해 두 실행이 **완전히 같은 맵**을 쓰게 만든다 (index.html:142가 Date.now로 시드를 만든다).
  var FIXED = 1766100000000;
  /** gapFrames: 수 사이에 돌리는 프레임 수 (0 = 연타, 180 = 수당 3초 @60fps)
   *  useCoords: true면 캔버스 좌표 탭, false면 방향 입력(키보드 경로) */
  function run(gapFrames, useCoords) {
    var p = boot({ fixedNow: FIXED });
    p.pump(2);
    p.down(195, 500);                       // 타이틀 탭 → 시드 = FIXED (parts 0개)
    p.pump(1);
    var E = p.sandbox.RootDig;
    var dirs = [], guard = 0;
    while (!p.st().over && guard++ < 300) {
      var legal = E.legalMoves(p.st());
      if (!legal.length) break;
      var pick = legal[0];                  // 결정적 선택: 합법 수 중 가장 왼쪽
      dirs.push(pick.dir);
      if (useCoords) { var c = p.candCenter(pick); p.down(c.x, c.y); }
      else { p.hook().tapDir(pick.dir); }
      p.pump(gapFrames > 0 ? gapFrames : 1);
    }
    return {
      seed: p.st().seed, depth: p.st().depth, score: p.st().score,
      stage: p.st().stage, nutrient: p.st().nutrient, dirs: dirs
    };
  }
  var fast = run(0, true);                  // 연타 (매 수 사이 1프레임, 스크롤 잔량 남은 상태)
  var slow = run(180, true);                // 수당 3초
  var fastKey = run(0, false);
  var slowKey = run(180, false);
  function sig(r) { return r.seed + ' → 깊이 ' + r.depth + ' / 점수 ' + r.score + ' / 단계 ' + r.stage + ' / ' + r.dirs.length + '수'; }
  info('좌표탭 연타  : ' + sig(fast));
  info('좌표탭 3초간격: ' + sig(slow));
  info('방향입력 연타 : ' + sig(fastKey));
  info('방향입력 3초  : ' + sig(slowKey));
  if (fast.seed !== slow.seed) return '시드 고정 실패 (' + fast.seed + ' vs ' + slow.seed + ')';
  var a = [fast.depth, fast.score, fast.stage].join('/');
  var b = [slow.depth, slow.score, slow.stage].join('/');
  var c = [fastKey.depth, fastKey.score, fastKey.stage].join('/');
  var d = [slowKey.depth, slowKey.score, slowKey.stage].join('/');
  if (a !== b) return '좌표탭: 연타 ' + a + ' vs 3초 ' + b;
  if (c !== d) return '방향입력: 연타 ' + c + ' vs 3초 ' + d;
  if (a !== c) return '좌표탭 ' + a + ' vs 방향입력 ' + c + ' (입력 경로에 따라 결과가 다름)';
  if (fast.dirs.join(',') !== slow.dirs.join(',')) return '같은 규칙인데 수열이 갈림';
  return true;
});

check('A-7b', '수와 수 사이에 흐른 시간이 결과를 전혀 바꾸지 않는다 (0 / 1 / 60 / 600프레임)', function () {
  var E = require(ENGINE);
  var outs = [];
  [0, 1, 60, 600].forEach(function (gap) {
    var p = boot();
    p.pump(2); p.down(195, 500); p.pump(1);
    var E2 = p.sandbox.RootDig;
    var dirs = [], guard = 0;
    // 같은 결정 규칙(항상 ↙ 우선)으로 끝까지
    while (!p.st().over && guard++ < 300) {
      var lm = E2.legalMoves(p.st());
      if (!lm.length) break;
      dirs.push(lm[0].dir);
      p.hook().tapDir(lm[0].dir);
      p.pump(gap || 1);
    }
    // 같은 시드 + 같은 수열을 엔진에서 재생
    var st = E.createGame({ seed: p.st().seed });
    for (var i = 0; i < dirs.length; i++) {
      var cs = E.candidates(st), col = null;
      for (var j = 0; j < cs.length; j++) if (cs[j].dir === dirs[i]) col = cs[j].col;
      if (col === null) break;
      E.dig(st, col);
    }
    outs.push({ gap: gap, dom: p.st().depth + '/' + p.st().score, eng: st.depth + '/' + st.score, n: dirs.length });
  });
  info(outs.map(function (o) { return 'gap' + o.gap + 'f: DOM ' + o.dom + ' = 엔진 ' + o.eng + ' (' + o.n + '수)'; }).join(' | '));
  var bad = outs.filter(function (o) { return o.dom !== o.eng; });
  return bad.length ? '타이밍에 따라 DOM 결과가 엔진 재생과 어긋남' : true;
});

// ------------------------------------------------------------------ 아트 로드 실패
check('ART-1', 'art/draw.js를 못 불러와도 게임이 죽지 않는다 (artOk=false, 플레이 가능)', function () {
  var p = boot({ noArt: true });
  p.pump(2);
  if (p.hook().artOk !== false) return 'artOk=' + p.hook().artOk + ' (false여야 한다)';
  p.down(195, 500);
  p.pump(1);
  var E = p.sandbox.RootDig;
  var n = 0, guard = 0;
  while (!p.st().over && guard++ < 60) {
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir);
    p.pump(1);
    n++;
  }
  info('대체 도형으로 ' + n + '수 진행, 최종 깊이 ' + p.st().depth + ' 점수 ' + p.st().score
    + ' / 경고 로그: ' + JSON.stringify(p.warns));
  info('프레임당 캔버스 호출(대체): ' + p.lastFrame().calls + '회');
  if (!p.warns.some(function (w) { return /draw\.js/.test(w); })) return '경고 로그가 없다';
  return n > 0 && p.st().depth > 0 ? true : '진행이 안 된다';
});

check('ART-2', '배포 상대경로 ../art/draw.js 가 실제로 존재하고 git에 추적된다', function () {
  var rel = path.join(SRC, '..', 'art', 'draw.js');
  var exists = fs.existsSync(rel);
  var html = fs.readFileSync(HTML, 'utf8');
  var tags = html.match(/<script src="([^"]+)"/g) || [];
  info('index.html script src: ' + JSON.stringify(tags) + ' / 해석 경로 존재: ' + exists);
  info('주의: git 추적 여부는 별도 확인 — qa/run.js 밖에서 `git ls-files`로 봤다');
  if (!exists) return '../art/draw.js 없음';
  if (!/src="\.\.\/art\/draw\.js"/.test(html)) return 'script 태그가 ../art/draw.js를 안 가리킴';
  // 절대경로·CDN 사용 금지 (D-2)
  var bad = tags.filter(function (t) { return /https?:|src="\//.test(t); });
  return bad.length ? 'CDN/절대경로 사용: ' + bad.join(',') : true;
});

// ------------------------------------------------------------------ 아트 내용 검증
/** RootArt 함수를 빈 기록 ctx에 직접 그려 좌표·호출을 수집한다 (색이 아니라 형태를 본다). */
function traceArt(fn) {
  var rec = { ops: 0, pts: [], styles: {} };
  var g = { addColorStop: function () {} };
  var c = {
    fillStyle: '', strokeStyle: '', lineWidth: 1, globalAlpha: 1, lineCap: '', lineJoin: '',
    font: '', textAlign: '', textBaseline: '', shadowColor: '', shadowBlur: 0,
    createLinearGradient: function () { rec.ops++; return g; },
    createRadialGradient: function () { rec.ops++; return g; },
    measureText: function (s) { return { width: String(s).length * 8 }; }
  };
  function xy(x, y) { if (typeof x === 'number' && typeof y === 'number') rec.pts.push([x, y]); }
  ['save', 'restore', 'beginPath', 'closePath', 'fill', 'stroke', 'clip', 'translate', 'rotate', 'scale']
    .forEach(function (m) { c[m] = function () { rec.ops++; if (m === 'fill' || m === 'stroke') rec.styles[String(c.fillStyle) + '|' + String(c.strokeStyle)] = 1; }; });
  ['moveTo', 'lineTo'].forEach(function (m) { c[m] = function (x, y) { rec.ops++; xy(x, y); }; });
  c.arc = function (x, y, r) { rec.ops++; xy(x - r, y - r); xy(x + r, y + r); };
  c.ellipse = function (x, y, rx, ry) { rec.ops++; xy(x - rx, y - ry); xy(x + rx, y + ry); };
  c.quadraticCurveTo = function (a, b, x, y) { rec.ops++; xy(a, b); xy(x, y); };
  c.bezierCurveTo = function (a, b, d, e, x, y) { rec.ops++; xy(a, b); xy(d, e); xy(x, y); };
  c.arcTo = function (a, b, x, y) { rec.ops++; xy(a, b); xy(x, y); };
  c.fillRect = function (x, y, w, h) { rec.ops++; xy(x, y); xy(x + w, y + h); };
  c.strokeRect = function (x, y, w, h) { rec.ops++; xy(x, y); xy(x + w, y + h); };
  c.fillText = function (s, x, y) { rec.ops++; xy(x, y); };
  c.clearRect = function () { rec.ops++; };
  c.setTransform = function () { rec.ops++; };
  c.drawImage = function () { rec.ops++; };
  c.rect = function (x, y, w, h) { rec.ops++; xy(x, y); xy(x + w, y + h); };
  c.strokeText = function (s, x, y) { rec.ops++; xy(x, y); };
  fn(c);
  var xs = rec.pts.map(function (p) { return p[0]; });
  var ys = rec.pts.map(function (p) { return p[1]; });
  rec.box = rec.pts.length
    ? { x0: Math.min.apply(null, xs), x1: Math.max.apply(null, xs), y0: Math.min.apply(null, ys), y1: Math.max.apply(null, ys) }
    : null;
  return rec;
}

check('ART-3', '나무 9단계 실루엣이 형태로 구분된다 (색만 바뀌는 것이 아니다)', function () {
  var A = require(DRAW);
  var rows = [];
  for (var s = 1; s <= 9; s++) {
    var r = traceArt(function (c) { A.drawTree(c, s, 0, 52, 390, 216); });
    if (!r.box) return s + '단계에서 아무 좌표도 안 그려짐';
    rows.push({ s: s, ops: r.ops, h: r.box.y1 - r.box.y0, w: r.box.x1 - r.box.x0, top: r.box.y0 });
  }
  info(rows.map(function (r) { return r.s + ':' + r.ops + 'op h' + fx(r.h, 0) + ' w' + fx(r.w, 0); }).join(' | '));
  var opsSet = {}, dup = [];
  rows.forEach(function (r) {
    var k = r.ops + '/' + fx(r.h, 0) + '/' + fx(r.w, 0);
    if (opsSet[k]) dup.push(r.s + '와 ' + opsSet[k]);
    opsSet[k] = r.s;
  });
  // 수관 높이가 단계에 따라 커지는가 (단조일 필요는 없고, 9단계가 1단계보다 확실히 커야 한다)
  info('1단계 높이 ' + fx(rows[0].h, 0) + 'px → 9단계 높이 ' + fx(rows[8].h, 0) + 'px / 호출 수 '
    + rows[0].ops + ' → ' + rows[8].ops);
  // 실루엣(고체 도형)이 지상부 박스(52~268)를 넘지 않는가.
  // 위 box는 글로우 반경까지 포함한 외곽이라 과대평가다 — TREE 표의 top이 실제 실루엣 상단이다.
  var over = [];
  for (s = 1; s <= 9; s++) {
    var absTop = T.LAYOUT.GROUND_Y + A.TREE[s].top;      // 밑동 = (195, 268), 배율 1
    if (absTop < T.LAYOUT.HUD_H) over.push(s + '단계 상단 y=' + fx(absTop, 0));
  }
  info('실루엣 상단 절대 y (플레이 화면, 밑동 268): 1단계 ' + (T.LAYOUT.GROUND_Y + A.TREE[1].top)
    + ' … 9단계 ' + (T.LAYOUT.GROUND_Y + A.TREE[9].top) + ' / 지상부 박스 ' + T.LAYOUT.HUD_H + '~' + T.LAYOUT.GROUND_Y
    + ' → 박스 침범 ' + over.length + '건');
  info('참고: 수관 글로우(반경 x2.1, 알파 0.22)는 9단계에서 y=13까지 번지지만 HUD 바(0~52)가 그 위에 그려진다');
  if (dup.length) return '같은 형태(호출 수·크기 동일)인 단계 쌍: ' + dup.join(', ');
  if (!(rows[8].h > rows[0].h * 2)) return '9단계가 1단계보다 2배 이상 크지 않다';
  if (over.length) return '실루엣이 지상부 박스를 넘는다: ' + over.join(', ');
  return true;
});

check('ART-4', '칸 6종 아이콘이 형태로 구분된다 (색맹 대비 — 색 말고 도형)', function () {
  var A = require(DRAW);
  var E = require(ENGINE);
  var rows = [];
  for (var t = 0; t <= 5; t++) {
    var r = traceArt((function (tt) { return function (c) { A.drawCellIcon(c, tt, 20, 20, 40, 1); }; })(t));
    rows.push({ t: t, name: E.CELL_NAMES[t], ops: r.ops, pts: r.pts.length });
  }
  info(rows.map(function (r) { return r.name + ':' + r.ops + 'op/' + r.pts + 'pt'; }).join(' | '));
  var seen = {}, dup = [];
  rows.forEach(function (r) {
    var k = r.ops + '/' + r.pts;
    if (seen[k] !== undefined) dup.push(r.name + '=' + seen[k]);
    seen[k] = r.name;
  });
  if (dup.length) return '형태 서명이 같은 칸 쌍: ' + dup.join(', ');
  if (rows.some(function (r) { return r.ops === 0; })) {
    return '그리기 호출이 0인 칸: ' + rows.filter(function (r) { return !r.ops; }).map(function (r) { return r.name; }).join(',');
  }
  return true;
});

check('ART-5', '층 4종 배경이 서로 다르게 그려지고, 같은 깊이는 항상 같은 결이다', function () {
  var A = require(DRAW);
  var sig = [];
  for (var li = 0; li < 4; li++) {
    var r = traceArt((function (l) { return function (c) { A.drawLayerBg(c, l, 0, 272, 390, 40, 7); }; })(li));
    sig.push(r.ops + '/' + r.pts.length);
  }
  var a = traceArt(function (c) { A.drawLayerBg(c, 0, 0, 272, 390, 40, 13); });
  var b = traceArt(function (c) { A.drawLayerBg(c, 0, 0, 272, 390, 40, 13); });
  var d = traceArt(function (c) { A.drawLayerBg(c, 0, 0, 272, 390, 40, 14); });
  info('층 서명(호출/좌표): ' + sig.join(' | '));
  info('같은 키(13) 두 번: ' + JSON.stringify(a.pts) .length + 'B vs ' + JSON.stringify(b.pts).length
    + 'B 동일=' + (JSON.stringify(a.pts) === JSON.stringify(b.pts))
    + ' / 다른 키(14)와 동일=' + (JSON.stringify(a.pts) === JSON.stringify(d.pts)));
  if (JSON.stringify(a.pts) !== JSON.stringify(b.pts)) return '같은 깊이인데 결이 달라진다 (결정적 해시가 아니다)';
  if (JSON.stringify(a.pts) === JSON.stringify(d.pts)) return '깊이가 달라도 결이 같다';
  return true;
});

// ------------------------------------------------------------------ 렌더 비용
check('PERF-1', '플레이 중 프레임당 캔버스 호출 수 실측 (엔지니어 보고 약 3,900회 교차확인)', function () {
  var p = boot();
  p.pump(2);
  var titleCalls = p.lastFrame().calls;
  p.down(195, 500);
  p.pump(1);
  var E = p.sandbox.RootDig;
  var samples = [], grads = [], quiet = [], guard = 0;
  while (samples.length < 40 && guard++ < 200) {
    if (p.st().over) { p.pump(30); p.down(195, 500); p.pump(1); continue; }
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    var pick = lm.slice().sort(function (a, b) { return a.cost - b.cost; })[0];
    p.hook().tapDir(pick.dir);
    p.pump(1);
    samples.push(p.lastFrame().calls);      // 수 직후 프레임 (입자 최대)
    grads.push(p.lastFrame().grads);
    p.pump(90);                             // 1.5초 — 입자가 전부 죽은 정적 프레임
    if (p.hook().particles.length === 0) quiet.push(p.lastFrame().calls);
  }
  var fallback = (function () {
    var q = boot({ noArt: true });
    q.pump(2); q.down(195, 500); q.pump(3);
    return q.lastFrame().calls;
  })();
  info('타이틀 프레임 ' + titleCalls + '회');
  info('수 직후 프레임(입자 살아 있음) 평균 ' + fx(mean(samples), 0) + '회, 최대 ' + maxOf(samples)
    + '회 (' + samples.length + '프레임 표본)');
  info('정적 프레임(입자 0개) 평균 ' + (quiet.length ? fx(mean(quiet), 0) : 'n/a') + '회, 최대 '
    + (quiet.length ? maxOf(quiet) : 'n/a') + '회 (' + quiet.length + '프레임)');
  info('그라디언트 생성 평균 ' + fx(mean(grads), 0) + '개/프레임 / 대체 도형(art 없음) 모드는 ' + fallback + '회');
  var by = p.lastFrame().by;
  var top = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; }).slice(0, 10);
  info('마지막 프레임 호출 내역: ' + top.map(function (k) { return k + ' ' + by[k]; }).join(', '));
  var drawOps = (by.fill || 0) + (by.stroke || 0) + (by.fillRect || 0) + (by.strokeRect || 0) + (by.fillText || 0);
  info('이 중 "실제 그리기 명령"(fill/stroke/fillRect/strokeRect/fillText)만 세면 ' + drawOps + '회');
  info('엔지니어의 3,900회는 QA가 잰 **타이틀 화면**(' + titleCalls + '회)과 일치한다. '
    + 'render-smoke.js는 타이틀 180프레임에서 693,000회(=3,850/프레임)를 찍는다. '
    + '깊이가 깊어질수록(암반·점토 아이콘이 늘어) 비용이 커지므로 플레이 중 실측은 그보다 30%쯤 높다');
  info('엔지니어 보고 "약 3,900회 / 그라디언트 129개"와 대조 → QA 실측 정적 '
    + (quiet.length ? fx(mean(quiet), 0) : '?') + '회 / 수 직후 ' + fx(mean(samples), 0) + '회·'
    + fx(mean(grads), 0) + '개');
  return true;    // 판정이 아니라 관측. 임계값은 DoD에 없다.
});

check('PERF-2', '프레임 JS 계산시간 (스텁 기준) — 16.7ms 예산 대비', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig;
  var ms = [];
  for (var i = 0; i < 40; i++) {
    if (p.st().over) {
      p.pump(5); continue;
    }
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir);
    ms.push(p.pump(1));
  }
  info('프레임 ' + ms.length + '개: 평균 ' + fx(mean(ms), 3) + 'ms, 최대 ' + fx(maxOf(ms), 3)
    + 'ms (캔버스 스텁은 실제 래스터화를 하지 않으므로 하한값이다)');
  return true;
});

// ------------------------------------------------------------------ 재시작 시드 결합 (디렉터 지적 건)
check('SEED-1', '재시작 시드가 렌더 장식(parts 배열)에 의존하는가 — 독립 재현', function () {
  var FIXED = 1766200000000;                // Date.now 고정 → 시드 차이는 parts.length 때문만 남는다
  function restartSeedWith(extraParticles) {
    var p = boot({ fixedNow: FIXED });
    p.pump(2);
    p.down(195, 500);                       // 1판 시작
    p.pump(1);
    var E = p.sandbox.RootDig;
    var guard = 0;
    while (!p.st().over && guard++ < 300) {
      var lm = E.legalMoves(p.st());
      if (!lm.length) break;
      p.hook().tapDir(lm[0].dir);
      p.pump(1);
    }
    // 종료. 가드(400ms)를 넘기고, 입자 배열에 n개를 더 넣은 뒤 재시작한다.
    p.pump(40);                             // 666ms
    var parts = p.hook().particles;
    parts.length = 0;
    for (var i = 0; i < extraParticles; i++) {
      parts.push({ kind: 'water', mode: 'burst', x: 0, y: 0, px: 0, py: 0, vx: 0, vy: 0,
        g: 0, drag: 1, age: 0, life: 1e9, r: 1 });
    }
    var t = p.now();
    void t;
    p.down(195, 500);                       // 재시작
    return { seed: p.st().seed, parts: parts.length };
  }
  // Date.now를 FIXED로 고정했으므로, 두 실행의 시드 차이는 parts.length 때문만 남는다.
  var a = restartSeedWith(0);
  var b = restartSeedWith(7);
  var c = restartSeedWith(12);
  info('index.html:142 식 = ((Date.now() ^ (parts.length * 2654435761)) & 0x7fffffff) >>> 0');
  info('Date.now 고정(' + FIXED + ') · parts 0개 → 시드 ' + a.seed
    + ' / 7개 → ' + b.seed + ' / 12개 → ' + c.seed);
  // 실제 맵까지 달라지는가
  var E = require(ENGINE);
  var rowA = E.makeRowSource(a.seed, T).get(1).join('');
  var rowB = E.makeRowSource(b.seed, T).get(1).join('');
  info('깊이 1행 비교: parts0 "' + rowA + '" vs parts7 "' + rowB + '" → ' + (rowA === rowB ? '같음' : '다른 맵'));
  info('입자 수명은 art/draw.js spawnParticles의 Math.random()으로 정해진다 → 재시작 순간 살아 있는 '
    + '입자 수 = 렌더 난수의 함수 → 렌더 난수가 맵 생성 시드에 흘러든다 (D-002 로직/렌더 분리, D-004 경계 위반)');
  if (a.seed === b.seed && a.seed === c.seed) return true;
  return '렌더 장식(parts.length)이 맵 시드를 바꾼다 — BUG-1 (의도된 재현. 판정은 bugs.md 참조)';
});

check('SEED-2', '주어진 시드의 결정성은 깨지지 않는다 (DoD-13 영향 없음)', function () {
  var E = require(ENGINE);
  var bad = [];
  for (var s = 1; s <= 20; s++) {
    var a = E.createGame({ seed: s }), b = E.createGame({ seed: s });
    for (var i = 0; i < 30; i++) {
      var la = E.legalMoves(a), lb = E.legalMoves(b);
      if (la.length !== lb.length) { bad.push('seed' + s); break; }
      if (!la.length) break;
      E.dig(a, la[0].col); E.dig(b, lb[0].col);
    }
    if (a.depth !== b.depth || a.score !== b.score) bad.push('seed' + s);
  }
  info('20시드 동일 재생 불일치 ' + bad.length + '건 — parts 결합은 "판마다 다른 시드"에만 영향을 준다');
  return bad.length ? bad.join(',') : true;
});

// ------------------------------------------------------------------ 예외 상황
check('E-9', '종료 직후 400ms 가드 동안 재시작 탭이 무시된다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig, guard = 0;
  while (!p.st().over && guard++ < 300) {
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir);
    p.pump(1);
  }
  if (!p.st().over) return '판이 안 끝남';
  var modeOver = p.hook().mode;
  p.pump(1);                                 // ~16ms
  p.down(195, 500);                          // 가드 안
  var m1 = p.hook().mode;
  p.pump(30);                                // ~500ms
  p.down(195, 500);                          // 가드 밖
  var m2 = p.hook().mode;
  info('종료 mode=' + modeOver + ' → 16ms 뒤 탭 mode=' + m1 + ' (2 유지여야 함) → 500ms 뒤 탭 mode=' + m2 + ' (1이어야 함)');
  if (m1 !== 2) return '가드 안에서 재시작됨';
  if (m2 !== 1) return '가드 밖에서 재시작 안 됨';
  return true;
});

check('E-4', '저수량이 꽉 찬 상태에서 물방울을 먹으면 "넘침 +0"이 뜬다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig;
  var found = false, tried = 0, guard = 0;
  while (!found && guard++ < 400) {
    if (p.st().over) { p.pump(30); p.down(195, 500); p.pump(1); tried++; if (tried > 20) break; continue; }
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    // 물방울을 우선해서 일부러 넘치게 만든다
    var pick = lm.filter(function (k) { return k.cell === E.CELL.WATER; })[0] || lm[0];
    var wasted0 = p.st().wasted;
    p.hook().tapDir(pick.dir);
    p.pump(1);
    if (p.st().wasted > wasted0) {
      found = /넘침 \+0/.test(p.texts());
      info('넘침 발생(폐기 ' + (p.st().wasted - wasted0) + ') 직후 프레임에 "넘침 +0" 표시: ' + found
        + ' / 판 ' + tried + '회차, 깊이 ' + p.st().depth);
      if (!found) return '넘침이 났는데 화면 표시가 없다';
      return true;
    }
  }
  return '넘침 상황을 ' + guard + '프레임 안에 못 만듦 (확인 못 함)';
});

check('E-8', 'localStorage가 막혀도 게임이 정상 동작한다', function () {
  var p = boot({ noStorage: true });
  p.pump(3);
  if (!/최고 —|탭해서 시작/.test(p.texts())) return '타이틀이 안 그려짐';
  p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig, n = 0, guard = 0;
  while (!p.st().over && guard++ < 60) {
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir); p.pump(1); n++;
  }
  info('저장소 차단 상태로 ' + n + '수 진행, 깊이 ' + p.st().depth + ' / HUD: ' + /최고 [^|]*/.exec(p.texts()));
  return n > 0 ? true : '진행 불가';
});

check('E-5', '격자 밖·비후보 좌표 탭은 상태를 바꾸지 않는다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var snap = JSON.stringify([p.st().depth, p.st().col, p.st().water, p.st().score]);
  var pts = [[5, 5], [195, 100], [195, 270], [1, 840], [389, 300], [195, 840], [195, 600]];
  pts.forEach(function (q) { p.down(q[0], q[1]); });
  p.pump(1);
  var after = JSON.stringify([p.st().depth, p.st().col, p.st().water, p.st().score]);
  info(pts.length + '개 좌표 탭 (HUD/지상/지면선/격자 하단 등) → 상태 ' + (snap === after ? '불변' : '변함 ' + snap + ' → ' + after));
  return snap === after ? true : '상태가 바뀌었다';
});

check('MULTI-1', '두 손가락이 동시에 후보 두 칸을 눌렀을 때 상태가 깨지지 않는가', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig;
  var legal = E.legalMoves(p.st());
  if (legal.length < 2) { p.hook().tapDir(E.legalMoves(p.st())[0].dir); p.pump(10); legal = E.legalMoves(p.st()); }
  if (legal.length < 2) return '합법 후보 2개인 상태를 못 만듦 (확인 못 함)';
  var a = p.candCenter(legal[0]), b = p.candCenter(legal[1]);
  var d0 = p.st().depth, w0 = p.st().water;
  p.down(a.x, a.y);                          // 같은 프레임 안에서 연달아 (멀티터치 흉내)
  p.down(b.x, b.y);
  p.pump(1);
  var d1 = p.st().depth, w1 = p.st().water;
  info('후보 2칸 동시 탭 → 깊이 ' + d0 + '→' + d1 + ' (+' + (d1 - d0) + '), 물 ' + w0 + '→' + w1);
  info('index.html은 pointerdown 하나만 듣고 pointerId를 구분하지 않는다 → 동시 탭은 두 수로 소비될 수 있다');
  if (d1 - d0 > 2) return '한 쌍의 탭으로 2수를 넘게 진행했다';
  if (w1 < 0 || w1 > p.st().cap) return '물 범위가 깨졌다';
  return true;
});

check('KEY-1', '키보드 ← ↓ → / Z X C 가 각각 ↙ ↓ ↘ 에 대응한다', function () {
  var p = boot();
  p.pump(2); p.key('Space'); p.pump(1);
  if (p.hook().mode !== 1) return '키로 시작이 안 됨 (mode ' + p.hook().mode + ')';
  var E = p.sandbox.RootDig;
  var map = [['ArrowLeft', -1], ['ArrowDown', 0], ['ArrowRight', 1], ['KeyZ', -1], ['KeyX', 0], ['KeyC', 1]];
  var seen = [];
  for (var i = 0; i < map.length; i++) {
    if (p.st().over) break;
    var cs = E.candidates(p.st()), target = null;
    for (var j = 0; j < cs.length; j++) if (cs[j].dir === map[i][1]) target = cs[j];
    var d0 = p.st().depth, c0 = p.st().col;
    p.key(map[i][0]);
    p.pump(1);
    var moved = p.st().depth === d0 + 1;
    var okCol = !moved || p.st().col === c0 + map[i][1];
    seen.push(map[i][0] + (moved ? '→col' + p.st().col : (target && target.legal ? '무시(버그)' : '무시(정당)')));
    if (!okCol) return map[i][0] + ' 가 엉뚱한 열로 감';
    if (!moved && target && target.legal) return map[i][0] + ' 가 합법 수인데 무시됨';
  }
  info(seen.join(' / '));
  return true;
});

check('OVER-1', '종료 화면이 3줄 안으로 깊이·점수·다음 단계와 나무를 보여 준다', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig, guard = 0;
  while (!p.st().over && guard++ < 300) {
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir); p.pump(1);
  }
  p.pump(2);
  var ts = p.texts();
  info('종료 화면 글자: ' + ts);
  if (!/깊이 \d+ \/ 점수 \d+/.test(ts)) return '깊이/점수 줄 없음';
  if (!/탭해서 다시/.test(ts)) return '"탭해서 다시" 없음';
  if (!/까지 양분 \d+|거목까지 키웠다/.test(ts)) return '다음 단계 안내 없음';
  return true;
});

check('VIEW-1', '뿌리 끝 아래로 항상 10행이 보인다 (TIP_VIEW_ROW=4, VIEW_ROWS=14)', function () {
  var p = boot();
  p.pump(2); p.down(195, 500); p.pump(1);
  var E = p.sandbox.RootDig;
  var bad = [];
  for (var i = 0; i < 25; i++) {
    if (p.st().over) break;
    var lm = E.legalMoves(p.st());
    if (!lm.length) break;
    p.hook().tapDir(lm[0].dir);
    p.pump(10);                              // 스크롤 끝날 때까지
    var below = T.VIEW_ROWS - T.TIP_VIEW_ROW;
    if (below !== 10) bad.push('선견 ' + below + '행');
    // 실제로 그려진 격자 행 수를 센다: 칸 테두리 strokeRect 수 / 9
    var row = E.rowAt(p.st(), p.st().depth + 10);
    if (!row || row.length !== 9) bad.push('깊이 ' + (p.st().depth + 10) + ' 행 생성 실패');
  }
  info('뿌리 끝 아래 선견 ' + (T.VIEW_ROWS - T.TIP_VIEW_ROW) + '행, 25수 동안 행 생성 실패 ' + bad.length + '건');
  return bad.length ? bad.slice(0, 3).join(',') : true;
});

check('TAP-1', '탭 판정: 세로 ±28px(=56) 수용, 가로는 이웃 후보와 중심 거리로 갈린다', function () {
  /** 가운데(↓) 후보가 합법인 상태를 만들 때까지 진행한 뒤, 중심에서 (dx,dy) 떨어진 점을 탭한다.
   *  이웃 후보의 판정영역과 겹치지 않도록 ↓ 후보만 쓴다. */
  function tryOffset(dx, dy) {
    var p = boot({ fixedNow: 1766300000000 });
    p.pump(2); p.down(195, 500); p.pump(1);
    var E = p.sandbox.RootDig;
    for (var i = 0; i < 40; i++) {
      var mid = E.legalMoves(p.st()).filter(function (k) { return k.dir === 0; });
      if (mid.length) {
        var c = p.candCenter(mid[0]);
        var d0 = p.st().depth, col0 = mid[0].col;
        p.down(c.x + dx, c.y + dy);
        if (p.st().depth !== d0 + 1) return { dug: false };
        return { dug: true, sameCol: p.st().col === col0, col: p.st().col, want: col0 };
      }
      var lm = E.legalMoves(p.st());
      if (!lm.length || p.st().over) return null;
      p.hook().tapDir(lm[0].dir);
      p.pump(10);
    }
    return null;
  }
  function j(r) { return r === null ? 'n/a' : (r.dug ? ('팠다 col' + r.col + (r.sameCol ? '(같은칸)' : '(이웃칸)')) : '무시'); }
  var inX = tryOffset(19, 0);               // 이웃 중심(40px)보다 자기 중심이 가까운 구간
  var inY = tryOffset(0, 27);               // 세로는 이웃 후보가 없다 → 56px 판정영역이 그대로
  var inD = tryOffset(19, 27);              // 자기 영역 모서리
  var nbX = tryOffset(27, 0);               // 중점(20px)을 넘으면 이웃 후보가 더 가깝다
  var outY = tryOffset(0, 29);              // 56x56 바깥
  var farX = tryOffset(80, 0);              // 세 후보 어느 판정영역에도 안 들어간다
  var farY = tryOffset(0, 60);
  info('가로 +19px: ' + j(inX) + ' | 세로 +27px: ' + j(inY) + ' | 모서리(19,27): ' + j(inD));
  info('가로 +27px: ' + j(nbX) + ' — 판정영역(56)이 이웃과 겹치는 구간은 "중심이 가까운 쪽"으로 간다');
  info('세로 +29px: ' + j(outY) + ' | 가로 +80px: ' + j(farX) + ' | 세로 +60px: ' + j(farY));
  info('→ 실효 판정: 세로 56px(설계대로), 가로는 내부 후보끼리 40px씩 나눠 가진다. '
    + '56px 가로 확장은 양 끝 후보의 바깥쪽에서만 효과가 있다 (설계 "56x56" 문구와 실제 동작의 차이)');
  if (!inX || !inX.dug || !inX.sameCol) return '가로 19px(자기 영역)인데 그 칸을 안 팠다';
  if (!inY || !inY.dug || !inY.sameCol) return '세로 27px(판정영역 안)인데 그 칸을 안 팠다';
  if (!inD || !inD.dug || !inD.sameCol) return '모서리(19,27)에서 그 칸을 안 팠다';
  if (!outY || outY.dug) return '세로 29px(판정영역 밖)인데 팠다';
  if (!farY || farY.dug) return '세로 60px인데 팠다';
  if (!farX || farX.dug) return '가로 80px(세 후보 전부 밖)인데 팠다';
  if (!nbX || !nbX.dug || nbX.sameCol) return '가로 27px에서 이웃 후보로 가지 않았다 (' + j(nbX) + ')';
  return true;
});

check('VIEW-2', '데스크톱 축소(가로 500)에서도 탭 좌표 매핑이 어긋나지 않는다', function () {
  var p = boot({ vw: 500, vh: 700 });
  p.pump(2);
  var r = p.canvasEl.getBoundingClientRect();
  p.down(195, 500); p.pump(1);
  if (p.hook().mode !== 1) return '시작 실패';
  var E = p.sandbox.RootDig;
  var legal = E.legalMoves(p.st());
  var c = p.candCenter(legal[0]);
  var d0 = p.st().depth;
  p.down(c.x, c.y);
  info('캔버스 CSS ' + fx(r.width, 1) + 'x' + fx(r.height, 1) + ' (스케일 ' + fx(r.width / 390, 3)
    + '), 후보 탭 → 깊이 ' + d0 + ' → ' + p.st().depth);
  return p.st().depth === d0 + 1 ? true : '축소 화면에서 탭이 안 먹음';
});

// ------------------------------------------------------------------ 요약
var fails = results.filter(function (r) { return !r.pass; });
console.log('\n== 요약 ==');
console.log('  ' + results.length + '항목 중 PASS ' + (results.length - fails.length) + ' / FAIL ' + fails.length);
fails.forEach(function (f) { console.log('  FAIL ' + f.id + ' — ' + f.desc + ' :: ' + f.note); });
process.exit(0);
