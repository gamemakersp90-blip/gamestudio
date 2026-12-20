// 390x844 실제 포인터 입력 프로브 (DoD 8 / C-1 / C-3 / C-4 확인용).
// _open.js를 쓰지 않는다 — 그쪽은 window.__pause=true로 게임을 멈추기 때문에
// "실제 시간에 손가락으로 누르면 어떻게 되는가"를 못 본다. 여기서는 멈추지 않고 진짜로 누른다.
// 사용: node touch-probe.js [--src 다른/index.html]
const path = require('path');
const { chromium } = require('playwright');

function srcPath() {
  const i = process.argv.indexOf('--src');
  const p = i > 0 ? process.argv[i + 1] : process.env.PH_SRC;
  return path.resolve(p || path.join(__dirname, '..', 'src', 'index.html'));
}

(async () => {
  const b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {});
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
  const errors = []; p.on('pageerror', e => errors.push(e.message));
  const logs = []; p.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') logs.push(m.type() + ': ' + m.text()); });
  await p.goto('file://' + srcPath().replace(/\\/g, '/'));
  await p.waitForTimeout(600);
  await p.evaluate(() => { window.__mute = true; });

  // 화면 좌표 변환 + 기하 확인
  const geo = await p.evaluate(() => {
    const cv = document.querySelector('canvas'), r = cv.getBoundingClientRect();
    const toScreen = (x, y) => ({ sx: r.left + x / 360 * r.width, sy: r.top + y / 780 * r.height });
    const led = { W: 64, H: 36, x: MID - 32, y: BUMPS[0].y - 18 };
    return {
      canvasRect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      push: PUSH, pushScreen: toScreen(PUSH.x, PUSH.y), led,
      ledScreen: toScreen(led.x + led.W / 2, led.y + led.H / 2),
      // PUSH 타원(+엄지 여유 반경) 이 LED 사각형을 침범하는가
      ledBottom: led.y + led.H, pushTop: PUSH.y - PUSH.ry,
      restartBtn: { x: 180, y: 398 }, restartScreen: toScreen(180, 398),
      phase0: window.__game.S.phase, wave0: window.__game.S.wave
    };
  });

  // --- C-3: 입력 → 화면 반응 지연 (페이지 안에서 잰다. CDP 왕복을 빼기 위해) ---
  await p.evaluate(() => {
    window.__lat = [];
    document.querySelector('canvas').addEventListener('pointerdown', () => {
      const t = performance.now();
      requestAnimationFrame(() => window.__lat.push(+(performance.now() - t).toFixed(1)));   // 입력 → 다음 그리기
    });
  });

  const { sx, sy } = geo.pushScreen;
  await p.mouse.move(sx, sy);
  const t0 = Date.now();
  await p.mouse.down();
  // S.hold 가 켜지고 첫 발이 나갈 때까지
  await p.waitForFunction(() => window.__game.S.hold === true, null, { timeout: 2000 }).catch(() => {});
  const holdMs = Date.now() - t0;
  await p.waitForFunction(() => window.__game.S.fired > 0, null, { timeout: 2000 }).catch(() => {});
  const firstBallMs = Date.now() - t0;
  // 첫 병사가 칸에 쌓일 때까지(핵심 재미 1: 쌓이는 맛)
  await p.waitForFunction(() => (window.__game.S.roster || []).length > 0, null, { timeout: 5000 }).catch(() => {});
  const firstSoldierMs = Date.now() - t0;

  // --- C-1 / DoD 8: PUSH 꾹 누르기만으로 1웨이브 전투까지 ---
  const timeline = [];
  let reached = null;
  for (let i = 0; i < 60; i++) {           // 최대 30초
    const s = await p.evaluate(() => ({ phase: window.__game.S.phase, wave: window.__game.S.wave, fired: window.__game.S.fired, army: window.__game.S.army || (window.__game.S.roster || []).length }));
    if (!timeline.length || timeline[timeline.length - 1].phase !== s.phase) timeline.push({ at: +((Date.now() - t0) / 1000).toFixed(1), ...s });
    if (s.phase === 'battle') { reached = +((Date.now() - t0) / 1000).toFixed(1); break; }
    // relic/pick 화면이 뜨면 PUSH만으로는 못 넘어간다 → 그대로 기록하고 중단
    if (s.phase === 'relic' || s.phase === 'pick') { reached = null; break; }
    await p.waitForTimeout(500);
  }
  await p.mouse.up();
  const stuckAt = timeline[timeline.length - 1];

  // relic 화면이면 탭 한 번으로 넘어가는지(릴 + 변경 버튼)
  let relicNote = null;
  if (stuckAt && stuckAt.phase === 'relic') {
    relicNote = '유물 룰렛 화면에서 멈춤 — PUSH 외 탭이 필요';
  }

  // --- C-4: 패배 화면에서 탭 한 번으로 재시작 ---
  await p.evaluate(() => { const S = window.__game.S; S.phase = 'lose'; });
  await p.waitForTimeout(200);
  const beforeReset = await p.evaluate(() => ({ phase: window.__game.S.phase, wave: window.__game.S.wave }));
  const r2 = geo.restartScreen;
  await p.mouse.move(r2.sx, r2.sy); await p.mouse.down(); await p.mouse.up();
  await p.waitForTimeout(300);
  const afterReset = await p.evaluate(() => ({ phase: window.__game.S.phase, wave: window.__game.S.wave, fired: window.__game.S.fired }));
  const inPageLatency = await p.evaluate(() => window.__lat);

  console.log(JSON.stringify({
    src: srcPath(), viewport: '390x844 (hasTouch)',
    geometry: geo,
    thumbOverlapsBallCounter: geo.pushTop < geo.ledBottom,
    latencyMs: { holdFlag: holdMs, firstBall: firstBallMs, firstSoldierInRoster: firstSoldierMs },
    inPageInputToFrameMs: inPageLatency,   // 입력 → 다음 그리기 (CDP 왕복 제외). C-3 판정용

    pushOnlyTimeline: timeline, battleReachedSec: reached, relicNote,
    restart: { beforeReset, afterReset, oneTapWorks: afterReset.phase !== 'lose' && afterReset.wave === 1 },
    pageErrors: errors, consoleErrors: logs
  }, null, 1));
  await b.close();
})();
