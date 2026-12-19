// 영웅 값어치: 병사 100명(일반 50·방패 15·궁병 15·공병 10·의무 10)에 같은 영웅 2명을 처음부터 넣고 싸운 결과.
// 사용: node heroes.js 14 [--src ...]
const { open, args } = require('./_open');
(async () => {
  const N = +(args()[0] || 14);
  const { browser, page, errors, src } = await open();
  const r = await page.evaluate((N) => {
    const G = window.__game, out = {};
    for (const w of [4,7]) for (const k of [-1,0,1,2]) { let win = 0, left = 0;
      for (let i = 0; i < N; i++) { G.reset(); const S = G.S; S.wave = w; S.army = 100;
        S.roster = [...Array(50).fill('n'), ...Array(15).fill('s'), ...Array(15).fill('a'), ...Array(10).fill('g'), ...Array(10).fill('m')]; startBattle();
        if (k >= 0) { spawnHero(k, 150, 440); spawnHero(k, 210, 440); }
        let n = 0; while (S.phase === 'battle' && n++ < 60*70) G.update(1/60); if (S.phase === 'clear') { win++; left += S.left; } }
      out[`wave${w} ${['없음','검사','마법사','마창사'][k+1]}×2`] = `${win}/${N} 이김, 남은 병사 ${win ? Math.round(left/win) : 0}`; }
    return out; }, N);
  console.log(JSON.stringify({ src, result: r, pageErrors: errors.slice(0,5) }, null, 1));
  await browser.close();
})();
