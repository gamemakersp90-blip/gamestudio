# root-dig — 실행 방법

설계 정본은 `games/root-dig/design.md`다. 수치는 `src/engine.js`의 `TUNING` 블록 한곳에 있다 (D-5).

## 플레이

```
# 저장소 루트에서
npx serve .        # 또는 아무 정적 서버
# 브라우저에서 /games/root-dig/src/index.html
```

`index.html`을 파일로 바로 열어도 동작한다 (외부 CDN 없음, D-2).
의존성 설치는 필요 없다 — 같은 저장소 안의 파일 둘(`engine.js`, `../art/draw.js`)을 상대경로로 불러올 뿐이다.

- 조작: 뿌리 끝 아래 후보 칸 3개 중 하나를 탭. 데스크톱은 `←` `↓` `→` 또는 `Z` `X` `C`.
- 암반 / 물 부족으로 잠긴 칸 / 후보가 아닌 칸을 눌러도 아무 일도 일어나지 않는다 (물도 안 줄어든다).
- 기록은 `localStorage['root-dig.best']`에 최고 깊이·점수만 저장한다. 저장소를 못 쓰면 "최고 —"로 표시되고 게임은 정상 동작한다.

## 자동 검증 (Node, 의존성 없음)

```
node games/root-dig/src/test/sim.js                # 3봇 x 시드 1~20 + DoD 판정표
node games/root-dig/src/test/sim.js --seeds 1-50   # 시드 범위 바꿔서
node games/root-dig/src/test/sim.js --json         # 기계 판독용 JSON 추가 출력
node games/root-dig/src/test/sim.js --trace 9 planner   # 시드 9 planner의 수별 트레이스
node games/root-dig/src/test/render-smoke.js       # index.html + art/draw.js 렌더 경로 스모크
```

두 러너 모두 실패하면 종료 코드 1을 돌려준다.

### 실측 기준값 (2026-12-19, D-014 적용 후)

`node .../sim.js --seeds 1-20` 과 `--seeds 1-50` 의 실제 출력. QA가 재측정했을 때 이 표와 달라지면 코드가 바뀐 것이다.

| 봇 | 깊이 중앙 (20 / 50) | 깊이 범위 (20 / 50) | 점수 중앙 (20 / 50) | 6단계+ (20 / 50) | 7단계+ (20 / 50) |
|---|---|---|---|---|---|
| random | 19.5 / 17 | 10~28 / 9~28 | 308 / 381 | 0 / 4 | 0 / 1 |
| greedy | 27.5 / 27.5 | 10~43 / 10~43 | 843 / 926 | 1 / 12 | 0 / 6 |
| planner | 41 / 41.5 | 30~51 / 26~53 | 1324 / 1414 | 12 / 37 | 6 / 23 |

- 두 범위 모두 DoD 11항목 전부 PASS, 종료 코드 0. 격자 감사 위반 0건, 종료 사유는 전부 `water`.
- 성장 임계치(`TUNING.STAGES`)는 **깊이에 영향을 주지 않는다.** 단계는 물·이동 동역학에 들어가지 않으므로,
  D-014 적용 전후로 3봇 x 50시드의 깊이 수열이 시드별로 완전히 동일했다. 깊이 수치가 움직이면 그건 버그다.

## 파일

| 파일 | 역할 |
|---|---|
| `engine.js` | 순수 로직. DOM/canvas를 건드리지 않는다. 브라우저는 `window.RootDig`, Node는 `module.exports` (D-3). |
| `index.html` | 렌더·입력 전용. 로직은 `engine.js`에만, 그림은 `../art/draw.js`에만 있다. |
| `../art/draw.js` | 아트 드로잉 정본 (artist 영역, 읽기만 한다). 브라우저는 `window.RootArt`, Node는 `module.exports`. |
| `test/bots.js` | `random` / `greedy` / `planner` 3봇. design.md "봇 정의" 그대로. |
| `test/sim.js` | 봇 러너 + DoD 측정 + 격자/상태 무결성 + 결정성 검사. |
| `test/render-smoke.js` | DOM/캔버스를 흉내 내어 `index.html` + `art/draw.js`의 그리기·입력 경로를 Node에서 실행. 나무 9단계·칸 6종·층 4종·입자 3종을 전부 한 번씩 그려 본다. |

