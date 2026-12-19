// 병종 한 가지의 값어치: 같은 기본 군대(일반·방패·궁병)에 병종 X를 15명 더해 싸운 결과 비교. 영웅·유물 없음.
// X 뒤에 2를 붙이면 2성(예: m2). 사용: node addon.js n,s,m,g,a,c,m2 12 [--src ...]
const { open, args } = require('./_open');
(async () => {
  const [list, Narg] = args(); const Xs = (list || 'n,s,m,g,a,c').split(','), N = +(Narg || 12);
  const { browser, page, errors, src } = await open();
  const r = await page.evaluate(([Xs, N]) => {
    const G = window.__game, ARMY = { 3:[40,15,15], 6:[55,15,15] }, out = {};
    for (const w of [3,6]) for (const X of Xs) { let win = 0, left = 0, rev = 0;
      for (let k = 0; k < N; k++) { G.reset(); const S = G.S; S.wave = w; const [n,s,a] = ARMY[w];
        S.roster = [...Array(n).fill('n'), ...Array(s).fill('s'), ...Array(a).fill('a'), ...Array(15).fill(X)]; S.army = S.roster.length; startBattle();
        let i = 0; while (S.phase === 'battle' && i++ < 60*65) G.update(1/60);
        rev += S.U.filter(u => u.revived).length; if (S.phase === 'clear') { win++; left += S.left; } }
      out[`wave${w} +15 ${X}`] = `${win}/${N} 이김, 남은 병사 ${win ? Math.round(left/win) : 0}${rev ? `, 부활 ${Math.round(rev/N)}` : ''}`; }
    return out; }, [Xs, N]);
  console.log(JSON.stringify({ src, result: r, pageErrors: errors.slice(0,5) }, null, 1));
  await browser.close();
})();
