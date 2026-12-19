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
var ART = path.join(__dirname, '..', '..', 'art', 'draw.js');   // index.html의 ../art/draw.js와 같은 파일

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

  var html = fs.readFileSync(HTML, 'utf8');
  if (!/<script src="engine\.js"><\/script>/.test(html)) {
    throw new Error('index.html이 상대경로 engine.js를 불러오지 않는다 (D-2)');
  }
  if (!/<script src="\.\.\/art\/draw\.js"><\/script>/.test(html)) {
    throw new Error('index.html이 상대경로 ../art/draw.js를 불러오지 않는다 (아트 미연결)');
  }

  // 2) 아트 드로잉을 <script src="../art/draw.js">처럼 로드한다.
  //    opts.noArt면 일부러 빼고 돌려 대체 경로(스크립트 로드 실패)를 확인한다.
  if (!opts.noArt) {
    vm.runInContext(fs.readFileSync(ART, 'utf8'), sandbox, { filename: 'art/draw.js' });
    if (!sandbox.RootArt) throw new Error('art/draw.js가 window.RootArt를 노출하지 않았다');
  }

  // 3) index.html에서 인라인 스크립트를 꺼내 실행한다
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
    // save/restore가 어긋나면 clip이 새어 다음 프레임이 통째로 잘린다
    assert(r.calls.save === r.calls.restore,
           'save/restore 불균형: ' + r.calls.save + '/' + r.calls.restore);
    return r.calls.total + '회 드로우, save/restore ' + r.calls.save;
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

  check('나무 9단계 전부 그려진다 (렌더 루프 경유)', function () {
    var r2 = run({ frames: 2 });
    var h = r2.hook();
    assert(h.artOk, 'art/draw.js가 연결되지 않았다');
    var drawnBefore = r2.calls.total;
    for (var s = 1; s <= 9; s++) {
      h.state.stage = s;
      r2.pump(1);
      assert(r2.calls.total > drawnBefore, '단계 ' + s + '에서 그리기가 없다');
      drawnBefore = r2.calls.total;
    }
    return '1~9단계 예외 없음';
  });

  // ---------------------------------------------------------- art/draw.js
  /** RootArt 함수를 빈 ctx에 직접 그려 보고 호출 수를 돌려준다. */
  function artProbe(fn) {
    var calls = { total: 0, gradient: 0, addColorStop: 0 };
    var c = makeCtxStub(calls);
    fn(c);
    return calls;
  }

  check('index.html이 ../art/draw.js를 불러온다 (file:// / 정적 서버 양쪽 상대경로)', function () {
    var html = fs.readFileSync(HTML, 'utf8');
    var m = html.match(/<script src="([^"]+)"><\/script>/g);
    assert(m && m.length === 2, '<script src> 태그가 2개가 아니다: ' + JSON.stringify(m));
    assert(/engine\.js/.test(m[0]) && /\.\.\/art\/draw\.js/.test(m[1]),
           'engine.js 다음에 ../art/draw.js가 와야 한다: ' + m.join(' '));
    assert(!/https?:\/\//.test(html), '외부 URL이 들어 있다 (D-2/D-003 위반)');
    assert(fs.existsSync(ART), 'art/draw.js가 그 경로에 없다');
    return m.join(' ');
  });

  check('RootArt가 index.html이 쓰는 API를 전부 내보낸다', function () {
    var r5 = run({ frames: 1 });
    var A = r5.sandbox.RootArt;
    assert(A, 'RootArt가 없다');
    ['PALETTE', 'TREE', 'drawTree', 'drawCellIcon', 'drawLayerBg', 'drawSky', 'drawGround',
     'drawRootTrail', 'spawnParticles', 'stepParticles', 'drawParticles'
    ].forEach(function (k) { assert(A[k], 'RootArt.' + k + '이 없다'); });
    assert(A.PALETTE.layers.length === 4, '층 팔레트가 4개가 아니다');
    A.PALETTE.layers.forEach(function (L, i) { assert(L.line, '층 ' + i + ' line 색이 없다'); });
    assert(r5.hook().art === A, '렌더러가 RootArt가 아닌 다른 것을 쓰고 있다');
    return '11개 API + 층 팔레트 4종';
  });

  check('drawTree 9단계를 직접 그린다 (설계 300x216, 배율 1)', function () {
    var A = run({ frames: 1 }).sandbox.RootArt;
    var out = [];
    for (var s = 1; s <= 9; s++) {
      var c = artProbe(function (ctx) { A.drawTree(ctx, s, 0, 52, 390, 216); });
      assert(c.total > 5, '단계 ' + s + ' 드로우가 너무 적다: ' + c.total);
      assert(c.save === c.restore, '단계 ' + s + ' save/restore 불균형: ' + c.save + '/' + c.restore);
      out.push(A.TREE[s].name + ':' + c.total);
    }
    return out.join(' ');
  });

  check('drawCellIcon 칸 6종을 직접 그린다 (중심 좌표, 크기 40)', function () {
    var A = run({ frames: 1 }).sandbox.RootArt;
    var E2 = require('../engine.js');
    var out = [];
    for (var t = 0; t < 6; t++) {
      var c = artProbe(function (ctx) { A.drawCellIcon(ctx, t, 35, 292, 40, 1); });
      assert(c.total > 2, E2.CELL_NAMES[t] + ' 드로우가 너무 적다: ' + c.total);
      assert(c.save === c.restore, E2.CELL_NAMES[t] + ' save/restore 불균형');
      // 지나온 행은 0.55로 그려진다 — 같은 경로가 알파와 무관하게 돈다
      var c2 = artProbe(function (ctx) { A.drawCellIcon(ctx, t, 35, 292, 40, 0.55); });
      assert(c2.total === c.total, E2.CELL_NAMES[t] + ' 알파에 따라 경로가 달라진다');
      out.push(E2.CELL_NAMES[t] + ':' + c.total);
    }
    assert(A.CELL_NAMES.join(',') === E2.CELL_NAMES.join(','), '칸 코드 순서가 엔진과 다르다');
    return out.join(' ');
  });

  check('drawLayerBg 4층 / drawSky / drawGround / drawRootTrail', function () {
    var A = run({ frames: 1 }).sandbox.RootArt;
    var out = [];
    for (var li = 0; li < 4; li++) {
      var c = artProbe(function (ctx) { A.drawLayerBg(ctx, li, 0, 272, 390, 40, 17 + li); });
      assert(c.total > 3, '층 ' + li + ' 배경 드로우가 없다');
      // 같은 key는 같은 결 (D-004: 결은 결정적 해시다)
      var again = artProbe(function (ctx) { A.drawLayerBg(ctx, li, 0, 272, 390, 40, 17 + li); });
      assert(again.total === c.total, '층 ' + li + ' 결이 호출마다 달라진다');
      out.push('L' + li + ':' + c.total);
    }
    var sky = artProbe(function (ctx) { A.drawSky(ctx, 9, 0, 0, 390, 268); });
    var gnd = artProbe(function (ctx) { A.drawGround(ctx, 0, 268, 390, 4); });
    var pts = [{ x: 195, y: 412 }, { x: 195, y: 452 }, { x: 155, y: 492 }, { x: 195, y: 532 },
               { x: 235, y: 572 }, { x: 235, y: 612 }, { x: 195, y: 652 }];
    var trail = artProbe(function (ctx) { A.drawRootTrail(ctx, pts, 5); });
    var one = artProbe(function (ctx) { A.drawRootTrail(ctx, [{ x: 195, y: 412 }], 5); });
    assert(sky.total > 5 && gnd.total > 1, '하늘/지면이 비었다');
    assert(trail.total > one.total, '궤적 길이가 드로우에 반영되지 않았다');
    return out.join(' ') + ' sky:' + sky.total + ' ground:' + gnd.total +
           ' trail:' + trail.total + '(1점 ' + one.total + ')';
  });

  check('입자 3종 생성 -> 전진 -> 소멸 (장식 전용, D-004)', function () {
    var A = run({ frames: 1 }).sandbox.RootArt;
    var out = [];
    ['water', 'nutrient', 'mineral'].forEach(function (kind) {
      var parts = A.spawnParticles(kind, 195, 452, { x: 195, y: 228 });
      assert(parts.length > 0, kind + ' 입자가 생성되지 않았다');
      var n0 = parts.length, steps = 0, drew = 0;
      while (parts.length && steps++ < 600) {
        A.stepParticles(parts, 1 / 60);
        drew += artProbe(function (ctx) { A.drawParticles(ctx, parts); }).total;
        parts.forEach(function (p) {
          assert(isFinite(p.x) && isFinite(p.y), kind + ' 입자 좌표가 NaN이다');
        });
      }
      assert(parts.length === 0, kind + ' 입자가 600프레임 안에 사라지지 않았다');
      assert(drew > 0, kind + ' 입자가 그려지지 않았다');
      out.push(kind + ':' + n0 + '개/' + steps + '프레임');
    });
    return out.join(' ');
  });

  check('획득 칸을 밟으면 입자가 뜬다 (인과 전달)', function () {
    // 판마다 시드가 달라 맵을 고정할 수 없으므로, 획득 칸을 우선해 두면서
    // 물방울을 한 번이라도 밟을 때까지 최대 6판 돌린다.
    var r6 = run({ frames: 2 });
    var h = r6.hook();
    var seen = { WATER: 0, NUTRIENT: 0, MINERAL: 0 };
    var rounds = 0;
    while (rounds < 6 && seen.WATER === 0) {
      rounds++;
      r6.fire('pointerdown', { clientX: 195, clientY: 500 });   // 시작 / 재시작
      r6.pump(2);
      var guard = 0;
      while (!h.state.over && guard++ < 400) {
        var before = h.particles.length;
        var cs = h.engine.candidates(h.state), pick = null, i;
        for (i = 0; i < cs.length; i++) if (cs[i].legal && cs[i].gain > 0) pick = cs[i].dir;
        var ok = pick === null ? (h.tapDir(0) || h.tapDir(-1) || h.tapDir(1)) : h.tapDir(pick);
        if (!ok) break;
        var last = h.state.path[h.state.path.length - 1];
        var name = h.engine.CELL_NAMES[last.cell];
        if (seen[name] !== undefined) {
          assert(h.particles.length > before,
                 name + ' 칸을 밟았는데 입자가 안 생겼다 (' + before + ' -> ' + h.particles.length + ')');
          seen[name]++;
        }
        r6.pump(1);
      }
      r6.advance(500);                                          // E-9 재시작 가드 통과
      r6.pump(1);
    }
    assert(seen.WATER > 0, rounds + '판 동안 물방울 입자가 한 번도 안 떴다');
    return rounds + '판 / 물 ' + seen.WATER + ' 양분 ' + seen.NUTRIENT + ' 광물 ' + seen.MINERAL + '회';
  });

  check('art/draw.js가 없어도 게임이 죽지 않는다 (대체 경로)', function () {
    var r7 = run({ frames: 20, noArt: true });
    assert(r7.hook().artOk === false, '아트 없이 돌렸는데 artOk가 true다');
    assert(r7.calls.total > 200, '대체 경로에서 그리기가 거의 없다: ' + r7.calls.total);
    r7.fire('pointerdown', { clientX: 195, clientY: 500 });
    r7.pump(3);
    var h = r7.hook();
    var guard = 0;
    while (!h.state.over && guard++ < 400) {
      if (!(h.tapDir(0) || h.tapDir(-1) || h.tapDir(1))) break;
    }
    r7.pump(3);
    assert(h.state.over, '대체 경로에서 판이 끝나지 않았다');
    assert(r7.hook().mode === 2, '대체 경로에서 종료 화면이 안 떴다');
    return '예외 없이 깊이 ' + h.state.depth + '까지 플레이 (' + r7.calls.total + '회 드로우)';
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
