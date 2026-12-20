// 일회용 QA 스크립트(실행 못 함) — S.caps 접근자 호환, 훅 존재, JS 에러, 390x844 스크린샷.
// 이 QA 세션에서는 Bash 도구가 .exe 실행(chrome.exe 포함) 전부를 거부해 헤드리스 브라우저를 못 띄웠다.
// report.md "확인 못 함" 항목 참고. 코드는 작성했으나 결과 없음 — 다음 QA가 같은 환경 제약이 없으면 그대로 쓸 수 있다.
const { open, args } = require('../../pinball-hero/qa/tools/_open');
const path = require('path');
(async () => {
  const { browser, page, errors, src } = await open();
  page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

  const r = await page.evaluate(() => {
    const G = window.__game;
    const log = {};
    G.reset();
    // 1) 훅 존재 확인
    log.hooksExist = {
      setFoeMix: typeof window.setFoeMix === 'function' || typeof G.setFoeMix === 'function',
      heroPlan: typeof window.heroPlan === 'function' || typeof G.heroPlan === 'function',
      spawnHeroOnGame: typeof G.spawnHero === 'function',
      summonOnGame: typeof G.summon === 'function',
    };
    // 2) S.caps getter 초기값
    log.capsInitial = G.S.caps;
    log.capQInitial = [...G.S.capQ];
    // 3) 강제로 범퍼를 쳐서 캡슐을 쌓는다 (bumperHit은 전역이 아니므로 bump 카운터를 직접 채우고 S.caps setter로 채워본다)
    G.S.caps = 3; // setter 경유 — 늘어날 때 rollKind()로 채워지는지
    log.capsAfterSetTo3 = G.S.caps;
    log.capQAfterSetTo3 = [...G.S.capQ];
    log.capQHasUndefined = G.S.capQ.some(v => v === undefined);
    // 줄이기
    G.S.caps = 1;
    log.capsAfterSetTo1 = G.S.caps;
    log.capQAfterSetTo1 = [...G.S.capQ];
    // 다시 늘리기 (3연속 금지 로직 포함해서 확인)
    G.S.caps = 5;
    log.capQAfterSetTo5 = [...G.S.capQ];
    // 같은 종류 3연속이 있는지 확인 (반복 샘플링)
    let triple = 0;
    for (let i=0;i<500;i++) {
      G.S.caps = 0;
      for (let j=0;j<40;j++) G.S.caps = G.S.caps+1; // 하나씩 늘려 rollKind 여러 번 호출
      const q = G.S.capQ;
      for (let k=0;k+2<q.length;k++) if (q[k]===q[k+1] && q[k+1]===q[k+2]) triple++;
    }
    log.tripleCount500x40 = triple;
    return log;
  });

  // 전투까지 진행: aim -> battle, 캡슐 쌓고 소환
  const battle = await page.evaluate(() => {
    const G = window.__game;
    G.reset();
    const log = {};
    let n = 0;
    while (G.S.phase !== 'battle' && n++ < 60*200) {
      const S = G.S;
      if (S.phase === 'aim') S.hold = true;
      if (S.phase === 'pick' && !S.morph) { S.sel = 0; applyPick(); }
      if (S.phase === 'relic' && S.reel.stopped >= 3) { S.reel.sel = 0; takeRelic(); }
      G.update(1/60);
    }
    log.reachedBattle = G.S.phase === 'battle';
    log.armyAtStartSet = G.S.armyAtStart;
    // heroPlan 호출
    log.heroPlan1 = window.heroPlan();
    // 전투 중 S.caps로 직접 캡슐 채워 넣고 summon 시도
    G.S.caps = 2;
    log.capsBeforeSummon = G.S.caps;
    log.queueBeforeSummon = [...G.S.capQ];
    const beforeHeroes = G.S.U.filter(u=>u.big).length;
    summon();
    log.capsAfterSummon = G.S.caps;
    log.queueAfterSummon = [...G.S.capQ];
    log.summonedCount = G.S.summoned;
    // advance a bit so drop resolves into hero
    for (let i=0;i<60;i++) G.update(1/60);
    log.heroesAfterDrop = G.S.U.filter(u=>u.big).length;
    log.heroPlan2 = window.heroPlan();
    // setFoeMix 테스트
    log.setFoeMixResult = window.setFoeMix(9, { enemy: 50, ehp: 10 });
    return log;
  });

  await page.evaluate(() => { window.__game.reset(); });
  await page.waitForTimeout(100);
  // battle 단계까지 다시 진행해서 스크린샷 (엄지로 PUSH 누른 상태 가정 - 캡슐 버튼 영역)
  await page.evaluate(async () => {
    const G = window.__game;
    let n = 0;
    while (G.S.phase !== 'battle' && n++ < 60*200) {
      const S = G.S;
      if (S.phase === 'aim') S.hold = true;
      if (S.phase === 'pick' && !S.morph) { S.sel = 0; applyPick(); }
      if (S.phase === 'relic' && S.reel.stopped >= 3) { S.reel.sel = 0; takeRelic(); }
      G.update(1/60);
    }
    G.S.caps = 5;
    G.S.hold = false;
  });
  await page.waitForTimeout(50);
  await page.screenshot({ path: path.join(__dirname, 'shot_battle_390x844.png') });

  console.log(JSON.stringify({ src, hookChecks: r, battle, pageErrors: errors }, null, 1));
  await browser.close();
})();
