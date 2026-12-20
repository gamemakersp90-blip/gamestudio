# pinball-hero 코드 지도

`index.html`은 12만 자가 넘는다. **통째로 읽지 말고 이 표에서 이름을 찾아 그 이름만 검색해 읽는다.**

줄 번호는 적지 않는다 — 변형판마다 달라지고 금방 썩는다. **아래는 전부 `grep`으로 찾을 수 있는 실제 이름이다** (2026-12-20 기준판 `6b8f99e`에서 확인).

읽는 법 예시:
```
grep -n "function stepBall" games/pinball-hero/src/index.html
grep -n "BUMP_NEED" games/pinball-hero/src/index.html
```

---

## 1. 핀볼판 (공·못·범퍼·칸)

| 무엇 | 이름 |
|---|---|
| 공 물리 한 스텝 | `function stepBall` |
| 충돌 판정 | `function collideCircle` · `function collideSeg` |
| 물리 상수 | `K` `R_` `G` `SUB` (반발·반지름·중력·세분) |
| 발사 수·간격 | `VOLLEY` `FIRE_GAP` |
| 칸당 병사 수 | `PER` (= `[1,3,5,3,1]`, **CORE 고정**) |
| 칸에 들어감 | `function land` · `function cupIn` — **전역 `function` 선언. 화살표 함수로 바꾸지 말 것** (QA가 래핑해 칸별 입수 분포를 잰다) |
| 칸·홀 좌표 | `CUP` `CUP_W` `CUP_NEED` `SLOT_TOP` |
| 못 | `PEGS` `PEG_W` |
| 범퍼 | `BUMPS` `BUMP_W` · `function bumperHit` |
| 판 그리기 | `function drawBoard` |
| 판 중심 / 아치 | `MID` · `ARCH` — **둘이 다르다** (`MID` 165.5 vs `ARCH.x` 180). 기물·장치는 `MID` 기준 |
| 레일 확장점 | `let RAILW` · `function setRails` — **정의와 충돌 처리(`stepBall` 안)만 있고 한 번도 호출되지 않는 죽은 확장점.** 판에 구조물을 더할 때 여기에 얹으면 새 물리 코드가 필요 없다 |
| 공 끼임 | `stepBall` 안에서 공이 25초를 넘기면 `S.timeout`을 올린다 — **전투 종료가 `S.timeout`을 불리언으로 덮어써서 끼임이 수치로 안 드러난다.** 끼임을 재려면 별도 카운터를 더해야 한다 |

## 2. 캡슐 · 피버 · 유물

| 무엇 | 이름 |
|---|---|
| 캡슐 적립 기준 | `BUMP_NEED` (왼쪽 범퍼 N회 = 캡슐 1개) |
| 캡슐 저축 한도 | `BANK_MAX` — **CORE 고정** |
| 전투당 소환 한도 | `SUMMON_MAX` — **CORE 고정** |
| 캡슐 종류·그리기 | `CAP_KIND` · `function drawCapsule` |
| 캡슐 레일 폭 ↔ 병사 자리 | `function ownX` — `S.caps`로 병사 더미 폭을 계산한다. **캡슐 크기를 키우면 병사 배치가 밀린다** |
| 피버 | `FEVER_NEED` `FEVER_BURST` · `function startFever` · `SUPER_MUL` |
| 피버 미사용 값 | `FEVER_BALLS` — 주석은 "공 15개 추가"지만 `startFever`가 쓰지 않는 것으로 보인다 (미확정) |
| 유물 룰렛 | `function spinRelic` `function takeRelic` `function giveRelic` `function stepReel` · `REEL` `RELICS` `TIER` `TIER_ODDS` · `function drawRelic` `function relicFace` |
| 죽은 경로 | `CRACK_T` `CRACK_HIT` — `if (false)`로 막힌 캡슐 일괄 개봉(`crack`) 전용. 관련 집계(`S.capRes`, `S.heroes/mages/lancers`)는 항상 0 |

## 3. 영웅 (소환)

| 무엇 | 이름 |
|---|---|
| 소환 | `function summon` · `function spawnHero` |
| 검사 | `SW_ATK` `SW_CD` `SW_R` `SW_MAX` `SW_UP` · `function slash` `function swordAngle` `function drawSword` |
| 마법사 | `MG_ATK` `MG_R` `MG_MAX` `MG_CD` `MG_HP` · `function mageStep` `function meteorTarget` `function stepMeteors` `function drawMage` `function drawMeteors` |
| 마창사 | `LC_ATK` `LC_HITS` `LC_STUN` `LC_AIR` `LC_KNOCK` `LC_HP` · `function lancerStep` `function lanceSweep` `function cavKnock` `function drawLancer` `function drawLance` |
| **검사 HP만 위치가 다르다** | `function mk`의 `hp: big?1500:60` — 상수 블록 밖이다. 마법사·마창사는 `MG_HP`/`LC_HP` 상수를 쓴다 |
| 마창사 위력의 핵심 | `LC_ATK`가 아니라 **`LC_HITS`** (`cavKnock`의 기절·튕김 대상 수) |
| 공성전 영웅 | `HERO_SIEGE` |
| 영웅 그리기 공통 | `function drawHero` |

## 4. 병종

