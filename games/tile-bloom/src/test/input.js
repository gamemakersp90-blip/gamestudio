/* 입력 계약 검사 — index.html의 포인터·키보드 경로를 헤드리스로 관측한다.
 * 브라우저 없이 render-smoke의 DOM/canvas 스텁 위에서 실제 핸들러를 돌린다.
 *   - 누르면 예고, 떼면 투하 (한 손가락 제스처 하나)
 *   - 격자 사각형 밖의 좌표는 예고도 투하도 하지 않는다
 *   - devicePixelRatio를 반영하되 로직 좌표계는 390x844 고정
 *   - 누름/뗌이 같은 프레임에 반영된다 (대기 없음)
 * 실행: node games/tile-bloom/src/test/input.js
 */
'use strict';
var smoke = require('./render-smoke.js');

var fails = 0;
function ok(label, cond, extra) {
  console.log((cond ? 'PASS  ' : 'FAIL  ') + label + (extra === undefined ? '' : '  [' + extra + ']'));
  if (!cond) fails++;
}

var h = smoke.run({ frames: 0 });
var ctx = h.sandbox.document.getElementById('c').getContext();
var canvasEl = h.sandbox.document.getElementById('c');

// 프레임마다 열 강조 fillRect(폭 66)의 x를 기록한다
var rects = [];
var origFillRect = ctx.fillRect;
ctx.fillRect = function (x, y, w, hh) { rects.push({ x: x, y: y, w: w, h: hh }); origFillRect.apply(ctx, arguments); };

function frame() { rects = []; h.calls.texts.length = 0; h.pump(1); }
function hiCols() {
  return rects.filter(function (r) { return Math.abs(r.w - 66) < 0.01; }).map(function (r) { return r.x; });
}
function texts() { return h.calls.texts.join(' | '); }
function seeds() {
  var t = h.calls.texts.filter(function (s) { return s.indexOf('남은 씨앗') === 0; })[0];
  return t ? parseInt(t.replace(/[^0-9]/g, ''), 10) : null;
}
function pt(type, x, y, id) {
  h.fire(type, {
    clientX: x, clientY: y, pointerId: id === undefined ? 1 : id,
    cancelable: true, preventDefault: function () {}
  });
}

// --- 타이틀 -----------------------------------------------------------
frame();
ok('타이틀 프레임', texts().indexOf('아무 곳이나 탭') >= 0);

// 타이틀은 화면 아무 곳이나 (판 밖 좌표)
pt('pointerdown', 10, 40);
frame();
ok('타이틀: 판 밖 탭으로 시작됨', seeds() === 90, '씨앗 ' + seeds());
ok('BUG-5 빈 판 HUD = 키운 것: —', texts().indexOf('키운 것: —') >= 0, texts().split(' | ').slice(0, 5).join(' / '));

// 타이틀 탭의 pointerup이 씨앗을 소모하지 않는다
pt('pointerup', 10, 40);
frame();
ok('타이틀 탭의 up은 투하하지 않음', seeds() === 90, '씨앗 ' + seeds());

// --- BUG-1: 누르면 예고, 떼면 투하 -------------------------------------
pt('pointerdown', 50, 700);               // 0열 (x 30..96)
frame();
ok('누름 즉시(같은 프레임) 0열 예고', hiCols().indexOf(30) >= 0, 'hi=' + hiCols());
ok('누름만으로는 투하 안 함', seeds() === 90, '씨앗 ' + seeds());

pt('pointermove', 340, 700);              // 4열 (x 294..360)
frame();
ok('끌면 예고가 4열로 따라옴', hiCols().indexOf(294) >= 0, 'hi=' + hiCols());
ok('끄는 중에도 투하 안 함', seeds() === 90, '씨앗 ' + seeds());

pt('pointerup', 340, 700);
frame();
ok('뗀 순간(같은 프레임) 투하됨', seeds() === 89, '씨앗 ' + seeds());

// --- BUG-2: 판 밖 입력은 무시 ------------------------------------------
pt('pointerdown', 195, 62);               // 점수 글자 위
frame();
ok('판 밖(HUD) 누름 → 예고 없음', hiCols().length === 0, 'hi=' + hiCols());
pt('pointerup', 195, 62);
frame();
ok('판 밖 탭 → 씨앗 소모 없음', seeds() === 89, '씨앗 ' + seeds());

pt('pointerdown', 4, 820);                // 판 왼쪽 아래 바깥
pt('pointerup', 4, 820);
frame();
ok('판 왼쪽 바깥 탭 → 씨앗 소모 없음', seeds() === 89, '씨앗 ' + seeds());

