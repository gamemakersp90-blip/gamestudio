---
description: 한 사이클을 끝까지 진행한다 (컨셉 → 기획 → 구현 → 아트/UI → QA → 배포)
---
`CLAUDE.md`의 "작업 사이클"을 그대로 따른다. 시작 전에 `docs/AGREEMENTS.md`를 먼저 읽는다 — 정본이며 충돌하면 그쪽을 따른다.

A-2에 따라 **중간에 오너에게 묻지 않고 끝까지 간다.** 멈추는 경우는 A-3의 넷뿐이다.

1. **읽기**: `docs/AGREEMENTS.md`, `docs/DECISIONS.md`, `games/INDEX.md`
2. **컨셉 선정** (디렉터): 후보 3개 이상 → 하나 선택. 고른 이유와 버린 이유를 `docs/DECISIONS.md`에 적는다.
   - A-7을 만족하는 후보만 세운다 (반사신경·정밀 타이밍이 실력의 척도가 아닐 것, 눈에 보이는 성취가 남을 것).
3. **기획** (`planner`): `games/<id>/design.md`에 핵심 루프, 수치, QA가 확인 가능한 완료 조건.
4. **구현** (`engineer`): 로직(`engine.js`)과 렌더링(`index.html`)을 분리한다 (D-3). 직접 실행해 확인한다.
5. **아트/UI** (`artist`, `ui-designer`): 단순 도형보다 확실히 나은 수준까지.
6. **QA** (`qa`): 독립 검증. 판정은 통과/실패 둘 중 하나. C-1~C-4를 매번 판정한다. 구현이 쓴 테스트를 판정 근거로 쓰지 않는다 (B-1).
7. **수정 → 재QA**: 코드가 바뀌면 QA를 처음부터 다시 (B-2). 3-스트라이크를 센다 (B-3, 문제 단위로 — D-006).
8. **배포** (디렉터): `main`에 푸시. 루트 `index.html`·`games/INDEX.md`·`reports/LATEST.md` 갱신.
9. **보고**: `/report`.

핀볼히어로 변형판은 이 명령이 아니라 `/variant`를 쓴다 (AGREEMENTS H).

추가 지시: $ARGUMENTS
