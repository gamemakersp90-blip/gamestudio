# pinball-hero-balance — 실행 방법과 기준판 대비 변경점

## 이 변형판이 무엇인가
`games/pinball-hero/src/index.html`을 커밋 **`6b8f99e`** 상태 그대로 복사한 뒤,
`design.md` §2 표의 **상수 값 12줄만** 바꾼 것이다.
규칙·화면·조작·병종 구성·웨이브 구조·물리·에셋은 한 줄도 바뀌지 않았다.

## 실행 방법

### 사람이 플레이
`src/index.html`을 브라우저로 그냥 연다 (외부 의존성 없음, 단일 HTML 한 장).
논리 해상도 360x780. 조작은 PUSH 하나.

### 자동 QA (기준판 도구를 그대로 쓴다)
도구는 `games/pinball-hero/qa/tools/`에 있고, `--src`로 이 변형판을 연다.
**Git Bash에서는 브라우저 프로세스 생성이 막히므로 PowerShell에서 돌린다.**

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
node games\pinball-hero\qa\tools\autoplay.js 40 --src games\pinball-hero-balance\src\index.html
node games\pinball-hero\qa\tools\lineup.js  nnnnn,sssss,mmmmm,ggggg,aaaaa,ccccc 20 --src games\pinball-hero-balance\src\index.html
node games\pinball-hero\qa\tools\addon.js   n,s,m,g,a,c,m2 12 --src games\pinball-hero-balance\src\index.html
node games\pinball-hero\qa\tools\heroes.js  10 --src games\pinball-hero-balance\src\index.html
```
준비가 안 돼 있으면 저장소 루트에서 `npm install --no-save playwright` 한 번.
`npx playwright install chromium`으로 받은 크로미움은 스마트 앱 컨트롤에 막히니 설치된 크롬을 쓴다.

비교는 **같은 도구·같은 판 수**로 기준판도 함께 돌려 나란히 적는다 (AGREEMENTS H).

## 테스트 훅 (기준판과 동일, 전부 유지)
`window.__game`(`.S` / `update` / `draw` / `reset` / `step` / `startBattle`), `window.__pause`, `window.__mute`,
전역 함수 `startWave() startBattle() applyPick() spinRelic() takeRelic() giveRelic(r) summon() jumpTo(J) offerJobs()`.
`<script id="gm-meta">` 블록도 그대로다.

## 기준판 대비 바뀐 상수 (전부 12줄)

### 난이도 — 적 쪽 수치만 (design.md §2-1)
| 상수 | 줄 | 기준판 | 이 변형판 |
|---|---|---|---|
| `EHP` | 261 | `[54,54,54,50,54,60,67,75,85,54]` | `[54,54,54,50,54,72,80,90,102,54]` (6~9웨이브 +20%) |
| `EATK` | 262 | `[12,12,12,11,12,12,13,13,15,15]` | `[12,12,12,11,12,14,16,16,18,18]` (6~10웨이브 +20%) |
| `CASTLE[5].php` / `.patk` / `.arrow` | 335 | `83 / 11 / 4` | `92 / 13 / 5` |
| `CASTLE[10].php` / `.patk` / `.arrow` | 336 | `243 / 18 / 7` | `268 / 21 / 8` |

### 병종 쏠림 — 우리 병종 수치만 (§2-2)
| 상수 | 줄 | 기준판 | 이 변형판 |
|---|---|---|---|
| `JOB.n.hp` / `.atk` (일반병) | 408 | `66 / 13` | `74 / 16` |
| `JOB.g.atk` (공병) | 411 | `18` | `16` |
| `JOB.a.hp` / `.atk` (궁병) | 412 | `45 / 10` | `50 / 12` |

### 2성 의무병 (§2-3)
| 상수 | 줄 | 기준판 | 이 변형판 |
|---|---|---|---|
| `REV_CHANCE` | 415 | `.3` | `.22` |
| `REV_MAX` | 415 | `2` | `1` |

(415행 줄끝 주석의 `30% … 최대 2명` 표기도 `22% … 최대 1명`으로 같이 맞췄다. 같은 줄 안이다.)

### 영웅 — 피해만, HP는 전부 그대로 (§2-4)
| 상수 | 줄 | 기준판 | 이 변형판 |
|---|---|---|---|
| `BUMP_NEED` (캡슐 1개에 필요한 왼쪽 범퍼 타격) | 250 | `20` | `14` |
| `SW_ATK` (검사 칼질) | 245 | `48` | `38` |
| `MG_ATK` (마법사 메테오) | 492 | `70` | `56` |
| `LC_ATK` (마창사 창) | 255 | `50` | `40` |
| `LC_HITS` (마창사 돌진 기절·튕김 대상 수) | 255 | `24` | `18` |

## 바꾸지 않은 것 (명시)
- **CORE.md 고정 항목**: `PER = [1,3,5,3,1]`, `VOLLEY = 30`, `FIRE_GAP = 0.14` — 손대지 않았다.
- 물리(`K, R, G, SUB`), 피버(`FEVER_*`, `SUPER_MUL`), 유물(`TIER_ODDS`, `RELICS`),
  `STAR_MUL`, `TIME_LIMIT`, `BANK_MAX`, `SUMMON_MAX`, `ENEMY`, `SPLASH`,
  `CASTLE[*].wall/gate/flag/rows`, 영웅 HP 전부(`MG_HP`, `LC_HP`, 검사 1500).
- 화면·레이아웃·문구·연출·에셋: 변경 없음 (`design.md` §6·§7 = 없음).

## 코드상 주의점 (상수 블록 밖에 있어 이 변형판이 건드리지 않은 것)
- **공성전(5·10웨이브)에는 `ENEMY`/`EHP`/`EATK`가 안 먹는다.** 746행이 `if (!siege)`로 적 생성을 감싸고,
  346행 `startSiege()`가 방진의 `hp`/`atk`를 `CASTLE.php`/`patk`로 덮어쓴다. `EHP[4]`·`EHP[9]`는 죽은 값이다.
  유일한 예외는 10웨이브 방진 앞줄 폭탄병 15명 — `makeFoe`(270행)가 `atk = 14*EATK[9]/12`를 쓴다 (17.5 → 21).
- **공병 폭탄의 성벽 5배는 441행 인라인 숫자**(`q.bomb ? q.atk*5 : q.atk`)다. 성벽 피해는 `JOB.g.atk`로만 내렸다.
- **검사 HP 1500은 721행 `mk()` 안 인라인**(`hp: big?1500:60`)이다. 그래서 영웅 하향은 피해(`atk`/`hits`)로만 했다.
- `ENEMY[4]=90`, `ENEMY[9]=105`는 1523행 상단 "적 N" **표시 전용**이다(궁수 45 + 방진 45/60과 일치).
- 2성 의무 부활 주기는 `1/REV_CHANCE + MED_REST(5초)`다. `REV_CHANCE`만 보고 계산하면 안 된다.
