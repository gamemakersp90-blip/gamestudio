# 핀볼히어로 (pinball-hero) — 실행·테스트

## 파일
- `index.html` — 게임 전체(HTML 한 장, 외부 요청 없음). 휴대폰 브라우저나 Claude 아티팩트로 그대로 열린다.
  - `<script id="gm-meta">`: 공통 메타 모듈 GameMeta. 블록 자체가 자체 완결형이라 외부 파일을 참조하지 않는다. 기준판은 아직 GameMeta를 쓰지 않는다.
    (이 저장소에는 공통 메타 모듈 파일과 파일 점검 스크립트가 없다. 들여오기 전 저장소에 있던 `games/_common/meta.js`·`tools/studio_check.py` 대조 조건은 적용되지 않는다. 블록은 지우지 말 것 — 변형판이 그대로 물려받는다.)
  - 그다음 `<script>`: 게임 전체. 캔버스 360×780 논리 해상도, 기기 픽셀 비율 최대 3.

## 수치 위치
- 대부분의 수치는 파일 앞쪽 상수 블록에 있다: 물리(`K, R, G, SUB`), 핀볼(`VOLLEY, PER, BUMP_NEED, FEVER_NEED, CUP_NEED`), 영웅(`SW_*`, `MG_*`, `LC_*`), 적(`ENEMY, EHP, EATK, ERANGE, EBOMB, ECAV, FOE`), 공성(`CASTLE`), 병종(`JOB`, `HEAL`, `MED_*`, `CAV_*`, `STAR_MUL`, `SUPER_MUL`), 유물(`RELICS`, `TIER_ODDS`), 제한 시간(`TIME_LIMIT`).
- 변형판을 만들 때는 수치를 여기서만 바꾼다.

## 테스트 훅 (QA 도구가 쓴다, 지우지 말 것)
- `window.__pause = true`: 자동 루프 멈춤(테스트가 직접 시간을 넘김). `window.__mute = true`: 소리 끔.
- `window.__game = { S, update(dt), draw(), reset(), ... }`: 상태와 한 프레임 진행.
- 전역 함수: `startWave()`, `startBattle()`, `applyPick()`, `spinRelic()`, `takeRelic()`, `giveRelic(r)`, `summon()`, `jumpTo(J)`, `offerJobs()`.
- 상태 이름 `S.phase`: `aim` → `roll` → (`relic`) → `ready` → `battle` → `clear` → `pick` → … / `win` / `lose`.

## 실행
- 그냥 `index.html`을 브라우저로 연다.
- 자동 시뮬: `games/pinball-hero/qa/tools/README.md`.
