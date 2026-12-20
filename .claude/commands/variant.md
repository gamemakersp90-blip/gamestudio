---
description: 핀볼히어로 변형판 묶음 만들기 (AGREEMENTS H "핀볼히어로 디벨롭")
---
`CLAUDE.md`의 작업 사이클을 따르되, 대상은 핀볼히어로 변형판이다. **컨셉 선정(2단계)은 건너뛴다** (AGREEMENTS H).

**변형판은 한 번에 하나씩 만든다. 동시에 여러 개를 돌리지 않는다** (AGREEMENTS H).

## 읽는 범위 — 담당마다 이것만 읽는다
`games/pinball-hero/src/index.html`은 12만 자가 넘는다. **통째로 읽으면 비용이 폭발한다.**
`games/pinball-hero/src/MAP.md`가 핀볼·소환·전투·영웅·캡슐·피버·UI·웨이브 데이터가 각각 **어느 함수/상수 이름**에 있는지 적은 지도다.

| 담당 | 읽을 것 | 금지 |
|---|---|---|
| `planner` | `CORE.md` + `MAP.md` + 기준판 `design.md`의 **필요한 절만** | `index.html` 통째로 읽기 |
| `engineer` | `MAP.md`로 이름을 찾은 뒤 **그 이름만 `grep`으로 검색해** 해당 부분만 | **`index.html` 통째로 읽기 금지** |
| `qa` | **바뀐 부분(diff)** + 변형판 `design.md` | 기준판 `index.html` 통째로 읽기 |
| `ui-designer`/`artist` | 변형판 `design.md`의 화면 절 + `art/STYLE.md` | 〃 |

1. **읽기**: `docs/AGREEMENTS.md`(특히 H), `games/pinball-hero/CORE.md`, `games/pinball-hero/src/MAP.md`, `games/INDEX.md`.
2. **컨셉 선정** (`CLAUDE.md` 작업 사이클 2단계를 그대로 거친다): 후보를 세우고 **후보마다 "플레이어가 첫 판 30초 안에 느끼는 차이"를 한 줄로 적는다.** 그 줄이 없거나 **수치만 바뀌는 후보는 탈락**이다. 고른 이유와 버린 이유를 `docs/DECISIONS.md`에 적는다.
   **오너가 아이디어를 지정하면 그 아이디어가 후보 선정을 대신한다.** 게임 ID는 `pinball-hero-<축 ID>`.
3. **위임** (축마다, 독립이면 병렬):
   - `planner`: `games/pinball-hero-<축>/design.md` — 출발한 기준판 커밋, 기준판 대비 바뀌는 것만, 고정 항목을 건드리지 않음을 확인, 완료 조건에 기준판과 비교할 수치 포함.
   - `engineer`: 기준판 `src/index.html`을 복사한 뒤 설계대로 바꾼다. `gm-meta` 블록과 테스트 훅(`window.__game`, `__pause`, `__mute`, 전역 함수)은 유지한다. 수치는 상수 블록에서만 바꾼다 (D-5). `src/README.md`에 기준판 대비 바뀐 점을 적는다.
   - `ui-designer` / `artist`: 화면이나 그림이 바뀔 때만. `games/pinball-hero/art/STYLE.md`를 따른다. `ui/`, `art/`는 기준판 것을 복사해 바뀐 점만 고친다.
   - `qa`: **합격 판정은 C-1~C-4와 "JS 에러 없음" 둘뿐이다** (AGREEMENTS H 품질 기준). `autoplay.js`는 **20판 1회만** 돌리고 수치는 참고로 기준판과 나란히 적는다 — **15%p 이상 차이만 언급**한다. `lineup`/`addon`/`heroes`는 **오너가 시킬 때만.** 고정 항목 침범 여부와 390x844 터치 확인(D-1)은 매번 한다.
4. **검수·등록**: `CLAUDE.md` 8단계 그대로. `games/INDEX.md` 비고 첫머리에 "기준판 대비: …" 한 줄과 클리어율(기준판 → 변형판)을 적는다.

   루트 `index.html`에 **카드를 반드시 추가한다** — 게임 페이지 https://gamemakersp90-blip.github.io/gamestudio/ 에서 바로 플레이되어야 한다 (AGREEMENTS H "변형판 등록").
   - 위치: **핀볼히어로 카드 바로 아래.** 변형판이 여럿이면 최신이 위로 오되 전부 기준판 카드 아래에 모인다.
   - 이름: **`핀볼히어로 · <바꾼 방향 한국어로>`** (예: `핀볼히어로 · 웨이브 사이 판단`).
   - 태그: **`변형판`** + 기준판 대비 핵심 변화 한 줄 + 한 판 길이.
   - **카드 문구와 태그는 플레이어 말로 쓴다.** 상수 이름·측정 수치가 아니라 플레이어가 겪는 차이로. 예: "뒤쪽 웨이브에서 병사가 훨씬 빨리 녹는다"(O) / "EHP 6~9웨이브 +20%"(X).
   - 썸네일: 기준판 `thumbs/pinball-hero.jpg`를 그대로 써도 된다. 변형판 화면으로 새로 만들면 `thumbs/pinball-hero-<축>.jpg`에 같은 240x520으로 둔다.
   - 폐기된 변형판은 `class="card retired"` + 제목 뒤 `· 폐기`로 표시한다. 카드와 코드는 지우지 않는다 (A-5).

5. **보고**: `/report`. 축마다 한 줄 요약, 좋아진 점, **나빠진 점**, 플레이 링크.
6. **커밋·푸시**: 작업이 끝나면 `main`에 커밋하고 **푸시까지 한다.** 오너 확인을 기다리지 않는다 (AGREEMENTS H).

주의: 변형판은 기준판 QA를 대체하지 않는다. 기준판 코드가 바뀌면 기준판 QA를 처음부터 다시 돌린다 (B-2).

추가 지시: $ARGUMENTS