pt('pointerdown', 195, 800);              // 판 아래 (y > 790)
pt('pointerup', 195, 800);
frame();
ok('판 아래 탭 → 씨앗 소모 없음', seeds() === 89, '씨앗 ' + seeds());

// 판 안에서 눌렀다가 판 밖에서 떼면 취소
pt('pointerdown', 50, 700);
frame();
ok('취소 시나리오: 누름 예고 뜸', hiCols().length > 0, 'hi=' + hiCols());
pt('pointermove', 195, 62);
frame();
ok('판 밖으로 끌면 예고가 꺼짐', hiCols().length === 0, 'hi=' + hiCols());
pt('pointerup', 195, 62);
frame();
ok('판 밖에서 떼면 투하 취소', seeds() === 89, '씨앗 ' + seeds());

// pointercancel
pt('pointerdown', 50, 700);
h.fire('pointercancel', { pointerId: 1, cancelable: true, preventDefault: function () {} });
pt('pointerup', 50, 700);
frame();
ok('pointercancel 후 up → 투하 안 함', seeds() === 89, '씨앗 ' + seeds());

// 정상 한 수 더
pt('pointerdown', 195, 700);
pt('pointerup', 195, 700);
frame();
ok('정상 제스처 1회 = 1수', seeds() === 88, '씨앗 ' + seeds());

// --- 데스크톱 hover (누르지 않은 pointermove) ---------------------------
pt('pointermove', 50, 700);
frame();
ok('누르지 않은 hover 예고 유지 (0열)', hiCols().indexOf(30) >= 0, 'hi=' + hiCols());
ok('hover만으로는 투하 안 함', seeds() === 88, '씨앗 ' + seeds());

// --- 키보드 -------------------------------------------------------------
h.fire('keydown', { code: 'ArrowRight', preventDefault: function () {} });
frame();
ok('→ 키로 예고 이동 (1열)', hiCols().indexOf(96) >= 0, 'hi=' + hiCols());
h.fire('keydown', { code: 'Space', preventDefault: function () {} });
frame();
ok('스페이스로 투하', seeds() === 87, '씨앗 ' + seeds());
h.fire('keydown', { code: 'Digit5', preventDefault: function () {} });
frame();
ok('숫자키 5로 투하', seeds() === 86, '씨앗 ' + seeds());

// --- BUG-3: DPR ---------------------------------------------------------
ok('기본 DPR 1 → 백버퍼 390x844', canvasEl.width === 390 && canvasEl.height === 844,
   canvasEl.width + 'x' + canvasEl.height);
h.sandbox.window.devicePixelRatio = 3;
h.fire('resize', {});
frame();
ok('DPR 3 → 백버퍼 1170x2532', canvasEl.width === 1170 && canvasEl.height === 2532,
   canvasEl.width + 'x' + canvasEl.height);
ok('DPR 3에서도 로직 좌표 유지 (0열 강조 x=30, 폭 66)',
   (pt('pointermove', 50, 700), frame(), hiCols().indexOf(30) >= 0), 'hi=' + hiCols());
h.sandbox.window.devicePixelRatio = 5;
h.fire('resize', {});
frame();
ok('DPR 상한 3 → 1170x2532 유지', canvasEl.width === 1170 && canvasEl.height === 2532,
   canvasEl.width + 'x' + canvasEl.height);
h.sandbox.window.devicePixelRatio = 2;
h.fire('resize', {});
frame();
ok('DPR 2 → 780x1688', canvasEl.width === 780 && canvasEl.height === 1688,
   canvasEl.width + 'x' + canvasEl.height);
ok('DPR 변경 후에도 투하 동작', (pt('pointerdown', 50, 700), pt('pointerup', 50, 700), frame(), seeds() === 85),
   '씨앗 ' + seeds());

// --- 종료 → 재시작 (화면 아무 곳이나) -----------------------------------
var guard = 0;
while (texts().indexOf('탭해서 다시') < 0 && guard++ < 400) {
  h.fire('keydown', { code: 'Digit' + (1 + (guard % 5)), preventDefault: function () {} });
  frame();
}
ok('한 판이 끝난다 (종료 화면 도달)', texts().indexOf('탭해서 다시') >= 0, guard + '회 입력');

h.pump(40);                                  // 400ms 죽은 탭 가드 경과
frame();
pt('pointerdown', 10, 40);                   // 판 밖이어도 종료 화면은 받는다
pt('pointerup', 10, 40);
frame();
ok('종료 화면: 판 밖 탭으로 재시작', seeds() === 90, '씨앗 ' + seeds());

console.log('\n' + (fails ? fails + '건 실패' : '전부 통과'));
process.exit(fails ? 1 : 0);
