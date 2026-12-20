// 바로가기(5·10웨이브 ▶)로 들어갔을 때 그 웨이브 기물이 놓이는지만 따로 확인한다.
// jumpTo(J)는 JUMPS의 객체를 받고, 실제 점프는 병종 고르기를 J.picks번 끝낸 뒤 finishPick에서 완료된다.
const path = require('path');
process.env.PH_SRC = process.env.PH_SRC || path.join(__dirname, '..', 'src', 'index.html');
const { open } = require('../../pinball-hero/qa/tools/_open');
(async () => {
  const { browser, page, errors } = await open();
  console.log(JSON.stringify(await page.evaluate(() => {
    const G = window.__game, out = {};
    for (const k of [0, 1]) {
      G.reset();
      jumpTo(JUMPS[k]);
      let n = 0;
      while (G.S.jumping && n++ < 50) { G.S.sel = 2; applyPick(); if (G.S.phase === 'pick' && !G.S.morph) continue; for (let i = 0; i < 30; i++) G.update(1 / 60); }
      out['jump' + JUMPS[k].to] = { wave: G.S.wave, fix: G.S.fix, phase: G.S.phase, expected: G.FIX_WAVE[G.S.wave - 1] };
    }
    return out;
  }), null, 1), errors);
  await browser.close();
})();
