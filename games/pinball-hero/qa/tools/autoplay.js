// 자동 플레이 N판: 클리어율, 진 웨이브, 시간 초과, 웨이브별 남은 병사, 한 판 시간(게임 속), 전투당 소환 수.
// 선택 규칙: 병종은 강화가 뜨면 강화(×5 칸 먼저), 아니면 일반병 칸을 바꾸고, 없으면 1성 칸 중 무작위.
// 유물은 높은 등급, 캡슐은 생기는 대로 바로 소환(전투당 2개).
// 사용: node autoplay.js 40 [--src 다른/index.html]
const { open, args } = require('./_open');
(async () => {
  const N = +(args()[0] || 40);
  const { browser, page, errors, src } = await open();
  const r = await page.evaluate((N) => {
    const G = window.__game; let wins = 0; const death = {}, left = {}; let timeouts = 0, pin = 0, bat = 0, winGames = 0, battles = 0, summons = 0, zeroSum = 0;
    for (let g = 0; g < N; g++) {
      G.reset(); let n = 0, tp = 0, tb = 0;
      while (!['win','lose'].includes(G.S.phase) && n++ < 60*1500) {
        const S = G.S;
        if (S.phase === 'aim') S.hold = true;
        if (S.phase === 'pick' && !S.morph) { let c = [0,1,2,3,4];
          const ups = c.filter(i => S.offer[i] === S.jobs[i]).sort((a,b) => S.per[b]-S.per[a]), nn = c.filter(i => S.jobs[i] === 'n'), one = c.filter(i => S.stars[i] < 2);
          c = ups.length ? [ups[0]] : nn.length ? nn : one.length ? one : c; S.sel = c[Math.floor(Math.random()*c.length)]; applyPick(); }
        if (S.phase === 'relic' && S.reel.stopped >= 3) { const P = S.reel.picks; S.reel.sel = P.indexOf([...P].sort((a,b) => b.t-a.t)[0]); takeRelic(); }
        if (S.phase === 'battle' && S.caps > 0 && S.summoned < 2) summon();
        const ph = S.phase, w = S.wave; G.update(1/60);
        if (ph === 'aim' || ph === 'roll') tp += 1/60; if (ph === 'battle') tb += 1/60;
        if (ph === 'battle' && G.S.phase === 'clear') (left[w] = left[w] || []).push(G.S.left);
        if (ph === 'battle' && G.S.timeout && G.S.phase === 'lose') timeouts++;
        if (ph === 'battle' && ['clear','lose'].includes(G.S.phase)) { const sm = G.S.summoned || 0; battles++; summons += sm; if (!sm) zeroSum++; }   // 전투가 끝나는 순간의 S.summoned (startBattle에서 0으로 초기화됨)
      }
      if (G.S.phase === 'win') { wins++; winGames++; pin += tp; bat += tb; } else death[G.S.wave] = (death[G.S.wave]||0) + 1;
    }
    return { games:N, wins, clearRate: Math.round(wins/N*100)+'%', lostAtWave: death, timeouts,
      avgLeftPerWave: Object.fromEntries(Object.entries(left).map(([k,v]) => [k, Math.round(v.reduce((a,b)=>a+b,0)/v.length)])),
      clearGameSeconds: winGames ? { pinball: Math.round(pin/winGames), battleAtX1: Math.round(bat/winGames) } : null,
      battles, summonsTotal: summons,
      summonsPerBattle: battles ? +(summons/battles).toFixed(2) : null,
      zeroSummonBattles: battles ? zeroSum : null,
      zeroSummonRate: battles ? Math.round(zeroSum/battles*100)+'%' : null };
  }, N);
  console.log(JSON.stringify({ src, ...r, pageErrors: errors.slice(0,5) }, null, 1));
  await browser.close();
})();
