# 핀볼히어로 — 오너 아이디어 대기열

오너가 여기에 아이디어를 **한 줄씩** 적어 두면 `/variant`가 **위에서부터 하나씩** 가져간다.
가져간 줄은 디렉터가 지운다. 비어 있으면 디렉터가 `CORE.md`의 열린 축에서 고른다 (AGREEMENTS H).

규칙: 가져온 아이디어도 **후보 3개 중 하나로 넣어** `CLAUDE.md` 작업 사이클 2단계를 지킨다.

---

- **content — 웨이브마다 바뀌는 핀볼판 기물.** 설계와 구현이 이미 있다(`games/pinball-hero-content/`). **확인만 남았다** — autoplay 20판, 공 끼임 여부, 카드 등록.
- **heroes — 영웅 셋을 수호/섬멸/제압으로 역할 분화.** 설계와 구현이 이미 있다(`games/pinball-hero-heroes/`). **확인만 남았다** — `S.caps` 접근자가 기준판 `heroes.js`와 호환되는지가 관문.
- **strategy — 웨이브 사이 진형 선택 + 다음 적 미리보기.** 설계는 있고(`games/pinball-hero-strategy/design.md`) **구현이 필요하다.** `src/index.html`이 중도 작성분이라 믿지 말고 기준판에서 다시 복사해 시작한다.

---

## 참고
- `games/pinball-hero-units/design.md`는 **버린 초안이다.** 무시한다.
- 위 세 줄은 2026-12-20 밤 중도 종료된 작업분이다. 설계서는 완성돼 있으니 기획 단계를 건너뛰어도 된다.
