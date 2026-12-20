# 핀볼히어로 QA 도구

게임 html을 헤드리스 브라우저로 열고 테스트 훅(`window.__game` 등)으로 빠르게 자동 진행한다. 게임 파일은 바꾸지 않는다.

## 준비 (저장소 루트에서 한 번)
```
npm install --no-save playwright
```
브라우저는 **이미 설치된 크롬을 쓴다.** 환경변수 `CHROME_PATH`에 크롬 경로를 넣으면 된다.

### 윈도우에서 돌리는 법 (이 저장소 기준)
`npx playwright install chromium`으로 받은 크로미움은 **스마트 앱 컨트롤에 막혀 실행되지 않는다**
(`browserType.launch: spawn UNKNOWN`). 받지 말고 설치된 크롬을 쓴다.
Bash(Git Bash)에서도 브라우저 프로세스 생성이 막히므로 **PowerShell에서 돌린다.**

```powershell
$env:CHROME_PATH = "C:\Program Files\Google\Chrome\Application\chrome.exe"
node games\pinball-hero\qa\tools\autoplay.js 40
```

2026-12-20 이 방식으로 측정한 값은 `../baseline.md`에 있다.

## 도구
| 파일 | 재는 것 | 예 |
|---|---|---|
| `autoplay.js` | 자동 플레이 클리어율, 진 웨이브, 웨이브별 남은 병사, 한 판 시간, 전투당 소환 수 | `node autoplay.js 40` |
| `lineup.js` | 병종 배치를 고정했을 때 완주율(한 병종 쏠림 검사) | `node lineup.js nnnnn,ggggg,ccccc 30` / 강한 적: 끝에 `1.35` |
| `addon.js` | 같은 군대에 병종 X 15명을 더했을 때의 차이(병종 값어치) | `node addon.js n,s,m,g,a,c,m2 12` |
| `heroes.js` | 영웅 2명을 넣었을 때의 차이(영웅 값어치) | `node heroes.js 14` |

## 변형판과 비교
모든 도구는 `--src <html 경로>`로 다른 빌드를 연다. 변형판은 같은 도구·같은 판 수로 기준판과 나란히 돌린다.
```
node games/pinball-hero/qa/tools/autoplay.js 40
node games/pinball-hero/qa/tools/autoplay.js 40 --src games/pinball-hero-boss/src/index.html
```
자동 플레이는 사람보다 판단이 단순하다(캡슐을 아끼지 않음 등). 판 수가 적으면 결과가 ±10%p 흔들린다.

## `autoplay.js` 결과 필드
| 필드 | 뜻 |
|---|---|
| `clearRate` / `wins` | 10웨이브 완주율 |
| `lostAtWave` | 진 웨이브별 판 수 |
| `timeouts` | 제한 시간(`TIME_LIMIT`) 초과로 진 전투 수. **판 수에 따라 크게 흔들린다 — 40판과 80판의 40판당 환산값이 4배까지 벌어진 적이 있다. 비교할 때는 양쪽을 같은 판 수로 재라.** |
| `avgLeftPerWave` | 웨이브별 남은 병사 평균(이긴 전투만) |
| `clearGameSeconds` | 클리어한 판의 게임 속 시간. `pinball` + `battleAtX1` 합이 "한 판 7분 안팎"의 측정값 |
| `battles` | 치른 전투 수 (`battle` → `clear`/`lose` 전이 횟수) |
| `summonsTotal` / `summonsPerBattle` | 총 소환 수와 전투당 평균. 전투가 끝나는 순간의 `S.summoned`를 더한다(`startBattle`이 0으로 초기화하므로 전투당 값이 정확하다) |
| `zeroSummonBattles` / `zeroSummonRate` | 소환 0회로 끝난 전투 수와 비율 |
| `pageErrors` | 콘솔 오류 (앞 5건) |

### 시드에 대하여
게임의 게임플레이 난수는 `Math.random()`이고 **시드를 받지 않는다**(`seed` 변수는 배경 그리기 전용).
그래서 같은 명령도 돌릴 때마다 결과가 다르다. **경계값 판정은 판 수를 늘려 두세 번 돌리고 그 값을 전부 리포트에 적는다.**
