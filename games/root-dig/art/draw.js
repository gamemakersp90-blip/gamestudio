/* root-dig 아트 드로잉 정본 — 전부 코드로 그린다 (D-009: 외부 이미지·폰트·CDN 없음).
 *
 * 아트 방향 문서: games/root-dig/art/direction.md
 * 브라우저는 window.RootArt, Node는 module.exports (engine.js와 같은 UMD 패턴, D-3).
 *
 * 규약
 *  - ctx 외의 전역에 의존하지 않는다. TUNING도 읽지 않는다. 필요한 수치는 전부 인자로 받는다.
 *  - Math.random()은 spawnParticles() 안에서만 쓴다 (D-004). 층 결·수관 요철은 결정적 해시다.
 *  - ctx.clip / shadowBlur / setLineDash / globalCompositeOperation 을 쓰지 않는다.
 *    (클립과 합성은 호출부의 책임이고, 그림자는 전부 명시적 도형으로 그린다)
 *  - 광원은 하나, 오른쪽 위다. 모든 하이라이트가 오른쪽 위에 온다.
 *
 * 주요 API
 *   drawTree(ctx, stage, x, y, w, h)              나무 9단계. 박스 아래 중앙이 밑동, 설계 300x216
 *   drawCellIcon(ctx, type, x, y, size, alpha)    칸 6종. x,y는 **칸 중심**, 설계 40
 *   drawLayerBg(ctx, layerIndex, x, y, w, h, key) 층 배경 한 행. key는 결 해시용 행 깊이
 *   drawSky(ctx, stage, x, y, w, h)
 *   drawGround(ctx, x, y, w, h)
 *   drawRootTrail(ctx, pts, recent)               pts=[{x,y}], 최근 recent칸(기본 5)이 밝다
 *   spawnParticles(kind, x, y, target)            kind: 'water' | 'nutrient' | 'mineral'
 *   stepParticles(parts, dt) / drawParticles(ctx, parts)
 *   PALETTE, TREE
 */