| 무엇 | 이름 |
|---|---|
| 병종 표 | `JOB` (hp/atk/사거리 등) |
| 2성 배수 | `STAR_MUL` |
| 의무병 | `HEAL` `HEAL_R` `MED_REST` `REV_R` `REV_MAX` `REV_CHANCE` · `function medic` `function reviveNear` |
| 2성 부활 주기 | `1/REV_CHANCE + MED_REST` — **확률만으로 계산하면 틀린다** (부활 성공 시 `MED_REST`초 정지) |
| 기병 | `CAV_CD` `CAV_RUSH` · `function cavTarget` |
| 공병 폭탄 | `function shoot` · `SPLASH` — **성벽 5배는 상수가 아니라 `hurtWall` 호출부 인라인 숫자**(`q.atk*5`) |
| 폭탄 범위 상한 | `shoot` 안의 `cap` — **적만 3 고정. 아군은 유물로 3을 넘는다** |
| 병종 변경 화면 | `function openPick` `function applyPick` `function finishPick` `function tapOwned` `function drawPick` `function drawOwned` · `PICK` `CHANGE` `OWN` `function ownedList` |
| 병종 아이콘 | `ART` (키는 `n`/`h`/`l`/`f` 넷뿐) — 마법사·마창사 도트는 `ART` 밖의 별도 블록에 있다 |

## 5. 전투

| 무엇 | 이름 |
|---|---|
| 전투 시작 | `function startBattle` — **아군 배치 수치 `14 / 23 / 13`이 이 함수 안에 하드코딩**돼 있다 (상수 블록 밖, D-5 예외) |
| 전투 한 스텝 | `function step` · `function spawn` |
| 제한 시간 | `TIME_LIMIT` (게임 속 초) · `function drawTimer` |
| 적 생성 | `function makeFoe` |
| 적 웨이브 표 | `ENEMY` `EHP` `EATK` `ERANGE` `EBOMB` `ECAV` `FOE` — **웨이브별로 완전히 결정적이다** |
| 피격 | `function hitShot` `function hurtWall` `function hurtFlag` |
| 병력 그리기 | `function drawForces` `function drawField` |

## 6. 웨이브 · 공성전

| 무엇 | 이름 |
|---|---|
| 웨이브 수 | `WAVES` · `SIEGE_WAVE` |
| 웨이브 시작 | `function startWave` · `function afterRoll` |
| 공성전 | `function startSiege` `function siegeGoal` `function blockWall` · `CASTLE` `WALL_COVER` `FLAG` `ARROW_GAP` `function stepArrows` `function drawSiege` `function drawSiegeTop` `function drawWall` `function drawTower` `function drawFlag` |
| **공성전의 함정** | 5·10웨이브에서는 `ENEMY`/`EHP`/`EATK`가 **적 생성에 쓰이지 않는다.** `startBattle`이 `if (!siege)`로 감싸고 `startSiege`가 hp/atk를 `CASTLE.php`/`CASTLE.patk`로 덮어쓴다. `EHP[4]`·`EHP[9]`는 죽은 값이다. 공성 난이도는 `CASTLE`로만 바꾼다 |
| 성벽 위 궁수 | `startSiege` 안에서 **5·10웨이브 모두 45명 하드코딩** (3x3x5벽, `CASTLE.rows`와 무관) |
| 마일스톤 | `MILES` `function mileHit` `function stepMile` |

## 7. UI · 입력 · 연출

| 무엇 | 이름 |
|---|---|
| 메인 루프 | `function loop` `function update` `function draw` `function reset` |
| 상태 | `let S` — `S.phase`가 `aim → roll → (relic) → ready → battle → clear → pick → …` / `win` / `lose` |
| 입력 | `PUSH` (버튼 영역) |
| 7세그 숫자 | `function seg7` `function drawLed` · `SEG` `SEGS` |
| 글자 | `function text` · `FONT` — **판 위에 설명 글씨 금지가 CORE 고정 항목이다.** `drawPick`에는 기존 글씨가 있다(기존 화면이라 예외) |
| 연출 | `function burst` `function glow` `function stepFx` `function drawFx` `function morphBoom` `MORPH_T` — **화면 흔들림 금지(CORE 고정)** |
| 해상도 | `DPR` `BOARD_DY` — 논리 해상도 **360x780** |
| 점프(개발용) | `function jumpTo` · `JUMP` `JUMPS` `JUMP_LEFT` |

## 8. 테스트 훅 (QA 도구가 쓴다 — 지우지 말 것)

- `window.__pause` / `window.__mute`
- `window.__game = { S, update(dt), draw(), reset(), ... }`
- 전역 함수: `startWave()` `startBattle()` `applyPick()` `spinRelic()` `takeRelic()` `giveRelic(r)` `summon()` `jumpTo(J)` `offerJobs()`
- `<script id="gm-meta">` 블록 — 자체 완결형. 외부 파일을 참조하지 않는다. 지우지 말 것

## 9. 알아 둘 함정 모음

1. **게임플레이 난수에 시드가 없다.** `Math.random()`을 쓴다(`seed`/`rnd`는 배경 그리기 전용). 같은 명령도 돌릴 때마다 결과가 다르다 — D-4 위반이지만 오너 제작 게임이라 고치지 않는다.
2. **`S.timeout`이 두 용도로 겹친다** (위 1번 표 참조).
3. **`MID` ≠ `ARCH.x`** (14.5px 차이).
4. **칸 입수 `+N` 팝업이 슬롯 띠 위에 뜬다** — 그 자리에 뭘 그리면 가려진다.
5. **`setRails`/`RAILW`는 쓰이지 않는 확장점** — 판에 구조물을 더할 때 공짜로 쓸 수 있다.
6. **`if (false)`로 막힌 `crack` 경로**가 남아 있다.
