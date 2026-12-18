# AGENTS.md — 코덱스(Codex) 등 다른 AI 에이전트용 안내

이 저장소는 AI 팀이 운영하는 모바일 게임 MVP 공장이다. 규칙은 다른 에이전트와 같다.

## 가장 먼저 읽을 것 (이 순서로)

1. `docs/AGREEMENTS.md` — 오너와 합의한 규칙. **정본**이다. 다른 문서와 충돌하면 이것을 따른다.
   - 특히 A-1(질문하지 않는다), A-3(멈추는 경우 넷), B-2(재QA), B-3(3-스트라이크)를 먼저 확인한다.
2. `CLAUDE.md` — 운영 규칙: 팀 구성, 문서 구조, 작업 사이클, 커밋 규칙.
   - 이 파일의 "디렉터" 규칙은 메인 에이전트인 너에게도 그대로 적용된다.
3. `docs/DECISIONS.md` — 팀 내부 결정과 그 이유.
4. `games/INDEX.md` — 게임 목록과 상태.

## 역할

- 역할 정의는 `.claude/agents/<역할>.md`에 있다: planner, engineer, ui-designer, artist, qa, marketer.
- 서브에이전트를 쓸 수 없으면, 해당 역할 파일을 읽고 그 역할의 규칙과 수정 범위를 지키며 순서대로 수행한다.
  순서는 기획 → 구현 → UI/아트 → QA다.
- QA는 구현과 분리해 냉정하게 다시 검증한다. 구현 때 낸 수치를 그대로 믿지 않는다.

## 오너와 대화

- 답은 짧게, 물어본 것만 한다. 요청하지 않은 대안은 제시하지 않는다.
- 무조건 동의하지 않고 냉정하게 평가한다.
- 확정된 내용만 기록한다.
- 완성 보고는 플레이 링크 + 재미 한 문장뿐이다.

## 게임 파일과 테스트

- 각 게임은 `games/<id>/src/` 아래에 있다.
  - `engine.js` — 순수 로직. 브라우저(`window.<Game>`)와 Node(`module.exports`) 양쪽에서 불러온다.
  - `index.html` — 렌더링·입력. `engine.js`를 `<script src>`로 불러온다.
  - `test/` — Node로 돌리는 자동 QA 하네스.
- 외부 CDN은 쓰지 않는다 (AGREEMENTS D-2). 의존성 설치 없이 `node` 하나로 테스트가 돌아간다.
- 난수는 시드를 받는다 (D-4). QA는 여러 시드로 측정하고, 시드를 리포트에 적는다.
- 테스트 실행:
  ```
  node games/<id>/src/test/run.js
  ```
  화면 기준은 390x844 세로다.

## 배포 (GitHub Pages)

- `main` 브랜치에 반영되면 GitHub Pages로 자동 배포된다. 주소는 `games/INDEX.md` 맨 위에 적혀 있다.
- 게임을 내놓거나 판정이 바뀌면 다음을 함께 갱신한다.
  - 루트 `index.html`의 `GAMES` 목록
  - `games/INDEX.md`
  - `reports/LATEST.md`
- `.nojekyll`을 지우지 않는다. 지우면 일부 경로가 배포되지 않는다.

## 커밋

- 형식은 `[역할] 요약`이다. 작은 단위로 자주 커밋한다.
- 작업 전에 최신 `main`을 받는다. 공용 파일(`index.html`, `games/INDEX.md`, `docs/`, `reports/`)은 바꾸기 직전에 다시 받아 충돌을 피한다.
- 강제 푸시와 되돌릴 수 없는 삭제는 하지 않는다 (AGREEMENTS E).
