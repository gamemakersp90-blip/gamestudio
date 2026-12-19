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
| `autoplay.js` | 자동 플레이 클리어율, 진 웨이브, 웨이브별 남은 병사, 한 판 시간 | `node autoplay.js 40` |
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
