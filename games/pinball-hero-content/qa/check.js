// pinball-hero-content 전용 확인: 웨이브 기물이 배정표대로 놓이는지, 공을 가두지 않는지,
// PUSH 하나로 전투까지 가는지, 새 훅이 규칙대로 동작하는지. 화면은 390x844 스크린샷으로 남긴다.
// 사용: node games\pinball-hero-content\qa\check.js [--src 다른/index.html]
//  (기준판에 --src를 걸면 기물 관련 항목은 전부 'n/a'로 나온다 — 비교용)
const path = require('path');
// _open은 --src가 없으면 "도구가 있는 게임"(= 기준판)을 연다. 이 도구는 변형판 전용이므로 기본값을 바꿔 둔다.
process.env.PH_SRC = process.env.PH_SRC || path.join(__dirname, '..', 'src', 'index.html');
const { open } = require('../../pinball-hero/qa/tools/_open');

(async () => {
  const { browser, page, errors, src } = await open();
  const shotDir = path.join(__dirname, 'shots');

  const r = await page.evaluate(() => {
    const G = window.__game, out = {};

    // ── 1. 첫 화면: 기물이 1웨이브 것으로 놓여 있나
    G.reset();
    out.fixAtWave1 = G.S.fix || null;
    out.fixWaveTable = G.FIX_WAVE || null;

    // ── 2. C-1/C-3: PUSH만 눌러 첫 입수와 전투까지 몇 초 걸리나
    let f = 0, firstLand = null, toBattle = null;
    const army0 = () => G.S.army;
    while (f++ < 60 * 120) {
      const S = G.S;
      if (S.phase === 'aim') S.hold = true;                       // 입력은 PUSH 꾹 하나뿐
      const a = army0(), ph = S.phase;
      G.update(1 / 60);
      if (firstLand === null && G.S.army > a) firstLand = +(f / 60).toFixed(2);
      if (ph !== 'battle' && G.S.phase === 'battle') { toBattle = +(f / 60).toFixed(2); break; }
    }
    out.pushOnly = { firstLandSec: firstLand, toBattleSec: toBattle, armyAtBattle: G.S.army };

    // ── 3. 웨이브별 기물이 배정표와 일치하나 (10웨이브까지 실제로 진행)
    const seen = {};
    G.reset(); let n = 0;
    while (!['win', 'lose'].includes(G.S.phase) && n++ < 60 * 1500) {
      const S = G.S;
      seen[S.wave] = seen[S.wave] || S.fix;
      if (S.phase === 'aim') S.hold = true;
      if (S.phase === 'pick' && !S.morph) { S.sel = 2; applyPick(); }
      if (S.phase === 'relic' && S.reel.stopped >= 3) { const P = S.reel.picks; S.reel.sel = P.indexOf([...P].sort((a, b) => b.t - a.t)[0]); takeRelic(); }
      if (S.phase === 'battle' && S.caps > 0 && S.summoned < 2) summon();
      G.update(1 / 60);
    }
    out.fixPerWave = seen;
    out.reachedWave = G.S.wave;
    out.endPhase = G.S.phase;
    out.fixMatchesTable = G.FIX_WAVE ? Object.entries(seen).every(([w, id]) => id === G.FIX_WAVE[w - 1]) : null;

    // ── 4. 바로가기(5·10웨이브 ▶)로 들어가도 그 웨이브 기물이 놓이나
    //    jumpTo(J)는 JUMPS의 객체를 받는다. 실제 점프는 병종 고르기를 J.picks번 끝낸 뒤 finishPick에서 완료된다.
    out.jump = {};
    for (const k of [0, 1]) {
      G.reset(); jumpTo(JUMPS[k]); let j = 0;
      while (G.S.jumping && j++ < 50) { G.S.sel = 2; applyPick(); if (G.S.phase === 'pick' && !G.S.morph) continue; for (let i = 0; i < 30; i++) G.update(1 / 60); }
      out.jump['w' + JUMPS[k].to] = { wave: G.S.wave, fix: G.S.fix, expected: G.FIX_WAVE[G.S.wave - 1] };
    }

    // ── 5. 새 훅 setFix: aim·fired===0에서만 먹히나
    G.reset();
    setFix('chute');                       const okAim = G.S.fix;
    setFix('없는id');                      const okBad = G.S.fix;
    G.S.hold = true; for (let i = 0; i < 60; i++) G.update(1 / 60);   // 몇 발 쏜다
    const firedNow = G.S.fired; setFix('wedge');
    out.setFix = { afterAimCall: okAim, afterBadId: okBad, firedWhenBlocked: firedNow, afterFiredCall: G.S.fix };

    // ── 6. 끼임: 5판 돌려 S.stuck(공 25초 초과 복귀) 누적과 nudge 수
    let stuck = 0, nudge = 0, games = 0;
    for (let g = 0; g < 5; g++) {
      G.reset(); let k = 0;
      while (!['win', 'lose'].includes(G.S.phase) && k++ < 60 * 1500) {
        const S = G.S;
        if (S.phase === 'aim') S.hold = true;
        if (S.phase === 'pick' && !S.morph) { S.sel = 2; applyPick(); }
        if (S.phase === 'relic' && S.reel.stopped >= 3) { S.reel.sel = 0; takeRelic(); }
        if (S.phase === 'battle' && S.caps > 0 && S.summoned < 2) summon();
        G.update(1 / 60);
      }
      stuck += G.S.stuck || 0; nudge += G.S.nudge || 0; games++;
    }
    out.stuck5games = { games, stuckTotal: stuck, nudgeTotal: nudge };

    // ── 7. 재시작이 탭 한 번인가 (C-4): reset 한 번으로 1웨이브 aim 복귀
    G.reset();
    out.restart = { phase: G.S.phase, wave: G.S.wave, fix: G.S.fix || null };
    return out;
  });

  // ── 8. 390x844 화면 — 기물 4모양을 눈으로 확인할 수 있게 웨이브별로 한 장씩
  const shots = [];
  for (const w of [1, 2, 3, 5]) {
    await page.evaluate((w) => {
      const G = window.__game; G.reset();
      if (w > 1) { if (typeof setFix === 'function') setFix(G.FIX_WAVE[w - 1]); }
      G.S.hold = true; for (let i = 0; i < 60 * 6; i++) G.update(1 / 60);   // 공 몇 개 굴려 둔다
      G.draw();
    }, w);
    const f = path.join(shotDir, `wave${w}.png`);
    await page.screenshot({ path: f });
    shots.push(path.relative(process.cwd(), f));
  }

  console.log(JSON.stringify({ src, ...r, shots, pageErrors: errors.slice(0, 5) }, null, 1));
  await browser.close();
})();
