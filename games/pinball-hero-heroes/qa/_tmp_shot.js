// 일회용: 390x844에서 캡슐 레일·전투 화면을 실제로 그려서 스크린샷을 뜬다.
// _tmp_check.js의 스크린샷은 __pause 때문에 draw()가 안 불려 초기 화면이 찍혔다. 여기서는 draw()를 직접 부른다.
const { open } = require('../../pinball-hero/qa/tools/_open');
const path = require('path');
(async () => {
  const { browser, page, errors } = await open();

  // 1) 핀볼 화면 + 캡슐 레일에 3종이 쌓인 상태
  await page.evaluate(() => {
    const G = window.__game;
    G.reset();
    const S = G.S;
    for (let i = 0; i < 60 * 8; i++) { if (S.phase === 'aim') S.hold = true; G.update(1 / 60); }
    S.capQ.length = 0; S.capQ.push(0, 1, 2, 0);
    S.hold = true;
    G.update(1 / 60); G.draw();
  });
  await page.screenshot({ path: path.join(__dirname, 'shot_rail_390x844.png') });

  // 2) 전투 화면 (캡슐 쌓인 채, PUSH 자리 = 소환 버튼)
  await page.evaluate(() => {
    const G = window.__game;
    const S = G.S;
    let n = 0;
    while (S.phase !== 'battle' && n++ < 60 * 400) {
      if (S.phase === 'aim') S.hold = true;
      if (S.phase === 'pick' && !S.morph) { S.sel = 0; applyPick(); }
      if (S.phase === 'relic' && S.reel.stopped >= 3) { S.reel.sel = 0; takeRelic(); }
      G.update(1 / 60);
    }
    S.capQ.length = 0; S.capQ.push(1, 2, 0);
    for (let i = 0; i < 60 * 6; i++) G.update(1 / 60);
    G.draw();
  });
  await page.screenshot({ path: path.join(__dirname, 'shot_battle2_390x844.png') });

  console.log(JSON.stringify({ pageErrors: errors }, null, 1));
  await browser.close();
})();
