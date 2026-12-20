// 일회용: C-1 근거 측정. PUSH만 꾹 눌렀을 때 첫 입수 / 첫 캡슐 적립(= 색·문양이 처음 보이는 시점) / 전투 진입.
// 같은 스크립트를 --src만 바꿔 기준판과 변형판 양쪽에 돌린다.
// 주의: reset()이 S를 새로 만든다. S를 밖에 붙잡아 두지 말고 매 프레임 G.S를 다시 읽는다.
const { open } = require('../../pinball-hero/qa/tools/_open');
(async () => {
  const { browser, page, errors, src } = await open();
  const r = await page.evaluate(() => {
    const G = window.__game;
    G.reset();
    const out = { firstLandSec: null, firstCapSec: null, firstCapKind: null, battleSec: null, armyAtBattle: null };
    for (let i = 0; i < 60 * 400; i++) {
      const S = G.S;
      if (S.phase === 'aim') S.hold = true;
      if (S.phase === 'pick' && !S.morph) { S.sel = 0; applyPick(); }
      if (S.phase === 'relic' && S.reel.stopped >= 3) { S.reel.sel = 0; takeRelic(); }
      G.update(1 / 60);
      const t = +(i / 60).toFixed(2), C = G.S;
      if (out.firstLandSec === null && C.army > 0) out.firstLandSec = t;
      if (out.firstCapSec === null && C.caps > 0) { out.firstCapSec = t; out.firstCapKind = C.capQ ? C.capQ[0] : 'n/a'; }
      if (C.phase === 'battle') { out.battleSec = t; out.armyAtBattle = C.army; break; }
    }
    return out;
  });
  console.log(JSON.stringify({ src, ...r, pageErrors: errors }, null, 1));
  await browser.close();
})();
