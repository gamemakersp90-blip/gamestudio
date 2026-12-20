# 핀볼히어로 · 영웅 역할 분화 (pinball-hero-heroes) — 실행·테스트

기준판 `games/pinball-hero/src/index.html`의 커밋 **`6b8f99e`** 를 복사해 시작했다.
바꾼 열린 축은 **`heroes`(캡슐 영웅) 하나**다. 설계 정본은 `../design.md` 3절.

## 파일
- `index.html` — 게임 전체(HTML 한 장, 외부 요청 없음). `<script id="gm-meta">` 블록은 기준판 그대로 유지한다.

## 실행
- 그냥 `index.html`을 브라우저로 연다. 360×780 논리 해상도, 조작은 PUSH 하나(기준판과 동일, 추가 조작 0개).
- 자동 시뮬은 **기준판 도구를 그대로** 쓴다(변형판용 도구를 따로 만들지 않았다).

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
node games\pinball-hero\qa\tools\autoplay.js 40 --src games\pinball-hero-heroes\src\index.html
node games\pinball-hero\qa\tools\heroes.js  10 --src games\pinball-hero-heroes\src\index.html
```
준비·주의사항(크롬 경로, Git Bash에서는 브라우저가 안 뜸)은 `games/pinball-hero/qa/tools/README.md`와 같다.

---

## 기준판 대비 바뀐 점

### 1. 캡슐 큐 — 종류를 "깰 때"가 아니라 "쌓일 때" 정한다
| | 기준판 | 이 변형판 |
|---|---|---|
| 종류 결정 시점 | `summon()`에서 `Math.floor(Math.random()*3)` | `bumperHit(0)`에서 `rollKind()` |
| 저장 형태 | `S.caps` (숫자) | `S.capQ` (0·1·2 배열) |
| 꺼내는 순서 | — | `S.capQ.shift()` — 가장 먼저 쌓인 것(레일 오른쪽 끝)부터 |
| 같은 종류 연속 | 제한 없음 | `rollKind()`가 **3연속을 구조적으로 금지**(마지막 둘이 같으면 그 종류를 후보에서 뺀다) |
| `BANK_MAX` / `SUMMON_MAX` / `BUMP_NEED` | 5 / 2 / 20 | **전부 무변경** |

**`S.caps`는 지웠지만 이름은 살아 있다.** `reset()`에서 접근자로 다시 단다.

```js
Object.defineProperty(S, 'caps', { get: () => S.capQ.length, set: v => { … } });
```
- getter는 큐 길이다. 기존 `S.caps` 사용처 7곳(게이지 멈춤, 유물 줄 폭 `ownX`, `summon` 가드, 죽은 crack 경로, 레일 렌더, 소환 버튼 2곳)과 **기준판 `autoplay.js`·`heroes.js`가 한 줄도 안 고치고 그대로 동작한다.**
- setter는 줄일 때 설계대로 `length` 절단이다(죽은 코드 `S.caps = 0` → 큐 비움, 구멍 없음). **늘릴 때만** 설계와 다르게 `undefined` 구멍 대신 `rollKind()` 결과를 채운다 — 렌더가 `S.capQ[h]`를 바로 읽기 때문이고, 기존 사용처는 전부 `0`으로만 쓰므로 동작 차이는 없다.

### 2. 영웅 셋 — 똑같은 딜러 셋 → 수호 / 섬멸 / 제압
| 상수 | 기준판 | 변형판 | 비고 |
|---|---|---|---|
| `SW_HP` | (없음, `mk`의 `hp: big?1500:60`) | **3200** | 상수 블록으로 끌어올렸다 (D-5) |
| `SW_ATK` | 48 | **36** | |
| `SW_TAUNT` / `SW_TAUNT_R` | — | **18명 / 110** | 신설 |
| `MG_ATK` / `MG_R` / `MG_MAX` | 70 / 46 / 12 | **62 / 56 / 20** | |
| `MG_MIN` / `MG_WAIT` | — | **6명 / 2.0초** | 신설 |
| `LC_ATK` / `LC_HITS` / `LC_STUN` | 50 / 24 / 1.3 | **30 / 30 / 1.8** | |
| `LC_BACK_MIN` | — | **4명** | 신설 |
| `MG_HP` 800 · `LC_HP` 2000 · `SW_CD` 2.8 · `SW_R` 96 · `SW_MAX` 15 | | **무변경** | |

신설 상수는 전부 기존 상수 블록(파일 앞쪽)에 모았다.

- **검사(수호) 도발** — 새 타이머를 만들지 않았다. 기존 타깃 재지정 루프(`u.re`, 0.25~0.45초 주기) 안에 분기 하나를 넣었다. 적이고(`side === 1`) **근접(`!u.foe`)** 일 때만, `SW_TAUNT_R` 안의 여유 있는(`tcount < SW_TAUNT`) 가장 가까운 검사를 타깃으로 잡는다. 적 원거리·폭탄병·기병은 도발되지 않는다. 검사는 자기 step에서 0.2초마다 `tcount`를 다시 센다.
- **마법사(섬멸) 대기** — `meteorTarget()`이 이미 계산하고 버리던 밀집 수 `n`을 반환값에 실었다(`{x, y, n}`). 새 계산은 없다. `mageStep()`은 `n < MG_MIN`이면 쿨타임을 유지한 채 최대 `MG_WAIT`초 기다린다. 성벽·깃발 대체 목표에는 `n`이 없어 대기가 걸리지 않는다.
- **마창사(제압) 후열 돌진** — 적 후열(`foe === 'r' || 'b'`, `cavTarget`의 `want` 판정을 `isBackline()`으로 빼내 재사용)이 `LC_BACK_MIN` 이상이면 밀집 계산 대상을 후열로 좁힌다. 미만이면 기존 로직 그대로.

### 3. 화면 — 색 3종 + 문양 3종, 글씨 0
- `drawCapsule(x, y, s, open, alpha, kind)` 에 **여섯 번째 인자 `kind`** 가 생겼다. 안 주면(또는 큐가 비면) 기준판 그대로 분홍 캡슐 + `?` 다 — 왼쪽 범퍼 위 캡슐 아이콘은 종류가 아직 안 정해졌으므로 기준판 모습을 그대로 쓴다.
- `kind`를 주면 몸통 윗반구를 `CAP_KIND[k].col`(검사 `#ffd23f` / 마법사 `#d08cff` / 마창사 `#ff9a3c`)로 칠하고 `?` 대신 문양 하나를 그린다. **새 색을 만들지 않았다**(윗반구 음영은 흰/검 반투명 오버레이뿐).
- 문양(`CAP_MARK`, 지름의 45% 안, 테두리 `#1b1028`): 검사=세로 마름모 칼날, 마법사=4각 별, 마창사=위를 향한 삼각 창촉. **회색조로도 모양만으로 갈린다.**
- 레일의 `S.capQ[0]`(오른쪽 끝 = 다음에 깨질 것)에만 1.5px 흰 고리를 두르고 `ctx.filter = brightness(1 ± 0.2)`로 0.9초 주기 맥동을 준다. **좌표 변화 0px** — `drawCapsule` 호출 좌표는 다른 칸과 똑같은 `capPos(h)`다.
- 하단 소환 버튼 안 캡슐 아이콘도 `S.capQ[0]` 색이 된다(보조 표시). `×N`과 남은 소환 점 2개는 기준판 그대로.
- 마법사가 뭉치기를 기다리는 동안 지팡이 끝 불빛 알파만 `.9 → .54`(60%)로 낮춘다. 위치·크기 변화 없음.
- **캡슐 크기 `.55`는 그대로다.** `ownX`가 `S.caps`로 유물 줄 폭을 계산하므로 건드리면 안 된다.