(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RootArt = api;
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var TAU = Math.PI * 2;

  // =====================================================================
  // 팔레트 (direction.md 2장 정본)
  // =====================================================================
  var PALETTE = {
    sky: {
      lo: ['#17314a', '#2d5f80', '#6f9fb0'],
      hi: ['#1e4a74', '#4d93b8', '#bfe0e2'],
      sun: '#ffe9a8',
      sunGlow: '#ffd27a',
      cloud: '#ffffff'
    },
    layers: [
      { name: '표토', top: '#8a6038', bot: '#6f4a2a', grain: '#a8794a', line: 'rgba(0,0,0,0.26)' },
      { name: '심토', top: '#7a3f28', bot: '#5e2f1e', grain: '#9b5433', line: 'rgba(0,0,0,0.30)' },
      { name: '암반', top: '#44586a', bot: '#2f3d4b', grain: '#62798c', line: 'rgba(0,0,0,0.34)' },
      { name: '심층', top: '#2f2749', bot: '#1d1830', grain: '#4a3d6e', line: 'rgba(0,0,0,0.40)' }
    ],
    cells: {
      SOIL:     { fill: null,      edge: 'rgba(0,0,0,0.28)', ink: 'rgba(255,224,186,0.30)', hi: null },
      CLAY:     { fill: '#50301e', edge: '#2c1a10', ink: 'rgba(255,214,176,0.42)', hi: 'rgba(255,214,176,0.16)' },
      ROCK:     { fill: '#737a85', edge: '#454b55', ink: '#a9b3bf', hi: '#c3ccd6' },
      WATER:    { fill: '#1b4a78', edge: '#0d2d4c', ink: '#58c8ff', hi: '#dff4ff' },
      NUTRIENT: { fill: '#2b5520', edge: '#17300f', ink: '#a8e85a', hi: '#e4ffba' },
      MINERAL:  { fill: '#4e3d12', edge: '#2a2008', ink: '#ffd24a', hi: '#fff3c0' }
    },
    root: {
      shadow: 'rgba(38,22,9,0.45)',
      old: 'rgba(150,108,62,0.62)',
      recent: '#f3d79a',
      core: 'rgba(255,248,220,0.50)',
      glow: '#ffd98a',
      tip: '#fff3d2'
    },
    tree: {
      barkDark: '#3d2714', bark: '#6b4725', barkLit: '#8c6236', barkEdge: '#5a3c1f',
      sprout: '#7fc14a', sproutDark: '#4c8a2e',
      leafLo: '#2d6b2c', leaf: '#5aa83f', leafLit: '#8ad45c',
      petal: '#ffd9e8', pollen: '#ffd24a',
      fruit: '#e0453a', fruitLit: '#ff8a72',
      seed: '#8a6534', seedDark: '#6b4b24', seedLit: '#c79a56',
      crownGlow: '#cfeea0',
      shadow: 'rgba(20,10,4,0.30)'
    },
    ground: { soil: '#3f2a18', line: '#6d4a2a' },
    particle: { water: '#8fe0ff', nutrient: '#b6f06a', mineral: '#ffd84a' },
    ui: {
      water: '#49b4f0', waterLow: '#ff5a50',
      gaugeBg: 'rgba(255,255,255,0.14)', gaugeEdge: 'rgba(255,255,255,0.35)',
      text: '#fff6e2', textDim: 'rgba(255,255,255,0.72)',
      best: '#ffd84a',
      candidate: '255,245,210',
      lockFill: 'rgba(20,20,24,0.5)', lock: '#d8d8d8',
      cost: 'rgba(255,235,190,0.95)', costLocked: 'rgba(255,140,130,0.95)',
      gainWater: '#6fd0ff', gainNutrient: '#b6f06a',
      hudBg: 'rgba(10,12,16,0.82)', overlay: 'rgba(8,10,16,0.84)'
    },
    font: "system-ui,-apple-system,'Segoe UI','Apple SD Gothic Neo','Malgun Gothic',sans-serif"
  };

  var CELL_NAMES = ['SOIL', 'CLAY', 'ROCK', 'WATER', 'NUTRIENT', 'MINERAL'];

  // =====================================================================
  // 유틸
  // =====================================================================
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }

  function hex2rgb(h) {
    h = String(h).replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  /** 두 HEX를 t(0~1)로 섞어 'rgb(r,g,b)'를 돌려준다. canvas·SVG 양쪽에서 유효하다. */
  function mix(a, b, t) {
    var A = hex2rgb(a), B = hex2rgb(b);
    t = clamp(t, 0, 1);
    return 'rgb(' + Math.round(A[0] + (B[0] - A[0]) * t) + ','
                  + Math.round(A[1] + (B[1] - A[1]) * t) + ','
                  + Math.round(A[2] + (B[2] - A[2]) * t) + ')';
  }

  /** HEX + 알파 -> 'rgba(...)' */
  function rgba(h, a) {
    var c = hex2rgb(h);
    return 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (Math.round(a * 1000) / 1000) + ')';
  }

  /** 결정적 해시 0~1. Math.random() 금지 영역에서 쓰는 난수 대용 (D-004). */
  function nz(i, j) {
    var h = (Math.imul(i | 0, 374761393) + Math.imul(j | 0, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) | 0;
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function poly(ctx, pts, close) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (var i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    if (close !== false) ctx.closePath();
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.quadraticCurveTo(x, y, x + r, y);
    ctx.closePath();
  }

  function lin(ctx, x0, y0, x1, y1, stops) {
    var g = ctx.createLinearGradient(x0, y0, x1, y1);
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }

  function rad(ctx, cx, cy, r, stops) {
    var g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(0.01, r));
    for (var i = 0; i < stops.length; i++) g.addColorStop(stops[i][0], stops[i][1]);
    return g;
  }

  /** 방사 글로우 한 장. 지하의 광원은 전부 이것으로 그린다 (direction.md 8장). */
  function glow(ctx, cx, cy, r, color, alpha) {
    ctx.fillStyle = rad(ctx, cx, cy, r, [[0, rgba(color, alpha)], [1, rgba(color, 0)]]);
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, TAU);
    ctx.fill();
  }

  function star4(ctx, cx, cy, rl, rs) {
    poly(ctx, [[cx, cy - rl], [cx + rs, cy - rs], [cx + rl, cy], [cx + rs, cy + rs],
               [cx, cy + rl], [cx - rs, cy + rs], [cx - rl, cy], [cx - rs, cy - rs]]);
  }

  // =====================================================================
  // 하늘 / 지면
  // =====================================================================
  /** 지상 배경. stage가 오를수록 미세하게 밝아진다 (lift = (stage-1)/8). */
  function drawSky(ctx, stage, x, y, w, h) {
    var lift = clamp(((stage || 1) - 1) / 8, 0, 1);
    var S = PALETTE.sky;
    ctx.save();
    ctx.fillStyle = lin(ctx, x, y, x, y + h, [
      [0, mix(S.lo[0], S.hi[0], lift)],
      [0.55, mix(S.lo[1], S.hi[1], lift)],
      [1, mix(S.lo[2], S.hi[2], lift)]
    ]);
    ctx.fillRect(x, y, w, h);

    var sx = x + w * 0.826, sy = y + h * 0.358;

    // 빛줄기 — 고단계에서만 희미하게
    if (lift >= 0.35) {
      ctx.fillStyle = rgba(S.sun, 0.05 * lift);
      for (var b = 0; b < 3; b++) {
        var a0 = 1.95 + b * 0.42;
        poly(ctx, [
          [sx, sy],
          [sx + Math.cos(a0) * h * 1.6, sy + Math.sin(a0) * h * 1.6],
          [sx + Math.cos(a0 + 0.17) * h * 1.6, sy + Math.sin(a0 + 0.17) * h * 1.6]
        ]);
        ctx.fill();
      }
    }

    // 구름 (배경이므로 그림자를 갖지 않는다)
    var clouds = [[x + w * 0.246, y + h * 0.269, 34], [x + w * 0.610, y + h * 0.194, 26]];
    ctx.fillStyle = rgba(S.cloud, 0.10 + 0.08 * lift);
    for (var c = 0; c < clouds.length; c++) {
      var cl = clouds[c];
      ctx.beginPath(); ctx.ellipse(cl[0], cl[1], cl[2], cl[2] * 0.40, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cl[0] - cl[2] * 0.52, cl[1] + cl[2] * 0.10, cl[2] * 0.52, cl[2] * 0.30, 0, 0, TAU); ctx.fill();
      ctx.beginPath(); ctx.ellipse(cl[0] + cl[2] * 0.44, cl[1] + cl[2] * 0.12, cl[2] * 0.46, cl[2] * 0.26, 0, 0, TAU); ctx.fill();
    }

    // 해 + 글로우
    glow(ctx, sx, sy, 52 + 26 * lift, S.sunGlow, 0.28);
    ctx.globalAlpha = 0.55 + 0.35 * lift;
    ctx.fillStyle = S.sun;
    ctx.beginPath(); ctx.arc(sx, sy, 20 + 6 * lift, 0, TAU); ctx.fill();
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  /** 지표선. 위쪽 2px가 밝은 흙, 아래가 어두운 흙. */
  function drawGround(ctx, x, y, w, h) {
    ctx.save();
    ctx.fillStyle = PALETTE.ground.soil;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = PALETTE.ground.line;
    ctx.fillRect(x, y, w, Math.max(1, h * 0.5));
    ctx.restore();
  }

  // =====================================================================
  // 층 배경 (한 행)
  // =====================================================================
  /**
   * 층 배경 한 행을 채운다. 행마다 위가 밝고 아래가 어두워서 40px 간격 지층 띠가 생긴다.
   * @param {number} layerIndex 0 표토 / 1 심토 / 2 암반 / 3 심층
   * @param {number} key 결 해시 키 (행 깊이를 넣는다). 같은 key는 항상 같은 결을 만든다.
   */
  function drawLayerBg(ctx, layerIndex, x, y, w, h, key) {
    var L = PALETTE.layers[clamp(layerIndex | 0, 0, PALETTE.layers.length - 1)];
    key = key === undefined ? 0 : (key | 0);
    ctx.save();

    ctx.fillStyle = lin(ctx, x, y, x, y + h, [[0, L.top], [1, L.bot]]);
    ctx.fillRect(x, y, w, h);

    // 행 사이 그림자 — 아래 28%
    ctx.fillStyle = lin(ctx, x, y + h * 0.72, x, y + h, [[0, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0.18)']]);
    ctx.fillRect(x, y + h * 0.72, w, h * 0.28);
    // 지층 단면의 반사광 — 윗변 1px
    ctx.fillStyle = 'rgba(255,255,255,0.07)';
    ctx.fillRect(x, y, w, 1);

    // 결 — 층마다 무늬 종류가 다르다
    for (var k = 0; k < 7; k++) {
      var r = nz(key, k), r2 = nz(key + 77, k), r3 = nz(key + 151, k);
      var px = x + r * w, py = y + (0.15 + 0.7 * r2) * h;
      if (layerIndex <= 0) {
        ctx.fillStyle = rgba(L.grain, 0.16 + 0.14 * r3);
        ctx.beginPath(); ctx.arc(px, py, 0.9 + 1.3 * r3, 0, TAU); ctx.fill();
        if (k % 3 === 0) {
          ctx.strokeStyle = rgba(L.grain, 0.12);
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.moveTo(px, py);
          ctx.quadraticCurveTo(px + 2, py + 3, px - 1, py + 5 + 4 * r3);
          ctx.stroke();
        }
      } else if (layerIndex === 1) {
        ctx.fillStyle = rgba(L.grain, 0.12 + 0.12 * r3);
        ctx.fillRect(px - (3 + 4.5 * r3), py, 6 + 9 * r3, 1.2);
      } else if (layerIndex === 2) {
        ctx.strokeStyle = rgba(L.grain, 0.14 + 0.12 * r3);
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px + 6 + 5 * r3, py - 3);
        ctx.lineTo(px + 13 + 7 * r3, py + 2);
        ctx.stroke();
      } else {
        var gl = 3.5 + 3 * r3;
        ctx.strokeStyle = rgba(L.grain, 0.14 + 0.18 * r3);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(px - gl, py); ctx.lineTo(px + gl, py);
        ctx.moveTo(px, py - gl); ctx.lineTo(px, py + gl);
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  // =====================================================================
  // 칸 6종 아이콘 — 색맹 상태에서도 형태로 구분된다 (direction.md 5장)
  // =====================================================================
  /**
   * @param {number|string} type 0~5 또는 'SOIL'|'CLAY'|'ROCK'|'WATER'|'NUTRIENT'|'MINERAL'
   * @param {number} x,y 칸 **중심**
   * @param {number} size 칸 한 변 (기본 40). 설계 40 기준으로 등비 스케일한다.
   */
  function drawCellIcon(ctx, type, x, y, size, alpha) {
    var name = typeof type === 'number' ? CELL_NAMES[clamp(type | 0, 0, 5)] : String(type);
    var C = PALETTE.cells[name];
    if (!C) return;
    var s = (size === undefined ? 40 : size) / 40;

    ctx.save();
    if (alpha !== undefined && alpha !== null) ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    if (s !== 1) ctx.scale(s, s);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (name === 'SOIL') {
      // 흩어진 점 — 칸을 칠하지 않는다 (흙은 배경이다)
      var dots = [[-9, -7, 1.9], [3, -10, 1.3], [9, 1, 1.6], [-4, 6, 1.1], [-11, 8, 1.4], [7, 9, 1.0]];
      for (var i = 0; i < dots.length; i++) {
        if (dots[i][2] >= 1.6) {
          ctx.fillStyle = C.edge;
          ctx.beginPath(); ctx.arc(dots[i][0] + 1, dots[i][1] + 1, dots[i][2], 0, TAU); ctx.fill();
        }
        ctx.fillStyle = C.ink;
        ctx.beginPath(); ctx.arc(dots[i][0], dots[i][1], dots[i][2], 0, TAU); ctx.fill();
      }

    } else if (name === 'CLAY') {
      // 가로 줄무늬 블록
      roundRect(ctx, -17, -17, 34, 34, 6);
      ctx.fillStyle = lin(ctx, 0, -17, 0, 17, [[0, '#6a4028'], [1, C.edge]]);
      ctx.fill();
      ctx.strokeStyle = C.ink;
      ctx.lineWidth = 1;
      for (var ly = -12; ly <= 12; ly += 4) {
        var half = (((ly + 12) / 4) % 2 === 0) ? 13 : 10;
        ctx.beginPath(); ctx.moveTo(-half, ly); ctx.lineTo(half, ly); ctx.stroke();
      }
      ctx.strokeStyle = C.hi;
      ctx.beginPath(); ctx.moveTo(-13, -14); ctx.lineTo(13, -14); ctx.stroke();
      ctx.strokeStyle = 'rgba(0,0,0,0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-15.5, -8); ctx.lineTo(-15.5, 11);
      ctx.quadraticCurveTo(-15.5, 15.5, -11, 15.5);
      ctx.lineTo(8, 15.5);
      ctx.stroke();

    } else if (name === 'ROCK') {
      // 각진 덩어리 + Y자 금
      var body = [[-16, -8], [-7, -16], [8, -15], [16, -5], [13, 10], [2, 16], [-11, 14], [-16, 3]];
      poly(ctx, body);
      ctx.fillStyle = lin(ctx, 12, -14, -12, 14, [[0, '#8e959f'], [0.48, C.fill], [1, C.edge]]);
      ctx.fill();
      poly(ctx, [[-7, -16], [8, -15], [16, -5], [2, -3]]);
      ctx.fillStyle = rgba(C.hi, 0.22);
      ctx.fill();
      poly(ctx, [[2, 16], [-11, 14], [-16, 3], [-16, -8]]);
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fill();
      for (var cpass = 0; cpass < 2; cpass++) {
        var o = cpass === 0 ? 0 : 0.8;
        ctx.strokeStyle = cpass === 0 ? C.edge : rgba(C.ink, 0.35);
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(-6 + o, -13 + o); ctx.lineTo(0 + o, -2 + o); ctx.lineTo(-3 + o, 12 + o);
        ctx.moveTo(0 + o, -2 + o); ctx.lineTo(12 + o, 2 + o);
        ctx.stroke();
      }

    } else if (name === 'WATER') {
      glow(ctx, 0, 0, 17, C.ink, 0.22);
      dropPath(ctx);
      ctx.fillStyle = rad(ctx, 4, -4, 17, [[0, '#8fe0ff'], [0.42, '#2f7fb8'], [1, C.fill]]);
      ctx.fill();
      dropPath(ctx);
      ctx.strokeStyle = rgba(C.edge, 0.5);
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = rgba(C.hi, 0.85);
      ctx.beginPath(); ctx.ellipse(4.5, -4, 2.6, 4.0, -0.5, 0, TAU); ctx.fill();
      ctx.fillStyle = rgba(C.hi, 0.35);
      ctx.beginPath(); ctx.arc(-4, 5, 1.5, 0, TAU); ctx.fill();

    } else if (name === 'NUTRIENT') {
      glow(ctx, 0, 0, 16, C.ink, 0.18);
      var grains = [[0, -7, 5.2], [-7, 2, 4.6], [7, 2, 4.6], [0, 9, 4.0]];
      for (var g = 0; g < grains.length; g++) {
        var gx = grains[g][0], gy = grains[g][1], gr = grains[g][2];
        ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU);
        ctx.fillStyle = rad(ctx, gx + gr * 0.3, gy - gr * 0.35, gr * 1.5,
                            [[0, C.hi], [0.45, C.ink], [1, C.fill]]);
        ctx.fill();
        ctx.strokeStyle = rgba(C.edge, 0.45);
        ctx.lineWidth = 0.9;
        ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.stroke();
      }

    } else if (name === 'MINERAL') {
      glow(ctx, 0, 0, 17, C.ink, 0.20);
      var hexp = [[0, -16], [9, -7], [7, 9], [0, 15], [-7, 9], [-9, -7]];
      poly(ctx, [[0, -16], [0, 15], [-7, 9], [-9, -7]]);
      ctx.fillStyle = C.fill; ctx.fill();
      poly(ctx, [[0, -16], [9, -7], [7, 9], [0, 15]]);
      ctx.fillStyle = lin(ctx, 0, -16, 0, 15, [[0, C.hi], [1, C.ink]]);
      ctx.fill();
      ctx.strokeStyle = rgba(C.hi, 0.55);
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(0, -16); ctx.lineTo(0, 15); ctx.stroke();
      poly(ctx, hexp);
      ctx.strokeStyle = rgba(C.edge, 0.6);
      ctx.lineWidth = 1.1;
      ctx.stroke();
      star4(ctx, 8, -12, 6, 1.8);
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.fill();
    }

    ctx.restore();
  }

  function dropPath(ctx) {
    ctx.beginPath();
    ctx.moveTo(0, -15);
    ctx.bezierCurveTo(5, -9, 11, -2, 11, 3);
    ctx.bezierCurveTo(11, 10, 6, 14, 0, 14);
    ctx.bezierCurveTo(-6, 14, -11, 10, -11, 3);
    ctx.bezierCurveTo(-11, -2, -5, -9, 0, -15);
    ctx.closePath();
  }

  // =====================================================================
  // 나무 9단계 (direction.md 4장)
  // =====================================================================
  // trunk 줄기 높이 / tw 밑동 반폭 / branches [방향, 높이비율 f, 길이 L] / crown [cx, cy, r]
  var TREE = [
    null,
    { name: '씨앗',   top: -24,  trunk: 0,   tw: 0,    branches: [], crown: [], flowers: 0, fruits: 0 },
    { name: '싹',     top: -30,  trunk: 0,   tw: 4,    branches: [], crown: [], flowers: 0, fruits: 0 },
    { name: '떡잎',   top: -44,  trunk: 34,  tw: 4,    branches: [], crown: [], flowers: 0, fruits: 0 },
    { name: '줄기',   top: -84,  trunk: 62,  tw: 5.5,  branches: [], crown: [], flowers: 0, fruits: 0 },
    { name: '가지',   top: -104, trunk: 76,  tw: 7,
      branches: [[-1, 0.44, 40], [1, 0.56, 42], [-1, 0.74, 32], [1, 0.86, 28]],
      crown: [], flowers: 0, fruits: 0 },
    { name: '잎사귀', top: -132, trunk: 86,  tw: 9,
      branches: [[-1, 0.42, 38], [1, 0.54, 40], [-1, 0.72, 30], [1, 0.84, 26]],
      crown: [[0, -100, 32], [-27, -85, 23], [27, -85, 23]], flowers: 0, fruits: 0 },
    { name: '꽃',     top: -153, trunk: 100, tw: 10.5,
      branches: [[-1, 0.40, 42], [1, 0.52, 44], [-1, 0.68, 34], [1, 0.80, 30], [-1, 0.90, 24]],
      crown: [[0, -116, 37], [-34, -98, 27], [34, -98, 27], [0, -88, 24]], flowers: 6, fruits: 0 },
    { name: '열매',   top: -172, trunk: 112, tw: 12,
      branches: [[-1, 0.38, 46], [1, 0.50, 48], [-1, 0.66, 36], [1, 0.78, 32], [-1, 0.88, 26]],
      crown: [[0, -130, 42], [-40, -110, 31], [40, -110, 31], [0, -98, 26]], flowers: 3, fruits: 5 },
    { name: '거목',   top: -200, trunk: 128, tw: 20,
      branches: [[-1, 0.34, 56], [1, 0.44, 58], [-1, 0.56, 48], [1, 0.66, 46], [-1, 0.80, 34], [1, 0.88, 30]],
      crown: [[0, -150, 50], [-48, -126, 36], [48, -126, 36], [-26, -100, 28], [26, -100, 28]],
      flowers: 4, fruits: 6 }
  ];

  var TREE_DESIGN_W = 300, TREE_DESIGN_H = 216;

  /**
   * 나무를 박스 (x, y, w, h) 안에 그린다. 밑동은 **박스 아래 중앙**, 설계 좌표는 300x216.
   * 게임 본편: drawTree(ctx, stage, 0, 52, 390, 216) -> 배율 1.
   */
  function drawTree(ctx, stage, x, y, w, h) {
    var s = clamp(stage | 0 || 1, 1, 9);
    var T = TREE[s], P = PALETTE.tree;
    var sc = Math.min(w / TREE_DESIGN_W, h / TREE_DESIGN_H);

    ctx.save();
    ctx.translate(x + w / 2, y + h);
    ctx.scale(sc, sc);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1) 접지 그림자
    ctx.fillStyle = P.shadow;
    ctx.beginPath();
    ctx.ellipse(0, 0, 24 + T.trunk * 0.08, 5, 0, 0, TAU);
    ctx.fill();

    // 2) 수관 글로우 (수관이 생긴 뒤부터)
    if (T.crown.length) glow(ctx, T.crown[0][0], T.crown[0][1], T.crown[0][2] * 2.1, P.crownGlow, 0.22);

    // 3) 풀
    if (s >= 3) {
      ctx.strokeStyle = rgba(P.sproutDark, 0.55);
      ctx.lineWidth = 1.6;
      for (var gk = 0; gk < 2; gk++) {
        for (var side = -1; side <= 1; side += 2) {
          var bx = side * (9 + 6 * gk), bl = 7 + 3 * gk;
          ctx.beginPath();
          ctx.moveTo(bx, 0);
          ctx.quadraticCurveTo(bx + side * bl * 0.5, -bl * 0.7, bx + side * bl, -bl);
          ctx.stroke();
        }
      }
    }

    if (s === 1) {
      drawSeed(ctx);
    } else if (s === 2) {
      drawSprout(ctx);
    } else if (s === 3) {
      drawCotyledon(ctx);
    } else {
      // 목질 기둥
      trunkShape(ctx, T.trunk, T.tw, s === 9 ? 12 : 0);
      if (s === 9) buttress(ctx, T.tw);

      // 가지
      for (var i = 0; i < T.branches.length; i++) {
        branch(ctx, T.branches[i][0], T.branches[i][1], T.branches[i][2], T.trunk, T.tw);
      }

      if (s === 4) {
        leaf(ctx, -15, -44, 15, 7, 0.42);
        leaf(ctx, 15, -44, 15, 7, -0.42);
        leaf(ctx, -8, -70, 11, 5.5, 0.9);
        leaf(ctx, 0, -76, 10, 5, 0);
        leaf(ctx, 8, -70, 11, 5.5, -0.9);
      } else if (s === 5) {
        // 맨가지 — 끝에만 잎 2장씩. 수관을 그리지 않는 것이 6단계와의 차이다.
        for (var b = 0; b < T.branches.length; b++) {
          var dir = T.branches[b][0], f = T.branches[b][1], L = T.branches[b][2];
          var tx = dir * L, ty = -T.trunk * f - 18;
          leaf(ctx, tx + dir * 5, ty - 3, 9, 4.5, -dir * 0.5);
          leaf(ctx, tx - dir * 3, ty + 5, 8, 4, dir * 0.4);
        }
      } else {
        crown(ctx, T.crown);
      }

      if (T.fruits) fruits(ctx, T.crown, T.fruits);
      if (T.flowers) flowers(ctx, T.crown, T.flowers);
      if (s === 7) {
        // 떨어지는 꽃잎 — 7단계만의 실루엣 단서
        ctx.fillStyle = rgba(P.petal, 0.75);
        ctx.beginPath(); ctx.ellipse(-26, -62, 4, 2.2, 0.6, 0, TAU); ctx.fill();
        ctx.beginPath(); ctx.ellipse(18, -48, 4, 2.2, -0.4, 0, TAU); ctx.fill();
      }
    }

    ctx.restore();
  }

  function drawSeed(ctx) {
    var P = PALETTE.tree;
    ctx.fillStyle = PALETTE.layers[0].bot;
    ctx.beginPath(); ctx.ellipse(0, 0, 18, 5, 0, 0, TAU); ctx.fill();
    ctx.save();
    ctx.translate(0, -11);
    ctx.rotate(-0.18);
    ctx.beginPath(); ctx.ellipse(0, 0, 10, 13, 0, 0, TAU);
    ctx.fillStyle = lin(ctx, -10, 0, 10, 0, [[0, P.seedDark], [0.55, P.seed], [1, P.seedLit]]);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = rgba(P.seedLit, 0.55);
    ctx.beginPath(); ctx.ellipse(-3.5, -15, 3.4, 4.6, -0.3, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,0.3)';
    ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-2, -18); ctx.lineTo(1.5, -11); ctx.stroke();
  }

  function drawSprout(ctx) {
    var P = PALETTE.tree;
    ctx.strokeStyle = lin(ctx, -13, 0, 4, 0, [[0, P.sproutDark], [1, P.sprout]]);
    ctx.lineWidth = 4.2;
    ctx.beginPath();
    ctx.moveTo(0, 2);
    ctx.bezierCurveTo(1, -12, 3, -24, -4, -27);
    ctx.bezierCurveTo(-11, -29, -13, -22, -9, -18);
    ctx.stroke();
    ctx.fillStyle = P.seed;
    ctx.beginPath(); ctx.ellipse(-9.5, -17, 5, 3.6, 0.5, 0, TAU); ctx.fill();
    ctx.fillStyle = rgba(P.seedLit, 0.5);
    ctx.beginPath(); ctx.ellipse(-8.6, -18.4, 2.2, 1.4, 0.5, 0, TAU); ctx.fill();
  }

  function drawCotyledon(ctx) {
    var P = PALETTE.tree;
    ctx.strokeStyle = lin(ctx, -2, 0, 2, 0, [[0, P.sproutDark], [1, P.sprout]]);
    ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, -34); ctx.stroke();
    leaf(ctx, -13, -36, 13, 8, 0.30);
    leaf(ctx, 13, -36, 13, 8, -0.30);
    ctx.fillStyle = P.leafLit;
    ctx.beginPath(); ctx.arc(0, -39, 3, 0, TAU); ctx.fill();
  }

  function leaf(ctx, x, y, rx, ry, rot) {
    var P = PALETTE.tree;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, rot, 0, TAU);
    ctx.fillStyle = lin(ctx, x, y - ry, x, y + ry, [[0, P.leaf], [1, P.leafLo]]);
    ctx.fill();
    ctx.strokeStyle = rgba(P.leafLit, 0.5);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x - Math.cos(rot) * rx * 0.85, y - Math.sin(rot) * rx * 0.85);
    ctx.lineTo(x + Math.cos(rot) * rx * 0.85, y + Math.sin(rot) * rx * 0.85);
    ctx.stroke();
  }

  function trunkShape(ctx, H, w, flare) {
    var P = PALETTE.tree;
    var wTop = Math.max(1.6, w * 0.38);
    flare = flare || 0;
    ctx.beginPath();
    ctx.moveTo(-w - flare, 2);
    ctx.quadraticCurveTo(-w * 0.9, -H * 0.35, -wTop, -H);
    ctx.lineTo(wTop, -H);
    ctx.quadraticCurveTo(w * 0.9, -H * 0.35, w + flare, 2);
    ctx.closePath();
    ctx.fillStyle = lin(ctx, -w - flare, 0, w + flare, 0,
      [[0, P.barkDark], [0.45, P.bark], [0.78, P.barkLit], [1, P.barkEdge]]);
    ctx.fill();
    // 수피결
    ctx.strokeStyle = 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1.1;
    var xs = [-w * 0.45, 0, w * 0.5];
    for (var i = 0; i < xs.length; i++) {
      ctx.beginPath();
      ctx.moveTo(xs[i], -2);
      ctx.quadraticCurveTo(xs[i] * 0.5, -H * 0.5, xs[i] * 0.25, -H * 0.92);
      ctx.stroke();
    }
  }

  function buttress(ctx, w) {
    var P = PALETTE.tree;
    ctx.fillStyle = P.barkDark;
    for (var side = -1; side <= 1; side += 2) {
      ctx.beginPath();
      ctx.moveTo(side * (w + 12), 2);
      ctx.quadraticCurveTo(side * (w + 6), -16, side * (w - 2), -28);
      ctx.lineTo(side * (w - 6), 2);
      ctx.closePath();
      ctx.fill();
    }
  }

  function branch(ctx, dir, f, L, H, tw) {
    var P = PALETTE.tree;
    var y0 = -H * f;
    var lw = Math.max(2, tw * 0.45 * (1 - f * 0.3));
    ctx.strokeStyle = P.bark;
    ctx.lineWidth = lw;
    ctx.beginPath();
    ctx.moveTo(dir * tw * 0.3, y0);
    ctx.quadraticCurveTo(dir * L * 0.55, y0 - 4, dir * L, y0 - 18);
    ctx.stroke();
    // 가지 윗면 반사광
    ctx.strokeStyle = rgba(P.barkLit, 0.45);
    ctx.lineWidth = lw * 0.5;
    ctx.beginPath();
    ctx.moveTo(dir * tw * 0.3, y0 - 1);
    ctx.quadraticCurveTo(dir * L * 0.55, y0 - 5, dir * L, y0 - 19);
    ctx.stroke();
  }

  /** 울퉁불퉁한 수관 덩어리 한 개의 경로. 원을 쓰면 '공'으로 보여서 나무가 되지 않는다. */
  function blobPath(ctx, cx, cy, r, key, shrink, ox, oy) {
    var N = 18, pts = [], i, a, rr;
    shrink = shrink === undefined ? 1 : shrink;
    ox = ox || 0; oy = oy || 0;
    for (i = 0; i < N; i++) {
      a = (i / N) * TAU;
      rr = r * shrink * (1 + 0.11 * Math.sin(5 * a + key) + 0.06 * Math.sin(3 * a + 2 * key));
      pts.push([cx + ox + Math.cos(a) * rr, cy + oy + Math.sin(a) * rr]);
    }
    // 중점 경유 2차 베지에로 닫는다 (각이 지지 않게)
    var mx = (pts[N - 1][0] + pts[0][0]) / 2, my = (pts[N - 1][1] + pts[0][1]) / 2;
    ctx.moveTo(mx, my);
    for (i = 0; i < N; i++) {
      var p = pts[i], q = pts[(i + 1) % N];
      ctx.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
    }
    ctx.closePath();
  }

  function crown(ctx, cr) {
    var P = PALETTE.tree, i;
    var yMin = Infinity, yMax = -Infinity;
    for (i = 0; i < cr.length; i++) {
      yMin = Math.min(yMin, cr[i][1] - cr[i][2]);
      yMax = Math.max(yMax, cr[i][1] + cr[i][2]);
    }
    // 본체 — 모든 덩어리를 한 경로로 모아 한 번에 채운다
    ctx.beginPath();
    for (i = 0; i < cr.length; i++) blobPath(ctx, cr[i][0], cr[i][1], cr[i][2], i * 1.7 + 0.6);
    ctx.fillStyle = lin(ctx, 0, yMin, 0, yMax, [[0, P.leaf], [1, P.leafLo]]);
    ctx.fill();

    // 햇빛 면 — 오른쪽 위로 치우친 축소 사본 (유일한 입체 표현)
    ctx.beginPath();
    for (i = 0; i < cr.length; i++) {
      blobPath(ctx, cr[i][0], cr[i][1], cr[i][2], i * 1.7 + 0.6, 0.62,
               cr[i][2] * 0.22, -cr[i][2] * 0.26);
    }
    ctx.fillStyle = rgba(P.leafLit, 0.42);
    ctx.fill();

    // 그늘 면 — 가장 아래 덩어리의 아래쪽 호
    var low = cr[0];
    for (i = 1; i < cr.length; i++) if (cr[i][1] > low[1]) low = cr[i];
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = low[2] * 0.22;
    ctx.beginPath();
    ctx.arc(low[0], low[1], low[2] * 0.94, 0.30 * Math.PI, 0.90 * Math.PI);
    ctx.stroke();
  }

  function flowers(ctx, cr, n) {
    var P = PALETTE.tree;
    for (var p = 0; p < n; p++) {
      var b = cr[p % cr.length];
      var a = -Math.PI / 2 + p * 2.3999632;
      var fx = b[0] + Math.cos(a) * b[2] * 0.86;
      var fy = b[1] + Math.sin(a) * b[2] * 0.86;
      var r = 7.5;
      ctx.fillStyle = P.petal;
      for (var q = 0; q < 5; q++) {
        var aq = (q / 5) * TAU + a;
        ctx.beginPath();
        ctx.ellipse(fx + Math.cos(aq) * r * 0.52, fy + Math.sin(aq) * r * 0.52,
                    r * 0.50, r * 0.32, aq, 0, TAU);
        ctx.fill();
      }
      ctx.fillStyle = P.pollen;
      ctx.beginPath(); ctx.arc(fx, fy, r * 0.30, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath(); ctx.arc(fx - r * 0.18, fy - r * 0.20, r * 0.12, 0, TAU); ctx.fill();
    }
  }

  function fruits(ctx, cr, n) {
    var P = PALETTE.tree;
    var yb = -Infinity;
    for (var i = 0; i < cr.length; i++) yb = Math.max(yb, cr[i][1] + cr[i][2] * 0.72);
    for (var q = 0; q < n; q++) {
      var fx = (q - (n - 1) / 2) * 26 + (q % 2 ? 6 : -6);
      var fy = yb + 8 + (q % 3) * 7;
      ctx.strokeStyle = P.bark;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(fx, yb - 4);
      ctx.quadraticCurveTo(fx + 2, fy - 11, fx, fy - 6);
      ctx.stroke();
      ctx.beginPath(); ctx.arc(fx, fy, 7.5, 0, TAU);
      ctx.fillStyle = rad(ctx, fx + 2.6, fy - 2.8, 9.5, [[0, P.fruitLit], [1, P.fruit]]);
      ctx.fill();
      ctx.strokeStyle = 'rgba(0,0,0,0.22)';
      ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(fx, fy, 7.5, 0.35 * Math.PI, 0.85 * Math.PI); ctx.stroke();
      ctx.fillStyle = 'rgba(255,255,255,0.65)';
      ctx.beginPath(); ctx.arc(fx + 2.4, fy - 3.2, 1.8, 0, TAU); ctx.fill();
    }
  }

  // =====================================================================
  // 뿌리 궤적 (direction.md 6장)
  // =====================================================================
  /**
   * @param {Array<{x:number,y:number}>} pts 지표면 점부터 뿌리 끝까지. 2점 미만이면 끝만 그린다.
   * @param {number} recent 밝게 그릴 최근 칸 수 (기본 5)
   * @param {boolean} tip 뿌리 끝 발광 (기본 true)
   */
  function drawRootTrail(ctx, pts, recent, tip) {
    if (!pts || !pts.length) return;
    var R = PALETTE.root;
    recent = recent === undefined ? 5 : recent;
    var from = Math.max(0, pts.length - (recent + 1));

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    function path(a, b, dy) {
      ctx.beginPath();
      ctx.moveTo(pts[a].x, pts[a].y + (dy || 0));
      for (var i = a + 1; i <= b; i++) ctx.lineTo(pts[i].x, pts[i].y + (dy || 0));
    }

    if (pts.length >= 2) {
      // 1) 그림자
      ctx.strokeStyle = R.shadow; ctx.lineWidth = 8;
      path(0, pts.length - 1, 1.5); ctx.stroke();
      // 2) 오래된 부분
      ctx.strokeStyle = R.old; ctx.lineWidth = 6;
      path(0, pts.length - 1, 0); ctx.stroke();
      if (from < pts.length - 1) {
        // 3) 잔상 글로우
        ctx.strokeStyle = rgba(R.glow, 0.16); ctx.lineWidth = 13;
        path(from, pts.length - 1, 0); ctx.stroke();
        // 4) 최근 부분
        ctx.strokeStyle = R.recent; ctx.lineWidth = 6;
        path(from, pts.length - 1, 0); ctx.stroke();
        // 5) 심지
        ctx.strokeStyle = R.core; ctx.lineWidth = 2.2;
        path(from, pts.length - 1, 0); ctx.stroke();
      }
    }

    if (tip !== false) {
      var t = pts[pts.length - 1];
      glow(ctx, t.x, t.y, 14, R.glow, 0.32);
      ctx.fillStyle = R.tip;
      ctx.beginPath(); ctx.arc(t.x, t.y, 6, 0, TAU); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath(); ctx.arc(t.x, t.y, 2.4, 0, TAU); ctx.fill();
    }
    ctx.restore();
  }

  // =====================================================================
  // 입자 (direction.md 7장) — Math.random()이 허용되는 유일한 영역 (D-004)
  // =====================================================================
  /**
   * @param {string} kind 'water' | 'nutrient' | 'mineral'
   * @param {number} x,y 발생 위치 (칸 중심)
   * @param {{x:number,y:number}} target 'nutrient'일 때 올라갈 지상 목표점
   * @returns {Array} 입자 배열. 호출부가 자기 배열에 concat 한다.
   */
  function spawnParticles(kind, x, y, target) {
    var out = [], i, n, a, v, p;
    if (kind === 'nutrient') {
      var tx = target && target.x !== undefined ? target.x : x;
      var ty = target && target.y !== undefined ? target.y : y - 300;
      for (i = 0, n = 10; i < n; i++) {
        p = {
          kind: 'nutrient', mode: 'rise',
          x0: x + (Math.random() - 0.5) * 12, y0: y + (Math.random() - 0.5) * 12,
          x2: tx, y2: ty,
          phase: Math.random() * TAU,
          t: 0, age: 0, life: 0.90 + 0.40 * Math.random(),
          r: 2.0 + 1.4 * Math.random()
        };
        p.x1 = (p.x0 + p.x2) / 2 + (Math.random() - 0.5) * 70;
        p.y1 = p.y0 - (p.y0 - p.y2) * 0.45;
        p.x = p.x0; p.y = p.y0; p.px = p.x0; p.py = p.y0;
        out.push(p);
      }
      return out;
    }
    var water = kind !== 'mineral';
    for (i = 0, n = water ? 12 : 10; i < n; i++) {
      a = Math.random() * TAU;
      v = water ? (40 + 70 * Math.random()) : (70 + 60 * Math.random());
      out.push({
        kind: water ? 'water' : 'mineral', mode: 'burst',
        x: x, y: y, px: x, py: y,
        vx: Math.cos(a) * v, vy: Math.sin(a) * v,
        g: water ? 150 : 40,
        drag: water ? 0.92 : 0.97,
        age: 0,
        life: water ? (0.50 + 0.35 * Math.random()) : (0.40 + 0.30 * Math.random()),
        r: water ? (1.6 + 1.6 * Math.random()) : (1.4 + 1.2 * Math.random())
      });
    }
    return out;
  }

  /** 입자를 dt(초)만큼 전진시키고 죽은 것을 제거한다. 배열을 제자리에서 고친다. */
  function stepParticles(parts, dt) {
    if (!parts) return parts;
    dt = dt || 0;
    for (var i = parts.length - 1; i >= 0; i--) {
      var p = parts[i];
      p.age += dt;
      if (p.age >= p.life) { parts.splice(i, 1); continue; }
      p.px = p.x; p.py = p.y;
      if (p.mode === 'rise') {
        p.t = clamp(p.age / p.life, 0, 1);
        var e = 1 - (1 - p.t) * (1 - p.t);          // 처음 빠르고 끝에서 붙는다
        var u = 1 - e;
        p.x = u * u * p.x0 + 2 * u * e * p.x1 + e * e * p.x2
            + Math.sin(p.t * 6.3 + p.phase) * 7 * (1 - p.t);
        p.y = u * u * p.y0 + 2 * u * e * p.y1 + e * e * p.y2;
      } else {
        var k = Math.pow(p.drag, dt * 60);
        p.vx *= k; p.vy *= k;
        p.vy += p.g * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
    }
    return parts;
  }

  function drawParticles(ctx, parts) {
    if (!parts || !parts.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    for (var i = 0; i < parts.length; i++) drawParticle(ctx, parts[i]);
    ctx.restore();
  }

  function drawParticle(ctx, p) {
    var col = PALETTE.particle[p.kind] || PALETTE.particle.water;
    var f = clamp(p.age / p.life, 0, 1);
    var a = p.mode === 'rise' ? Math.min(1, 2.4 * (1 - f)) : (1 - f);
    if (a <= 0) return;
    // 꼬리 (잔상) — 직전 위치까지
    ctx.strokeStyle = rgba(col, a * 0.55);
    ctx.lineWidth = p.r * (p.mode === 'rise' ? 0.9 : 0.8);
    ctx.beginPath();
    ctx.moveTo(p.px, p.py);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    ctx.fillStyle = rgba(col, a);
    if (p.kind === 'mineral') {
      star4(ctx, p.x, p.y, p.r * 2.6, p.r * 0.7);
      ctx.fill();
    } else {
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, TAU);
      ctx.fill();
    }
  }

  // =====================================================================
  return {
    PALETTE: PALETTE,
    TREE: TREE,
    CELL_NAMES: CELL_NAMES,
    TREE_DESIGN_W: TREE_DESIGN_W,
    TREE_DESIGN_H: TREE_DESIGN_H,
    drawTree: drawTree,
    drawCellIcon: drawCellIcon,
    drawLayerBg: drawLayerBg,
    drawSky: drawSky,
    drawGround: drawGround,
    drawRootTrail: drawRootTrail,
    spawnParticles: spawnParticles,
    stepParticles: stepParticles,
    drawParticles: drawParticles,
    drawParticle: drawParticle,
    glow: glow,
    mix: mix,
    rgba: rgba,
    nz: nz
  };
});