## 엔진 API (QA가 쓰는 것)

```js
var E = require('./engine.js');
var st = E.createGame({ seed: 7, trace: true });   // trace:true면 st.trace에 수마다 기록
E.candidates(st);          // 후보 전부 {dir, col, depth, cell, cellName, rock, cost, locked, legal, gain}
E.passableCandidates(st);  // 암반 제외 (DoD-9의 "통행 가능 후보 수")
E.legalMoves(st);          // 암반도 아니고 물도 충분한 수
E.dig(st, col);            // 한 수. 둘 수 없으면 상태를 바꾸지 않고 false
E.rowAt(st, d);            // 깊이 d의 9칸. (seed, d)만의 함수다
E.makeRowSource(seed, cfg) // 게임 없이 행만 생성 (격자 감사용)
E.summary(st);             // {overReason, forcedEnd, finalDepth, finalScore, finalStage, mineralCount, ...}
```

- 행 생성은 **시드와 깊이만으로 결정된다** (R-10). 행 `d`의 난수는 `makeRng(hash2(seed, d))`에서 나오며 플레이 경로와 무관하다.
- 로직에 `Math.random()`을 쓰지 않는다. 렌더 입자에만 쓴다 (D-004).
- 브라우저에서는 `window.__ROOTDIG__`로 상태·입력 타임스탬프를 읽을 수 있다 (QA 계측용, 게임 로직은 쓰지 않는다).

## 아트 연결 (`../art/draw.js`)

`index.html`은 그림을 직접 그리지 않는다. `engine.js` 다음 줄에서 `<script src="../art/draw.js">`를
불러와 `window.RootArt`(아래 `A`)에 전부 위임한다. 임시 구현은 남겨 두지 않았다.

| 호출 | 좌표 계약 |
|---|---|
| `A.drawSky(ctx, stage, 0, 0, 390, 268)` | 지상 배경. `stage`가 오를수록 밝아진다 |
| `A.drawTree(ctx, stage, 0, 52, 390, 216)` | **밑동 = 박스 아래 중앙.** 설계 300x216 → 배율 1, 밑동 `(195, 268)`. 종료 화면은 `(45, 204, 300, 216)` |
| `A.drawGround(ctx, 0, 268, 390, 4)` | 지표선 |
| `A.drawLayerBg(ctx, li, 0, rowTop, 390, 40, d)` | 층 배경 한 행. 7번째 인자는 결 해시 키 = 행 깊이 |
| `A.PALETTE.layers[li].line` | 칸 경계선 색 |
| `A.drawCellIcon(ctx, cell, cx, cy, 40, alpha)` | `cx, cy`는 **칸 중심**. `cell`은 엔진의 칸 코드(0~5) 그대로 |
| `A.drawRootTrail(ctx, pts, 5)` | `pts = [{x,y}]`, 지표면 점 포함. 최근 5칸이 밝다 |
| `A.spawnParticles(kind, x, y, {x,y})` | `'water' \| 'nutrient' \| 'mineral'`. 반환 배열을 `parts`에 concat |
| `A.stepParticles(parts, dt)` / `A.drawParticles(ctx, parts)` | 입자는 **격자 클립 밖**에서 그린다 (양분이 지상까지 올라간다) |

- 입자는 장식 전용이라 `Math.random()`이 들어 있지만(D-004 허용 범위), `parts`는 게임 상태를 읽지도 쓰지도 않는다.
  입자를 전부 꺼도 깊이·점수·종료는 한 치도 달라지지 않는다.
- **`draw.js`를 못 불러온 경우** `index.html` 안의 `fallbackArt()`가 같은 시그니처의 최소 도형으로 대체한다.
  콘솔에 경고를 찍고 `window.__ROOTDIG__.artOk === false`가 된다. 게임은 그대로 플레이 가능하다.
- 렌더 비용: 플레이 중 프레임당 캔버스 호출 약 3,900회, 그라디언트 생성 약 129개
  (칸 아이콘 135개 + 층 배경 15행). 실기 프레임 측정은 QA 몫이다.