### 4. 손대지 않은 것
직업칸 1·3·5·3·1, 한 웨이브 30발, 범퍼·홀 역할, 병종 변경 화면, 유물, 10웨이브·5·10 공성전, 360×780, 입력 핸들러(`pointerdown`/`pointerup`/`contextmenu` 3개 — 추가 0개), 죽은 캡슐 일괄 개봉 경로(`if (false)` + `CRACK_T`/`CRACK_HIT`/`S.capRes`/`S.heroes`·`mages`·`lancers`), `<script id="gm-meta">`.

---

## 테스트 훅
기준판 훅은 전부 유지한다. `window.__pause` / `window.__mute`, `window.__game`의 `S`·`update`·`draw`·`reset`·`step`·`startBattle`, 전역 `spawnHero` `summon` `applyPick` `spinRelic` `takeRelic` `giveRelic` `startWave` `startBattle` `jumpTo` `offerJobs`, 상태 이름 `S.phase`.

추가된 것 (전역 + `window.__game` 양쪽에 있다):

| 훅 | 하는 일 |
|---|---|
| `__game.spawnHero(k, x, y)` | 기존 전역과 같은 함수. 전역 의존을 줄이려 노출만 더했다. |
| `__game.summon()` | 위와 같다. |
| `setFoeMix(wave, mix)` | `mix`의 `{ enemy, ehp, eatk, erange, ebomb, ecav }` 중 준 키만 해당 웨이브(`wave-1`) 배열 원소에 써넣는다. 적용 후 값을 돌려준다. **공성 웨이브(5·10)에서는 적 생성에 쓰이지 않는다** — `startBattle`이 `put(1, …)`을 건너뛰고 `startSiege()`가 성벽·방진을 따로 만든다. |
| `heroPlan()` | 읽기 전용 상황 요약. `{ next, queue, allyRatio, clump, backline, melee, timeLeft, summonsLeft }`. `next`는 다음에 깨질 영웅(0 검사 / 1 마법사 / 2 마창사), 큐가 비면 `null`. `clump`는 반경 `MG_R` 안 적이 가장 많은 지점의 적 수. |
| `S.armyAtStart` | `startBattle`에서 `S.army`를 기록한다. `heroPlan().allyRatio`의 분모다. |
