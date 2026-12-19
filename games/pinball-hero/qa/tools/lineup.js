// 병종 배치 고정 완주 시뮬: 5칸 병종을 1웨이브부터 고정하고 10웨이브 완주.
// 웨이브 끝 선택: 자기 칸 병종이 강화로 뜨면 강화(×5 칸 먼저), 아니면 바꾸지 않고 넘어감. 유물 높은 등급, 캡슐 바로 소환.
// 배치 문자: n 일반 s 방패 m 의무 g 공병 a 궁병 c 기병 (칸 1~5 순서, 가운데가 ×5).
// 사용: node lineup.js nnnnn,sssss,ggggg 30 [적배율, 예: 1.35] [--src ...]
const { open, args } = require('./_open');
(async () => {
  const [list, Narg, mulArg] = args(); const lineups = (list || 'nnnnn,sssss,mmmmm,ggggg,aaaaa,ccccc').split(','), N = +(Narg || 30), MUL = +(mulArg || 1);
  const { browser, page, errors, src } = await open();
  const out = {};
  for (const L of lineups) {
    out[L] = await page.evaluate(([L, N, MUL]) => {
      const G = window.__game;
      if (MUL !== 1 && !window.__mulDone) { window.__mulDone = 1; EHP.forEach((v,i) => EHP[i] = v*MUL); EATK.forEach((v,i) => EATK[i] = v*(1+(MUL-1)*.6)); for (const k in CASTLE) { CASTLE[k].php *= MUL; CASTLE[k].patk *= (1+(MUL-1)*.6); } }
      let wins = 0; const death = {};
      for (let g = 0; g < N; g++) {
        G.reset(); G.S.jobs = L.split(''); let n = 0;
        while (!['win','lose'].includes(G.S.phase) && n++ < 60*1500) {
          const S = G.S;
          if (S.phase === 'aim') S.hold = true;
          if (S.phase === 'pick' && !S.morph) { const c = [0,1,2,3,4].filter(i => S.offer[i] === S.jobs[i] && S.stars[i] < 2 && S.jobs[i] !== 'n').sort((a,b) => S.per[b]-S.per[a]); if (c.length) { S.sel = c[0]; applyPick(); } else { S.wave++; startWave(); } }
          if (S.phase === 'relic' && S.reel.stopped >= 3) { const P = S.reel.picks; S.reel.sel = P.indexOf([...P].sort((a,b) => b.t-a.t)[0]); takeRelic(); }
          if (S.phase === 'battle' && S.caps > 0 && S.summoned < 2) summon();
          G.update(1/60);
        }
        if (G.S.phase === 'win') wins++; else death[G.S.wave] = (death[G.S.wave]||0) + 1;
      }
      return { wins: `${wins}/${N}`, lostAtWave: death };
    }, [L, N, MUL]);
    console.error(L, JSON.stringify(out[L]));
  }
  console.log(JSON.stringify({ src, enemyMul: MUL, result: out, pageErrors: errors.slice(0,5) }, null, 1));
  await browser.close();
})();
