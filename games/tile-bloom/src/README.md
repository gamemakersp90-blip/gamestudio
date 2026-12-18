# tile-bloom — 실행과 검사

## 파일

| 파일 | 내용 |
|---|---|
| `engine.js` | 순수 로직. DOM·canvas를 건드리지 않는다. 브라우저는 `window.TileBloom`, Node는 `module.exports` (D-3) |
| `index.html` | 렌더링과 입력만. 로직은 `engine.js`만 호출한다 |
| `test/bots.js` | 봇 정책 (`greedy` / `random` / `spread` / `stacker`). 난수는 시드를 받는다 (D-4) |
| `test/sim.js` | 봇으로 판을 끝까지 두는 러너 (`playOne` / `playMany`) |
| `test/render-smoke.js` | 브라우저 없이 `index.html`의 스크립트를 vm + canvas 스텁으로 실행한다 |
| `test/input.js` | 입력 계약 검사 (누름→예고, 뗌→투하, 판 밖 무시, DPR) |

외부 CDN·의존성 없음 (D-2). 설치할 것이 없다.

## 플레이

```sh
# 저장소 루트에서
python -m http.server 8000      # 또는 아무 정적 서버
# → http://localhost:8000/games/tile-bloom/src/index.html
```

`file://`로 직접 열어도 동작한다 (`engine.js`를 같은 폴더에서 `<script src>`로 읽는다).

## 조작

- **터치/마우스**: 열을 **누르면** 착지 칸과 "합쳐짐/N연쇄"가 예고된다. **손을 떼는 순간** 떨어진다.
  누른 채로 끌면 다른 열의 예고를 볼 수 있고, 격자 밖에서 떼면 취소다. 한 손가락 제스처 하나로 끝난다.
- 격자 사각형(x 30..360, y 262..790) **밖의 좌표는 입력으로 받지 않는다.** 예고도 뜨지 않고 씨앗도 줄지 않는다.
  단 타이틀의 "아무 곳이나 탭"과 종료 화면의 "탭해서 다시"는 화면 아무 곳이나 받는다.
- **키보드**: ←/→ 로 열 선택, 스페이스/엔터/↓ 로 투하, 숫자키 1~5 로 해당 열에 바로 투하.

## 검사 (node v24에서 확인)

```sh
node games/tile-bloom/src/test/render-smoke.js   # 렌더 루프·입력 경로에 예외가 없는지
node games/tile-bloom/src/test/input.js          # 입력 계약 (전부 통과해야 한다)
```

봇 측정은 `test/sim.js`를 불러서 쓴다.

```sh
node -e "var s=require('./games/tile-bloom/src/test/sim.js');
var seeds=[];for(var i=1;i<=20;i++)seeds.push(i);
['greedy','random'].forEach(function(b){var r=s.playMany({seeds:seeds,bot:b});
console.log(b,'median',r.scoreMedian,'flower6+',r.runs.filter(function(x){return x.maxStage>=6;}).length+'/20');});"
```

시드 1~20 기준값 (engine.js가 바뀌지 않았다면 항상 같다):

| 봇 | 점수 중앙값 | 꽃(6단계) 이상 |
|---|---|---|
| `greedy` | 2232 | 9/20 |
| `random` | 1288.5 | 1/20 |

## 좌표 약속

로직 좌표계는 **390x844 고정**이다. `devicePixelRatio`(상한 3)는 백버퍼 크기와 컨텍스트 스케일에만 반영하므로
테스트의 좌표 하드코딩은 DPR과 무관하게 그대로 쓴다.
