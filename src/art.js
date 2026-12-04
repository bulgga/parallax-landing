import * as THREE from 'three';

// 시안용 그림: 팩 앞면, 카드 앞·뒷면, 로고 판의 재질 지도. 모두 코드로 그립니다.
const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';

function canvasTex(w, h, draw, color = true) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}
// 그림과 포일 지도를 같은 그리기 함수로 만듭니다. C(색, 포일 세기)가 그림에서는 색을, 지도에서는 밝기를 돌려줍니다.
function pair(w, h, draw, base = 0.1) {
  const map = canvasTex(w, h, (g) => draw(g, (c) => c, false));
  const mask = canvasTex(
    w,
    h,
    (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, w, h);
      g.fillStyle = `rgba(255,255,255,${base})`;
      g.fillRect(0, 0, w, h);
      draw(g, (c, f = 0) => `rgba(255,255,255,${f})`, true);
    },
    false
  );
  return { map, mask };
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
}
function spaced(g, px) {
  if ('letterSpacing' in g) g.letterSpacing = px + 'px';
}
function fit(g, text, weight, size, maxW) {
  g.font = `${weight} ${size}px ${FONT}`;
  while (g.measureText(text).width > maxW && size > 10) {
    size -= 1;
    g.font = `${weight} ${size}px ${FONT}`;
  }
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 공식 마크의 비례: u는 아이콘 한 변의 길이에 해당하는 값입니다.
function markAt(g, A, L, R, u, { bar, ring, bead }) {
  const ro = 0.05 * u;
  const rw = 0.019 * u;
  g.save();
  g.lineCap = 'butt';
  g.strokeStyle = bar;
  g.lineWidth = 0.031 * u;
  for (const P of [L, R]) {
    const dx = A[0] - P[0];
    const dy = A[1] - P[1];
    const d = Math.hypot(dx, dy);
    g.beginPath();
    g.moveTo(P[0] + (dx / d) * (ro - rw / 2), P[1] + (dy / d) * (ro - rw / 2));
    g.lineTo(A[0], A[1]);
    g.stroke();
  }
  g.strokeStyle = ring;
  g.lineWidth = rw;
  for (const P of [L, R]) {
    g.beginPath();
    g.arc(P[0], P[1], ro - rw / 2, 0, Math.PI * 2);
    g.stroke();
  }
  g.fillStyle = bead;
  g.beginPath();
  g.arc(A[0], A[1], ro, 0, Math.PI * 2); // 구슬 = 고리와 같은 크기의 원
  g.fill();
  g.restore();
}
// 작은 마크: 가운데(cx, cy)와 크기 s로 그립니다(기존 카드와 같은 자리 규칙).
function markSmall(g, cx, cy, s, style) {
  markAt(g, [cx, cy - 40 * s], [cx - 40 * s, cy + 40 * s], [cx + 40 * s, cy + 40 * s], 172 * s, style);
}
// 흰 빛 마크: 어둠 속 네온처럼 막대·고리·구슬이 모두 흰빛이고, 빛 테는 선 바로 둘레에만 좁게 맺힙니다
// (넓게 번지는 뿌연 빛 없이 또렷하게). 지도(M)에는 포일을 거의 얹지 않아 무지갯빛으로 일렁이지 않습니다.
// px: 그림 좌표 1이 실제 화소 몇 개인지(그림자 흐림은 변환을 받지 않으므로 직접 곱합니다).
// ink: 선 색. 카드처럼 장면의 빛 번짐(블룸)을 받는 그림은 순백보다 한 단계 낮춰, 번짐 없이 그림 속 빛 테만 보이게 합니다.
function neonMark(g, A, L, R, u, M, { a = 1, glow = 1, foil = 0, px = 1, ink = '#ffffff' } = {}) {
  const draw = (col) => markAt(g, A, L, R, u, { bar: col, ring: col, bead: col });
  if (M) {
    if (foil > 0) draw(`rgba(255,255,255,${foil})`);
    return;
  }
  g.save();
  g.globalAlpha *= a;
  g.shadowColor = 'rgba(255,255,255,0.8)';
  g.shadowBlur = 0.05 * u * px * glow;
  draw(ink);
  draw(ink);
  g.shadowColor = 'rgba(255,255,255,0.95)';
  g.shadowBlur = 0.014 * u * px * glow;
  draw(ink);
  g.shadowBlur = 0;
  draw(ink);
  g.restore();
}
function neonSmall(g, cx, cy, s, M, opt) {
  neonMark(g, [cx, cy - 40 * s], [cx - 40 * s, cy + 40 * s], [cx + 40 * s, cy + 40 * s], 172 * s, M, opt);
}

// 빛살 하나: 가운데가 밝고 양 끝으로 가늘어지며 사라집니다.
function spike(g, x, y, len, w, ang, rgb, a) {
  g.save();
  g.translate(x, y);
  g.rotate(ang);
  const gr = g.createLinearGradient(-len, 0, len, 0);
  gr.addColorStop(0, `rgba(${rgb},0)`);
  gr.addColorStop(0.5, `rgba(${rgb},${a})`);
  gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr;
  g.beginPath();
  g.moveTo(-len, 0);
  g.quadraticCurveTo(0, -w * 0.25, 0, -w);
  g.quadraticCurveTo(0, -w * 0.25, len, 0);
  g.quadraticCurveTo(0, w * 0.25, 0, w);
  g.quadraticCurveTo(0, w * 0.25, -len, 0);
  g.fill();
  g.restore();
}

// 성도 눈금: 한 점을 중심으로 한 동심원과 방사선(아주 옅은 음각)
function chart(g, cx, cy, step, n, color, lw) {
  g.save();
  g.strokeStyle = color;
  g.lineWidth = lw;
  for (let i = 1; i <= n; i++) {
    g.beginPath();
    g.arc(cx, cy, step * i, 0, Math.PI * 2);
    g.stroke();
  }
  g.globalAlpha *= 0.6;
  for (let a = 0; a < 24; a++) {
    const th = (a / 24) * Math.PI * 2;
    g.beginPath();
    g.moveTo(cx + Math.cos(th) * step, cy + Math.sin(th) * step);
    g.lineTo(cx + Math.cos(th) * step * n, cy + Math.sin(th) * step * n);
    g.stroke();
  }
  g.restore();
}

function chrome(g, y0, y1, k = 1) {
  const c = g.createLinearGradient(0, y0, 0, y1);
  const v = (hex) => {
    const n = Math.round(parseInt(hex.slice(1, 3), 16) * k);
    return `rgb(${n},${n},${Math.min(255, n + 4)})`;
  };
  c.addColorStop(0, v('#f1'));
  c.addColorStop(0.4, v('#c4'));
  c.addColorStop(0.5, v('#5f'));
  c.addColorStop(0.58, v('#a4'));
  c.addColorStop(1, v('#e4'));
  return c;
}

// ---------- 팩 앞면: FIRST LIGHT(첫 관측) ----------
export const PACK_W = 1024;
export const PACK_H = 1820;
export function packTextures() {
  const W = PACK_W;
  const H = PACK_H;
  const S = [W / 2, 520]; // 재려는 별
  const u = 1129;
  const L = [S[0] - 0.232 * u, S[1] + 0.432 * u];
  const R = [S[0] + 0.232 * u, S[1] + 0.432 * u];
  return pair(W, H, (g, C, M) => {
    if (!M) {
      const bg = g.createLinearGradient(0, 0, W, H);
      bg.addColorStop(0, '#131316');
      bg.addColorStop(0.5, '#09090b');
      bg.addColorStop(1, '#121215');
      g.fillStyle = bg;
      g.fillRect(0, 0, W, H);
      // 먼 별
      const r = rng(11);
      for (let i = 0; i < 420; i++) {
        const b = r() ** 3;
        g.fillStyle = `rgba(255,255,255,${0.12 + 0.6 * b})`;
        g.beginPath();
        g.arc(r() * W, 90 + r() * (H - 180), 0.7 + b * 1.6, 0, Math.PI * 2);
        g.fill();
      }
    }
    // 은박 필름의 결: 비스듬한 넓은 반사 띠와, 이음매에서 안쪽으로 번지는 잔주름
    g.save();
    g.translate(W / 2, H / 2);
    g.rotate(-0.4);
    for (const [x, w, a] of [[-760, 300, 0.075], [-330, 110, 0.04], [-60, 380, 0.06], [470, 150, 0.05], [700, 320, 0.07]]) {
      const gr = g.createLinearGradient(x, 0, x + w, 0);
      const k = M ? 4.5 : 1;
      gr.addColorStop(0, 'rgba(255,255,255,0)');
      gr.addColorStop(0.5, `rgba(255,255,255,${a * k})`);
      gr.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = gr;
      g.fillRect(x, -H, w, H * 2);
    }
    g.restore();
    {
      const r = rng(5);
      for (let i = 0; i < 36; i++) {
        const top = i % 2 === 0;
        const x = r() * W;
        const len = 26 + r() * 70;
        const w = 4 + r() * 10;
        const lean = (r() - 0.5) * 50;
        const y0 = top ? 38 : H - 38;
        const y1 = top ? y0 + len : y0 - len;
        const gr = g.createLinearGradient(0, y0, 0, y1);
        gr.addColorStop(0, `rgba(255,255,255,${M ? 0.25 : 0.03 + r() * 0.05})`);
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.beginPath();
        g.moveTo(x - w / 2, y0);
        g.lineTo(x + w / 2, y0);
        g.lineTo(x + lean, y1);
        g.closePath();
        g.fill();
      }
    }
    chart(g, S[0], S[1], 150, 9, C('rgba(255,255,255,0.055)', 0.28), 1.5);

    // 위아래 이음매: 얇게 눌러 붙인 띠. 굵은 줄무늬 대신 가는 잔골만 아주 옅게 둡니다.
    const SEAM = 38;
    for (const y of [0, H - SEAM]) {
      if (!M) {
        const band = g.createLinearGradient(0, y, 0, y + SEAM);
        band.addColorStop(0, '#1c1c20');
        band.addColorStop(0.5, '#4a4a51');
        band.addColorStop(1, '#1a1a1e');
        g.fillStyle = band;
        g.fillRect(0, y, W, SEAM);
        g.fillStyle = 'rgba(255,255,255,0.07)';
        for (let x = 0; x < W; x += 7) g.fillRect(x, y + 4, 1.5, SEAM - 8);
        // 안쪽 가장자리의 가는 눌림 선
        g.fillStyle = 'rgba(255,255,255,0.14)';
        g.fillRect(0, y === 0 ? SEAM - 2 : y + 1, W, 1);
      } else {
        g.fillStyle = C('', 0.3);
        g.fillRect(0, y, W, SEAM);
      }
    }
    // 뜯는 선
    g.save();
    g.setLineDash([10, 9]);
    g.strokeStyle = C('rgba(255,255,255,0.28)', 0.4);
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(0, 0.058 * H);
    g.lineTo(W, 0.058 * H);
    g.stroke();
    g.restore();

    // 테두리와 모서리 장식
    g.strokeStyle = C('rgba(214,214,220,0.5)', 0.85);
    g.lineWidth = 2.5;
    rr(g, 46, 136, W - 92, H - 262, 20);
    g.stroke();
    g.strokeStyle = C('#e6e6ea', 1);
    g.lineWidth = 7;
    g.lineCap = 'round';
    for (const [x, y, sx, sy] of [[46, 136, 1, 1], [W - 46, 136, -1, 1], [46, H - 126, 1, -1], [W - 46, H - 126, -1, -1]]) {
      g.beginPath();
      g.moveTo(x, y + sy * 96);
      g.lineTo(x, y + sy * 20);
      g.quadraticCurveTo(x, y, x + sx * 20, y);
      g.lineTo(x + sx * 96, y);
      g.stroke();
    }

    // 머리: 상표와 배지
    g.textBaseline = 'middle';
    neonSmall(g, 110, 204, 0.42, M, { glow: 0.8 });
    g.fillStyle = C('#f1f1f3', 0.9);
    g.textAlign = 'left';
    g.font = `800 38px ${FONT}`;
    spaced(g, 9);
    g.fillText('PARALLAX', 146, 206);
    g.strokeStyle = C('rgba(214,214,220,0.6)', 0.8);
    g.lineWidth = 2;
    rr(g, W - 96 - 262, 176, 262, 58, 29);
    g.stroke();
    g.fillStyle = C('#d6d6da', 0.8);
    g.textAlign = 'center';
    g.font = `700 22px ${FONT}`;
    spaced(g, 5);
    g.fillText('WELCOME PACK', W - 96 - 131 + 2, 206);
    spaced(g, 0);

    // 연주시차 그림: 궤도, 별 너머로 이어지는 두 시선, 배경 하늘에 맺히는 두 겉보기 자리
    g.save();
    g.setLineDash([6, 12]);
    g.strokeStyle = C('rgba(255,255,255,0.3)', 0.5);
    g.lineWidth = 2.5;
    g.beginPath();
    g.ellipse(S[0], L[1], 0.232 * u, 60, 0, 0, Math.PI * 2);
    g.stroke();
    const far = [];
    for (const P of [L, R]) {
      const dx = S[0] - P[0];
      const dy = S[1] - P[1];
      const d = Math.hypot(dx, dy);
      const e = [S[0] + (dx / d) * 300, S[1] + (dy / d) * 300];
      far.push(e);
      g.beginPath();
      g.moveTo(S[0] + (dx / d) * 96, S[1] + (dy / d) * 96);
      g.lineTo(e[0], e[1]);
      g.stroke();
    }
    g.restore();
    for (const e of far) {
      spike(g, e[0], e[1], 30, 4, 0, '255,255,255', M ? 0.9 : 0.85);
      spike(g, e[0], e[1], 30, 4, Math.PI / 2, '255,255,255', M ? 0.9 : 0.85);
    }
    // 큰 마크: 흰 빛 마크(뿌연 후광 없이 선 둘레에만 좁은 빛)
    // 순백이면 장면의 빛 번짐을 크게 받아 뿌옇게 퍼지므로, 카드처럼 한 단계 낮춘 흰색에 빛 테도 좁게 둡니다.
    neonMark(g, S, L, R, u, M, { foil: 0.08, ink: CARD_INK, glow: 0.6 });

    // 제목
    spike(g, W / 2, 1196, 250, 3.5, 0, '255,255,255', M ? 0.9 : 0.8);
    spike(g, W / 2, 1196, 44, 4, Math.PI / 2, '255,255,255', M ? 0.9 : 0.9);
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    spaced(g, 16);
    fit(g, 'FIRST LIGHT', 800, 132, 820);
    if (!M) {
      g.save();
      g.shadowColor = 'rgba(0,0,0,0.6)';
      g.shadowBlur = 24;
      g.shadowOffsetY = 10;
      g.fillStyle = chrome(g, 1250, 1352);
      g.fillText('FIRST LIGHT', W / 2 + 8, 1350);
      g.restore();
      g.lineWidth = 1.5;
      g.strokeStyle = 'rgba(255,255,255,0.5)';
      g.strokeText('FIRST LIGHT', W / 2 + 8, 1350);
    } else {
      g.fillStyle = C('', 1);
      g.fillText('FIRST LIGHT', W / 2 + 8, 1350);
    }
    g.textBaseline = 'middle';
    g.fillStyle = C('#c9c9cf', 0.7);
    g.font = `600 40px ${FONT}`;
    spaced(g, 22);
    g.fillText('첫 관측', W / 2 + 11, 1432);
    spaced(g, 0);
    g.strokeStyle = C('rgba(201,201,207,0.5)', 0.6);
    g.lineWidth = 2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.moveTo(W / 2 + s * 150, 1432);
      g.lineTo(W / 2 + s * 330, 1432);
      g.stroke();
    }

    // 아래 명판
    const px = 150;
    const py = 1512;
    const pw = W - 300;
    const ph = 132;
    g.beginPath();
    g.moveTo(px + 34, py);
    g.lineTo(px + pw - 34, py);
    g.lineTo(px + pw, py + ph / 2);
    g.lineTo(px + pw - 34, py + ph);
    g.lineTo(px + 34, py + ph);
    g.lineTo(px, py + ph / 2);
    g.closePath();
    if (!M) {
      g.fillStyle = 'rgba(255,255,255,0.035)';
      g.fill();
    }
    g.strokeStyle = C('rgba(214,214,220,0.5)', 0.8);
    g.lineWidth = 2;
    g.stroke();
    g.fillStyle = C('#f1f1f3', 0.9);
    g.font = `700 34px ${FONT}`;
    spaced(g, 12);
    g.fillText('WELCOME CREDIT', W / 2 + 6, py + 44);
    spaced(g, 0);
    g.fillStyle = C('#a9a9b0', 0.4);
    g.font = `500 29px ${FONT}`;
    spaced(g, 3);
    g.fillText('카드 3장 · 한 장을 고르세요', W / 2, py + 94);
    spaced(g, 0);
  });
}

// ---------- 카드 ----------
const TW = 400;
const TH = 560;
const K = 2; // 선명하게 보이도록 두 배로 그립니다.
// 카드의 흰 마크·글자 색: 장면의 빛 번짐 기준을 넘지 않는 밝은 흰색(넘으면 글자와 선이 뿌옇게 번짐)
const CARD_INK = '#e6e6ea';

function cardBase(g, M, chartAt = null) {
  rr(g, 0, 0, TW, TH, 26);
  g.clip();
  if (!M) {
    const bg = g.createLinearGradient(0, 0, TW, TH);
    bg.addColorStop(0, '#151518');
    bg.addColorStop(0.5, '#08080a');
    bg.addColorStop(1, '#111114');
    g.fillStyle = bg;
    g.fillRect(0, 0, TW, TH);
  }
  if (chartAt) chart(g, chartAt[0], chartAt[1], 62, 9, M ? 'rgba(255,255,255,0.3)' : 'rgba(255,255,255,0.06)', 1);
  g.strokeStyle = M ? 'rgba(255,255,255,0.7)' : 'rgba(214,214,220,0.55)';
  g.lineWidth = 1.5;
  rr(g, 14, 14, TW - 28, TH - 28, 16);
  g.stroke();
  g.strokeStyle = M ? 'rgba(255,255,255,0.3)' : 'rgba(214,214,220,0.16)';
  g.lineWidth = 1;
  rr(g, 21, 21, TW - 42, TH - 42, 11);
  g.stroke();
}

// 작은 별 하나: 또렷한 점과 좁은 빛 테
function starDot(g, x, y, r, a, M) {
  if (M) return;
  g.save();
  g.shadowColor = `rgba(255,255,255,${a})`;
  g.shadowBlur = r * 4 * K;
  g.fillStyle = `rgba(255,255,255,${a})`;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

const BTN = { x: 34, y: 410, w: TW - 68, h: 60 };
export function cardFrontTextures() {
  return pair(
    TW * K,
    TH * K,
    (g, C, M) => {
      g.scale(K, K);
      cardBase(g, M, [200, 130]);
      // 바탕의 큰 마크: 두 시선이 $5 위의 한 점에서 만납니다(끝맺음 장면이 쓰는 세 점 자리 그대로).
      // 뿌연 후광과 무지갯빛 없이, 옅고 또렷한 흰 선으로만 둡니다.
      neonSmall(g, 200, 214, 2.1, M, { a: 0.045, glow: 0, px: K, ink: CARD_INK });
      // 머리
      g.textBaseline = 'middle';
      neonSmall(g, 46, 47, 0.24, M, { glow: 1.4, px: K, ink: CARD_INK });
      g.textAlign = 'left';
      g.fillStyle = C(CARD_INK, 0.25);
      g.font = `800 17px ${FONT}`;
      spaced(g, 3);
      g.fillText('PARALLAX', 66, 48);
      g.textAlign = 'right';
      g.fillStyle = C('#b9b9bf', 0.5);
      g.font = `700 13px ${FONT}`;
      spaced(g, 1.5);
      g.fillText('WELCOME CREDIT', TW - 32, 48);
      spaced(g, 0);
      // $5: 크롬
      g.textAlign = 'center';
      g.textBaseline = 'alphabetic';
      g.font = `800 172px ${FONT}`;
      if (!M) {
        g.save();
        g.shadowColor = 'rgba(0,0,0,0.6)';
        g.shadowBlur = 18;
        g.shadowOffsetY = 7;
        // 카드 위 크롬은 빛 번짐 기준 아래의 밝기로(넘으면 $5 둘레가 뿌옇게 번짐)
        g.fillStyle = chrome(g, 156, 284, 0.86);
        g.fillText('$5', TW / 2, 282);
        g.restore();
        g.lineWidth = 1;
        g.strokeStyle = 'rgba(255,255,255,0.4)';
        g.strokeText('$5', TW / 2, 282);
      } else {
        g.fillStyle = C('', 0.35);
        g.fillText('$5', TW / 2, 282);
      }
      // 설명
      g.textBaseline = 'middle';
      g.fillStyle = C(CARD_INK, 0);
      g.font = `800 30px ${FONT}`;
      g.fillText('가입 선물 크레딧', TW / 2, 334);
      g.fillStyle = C('rgba(226,226,232,0.92)', 0);
      g.font = `600 19px ${FONT}`;
      g.fillText('계정 하나로 Parallax 모든 서비스에서 사용', TW / 2, 370);
      // 가입 버튼: 사이트의 흰 버튼과 같은 결
      rr(g, BTN.x, BTN.y, BTN.w, BTN.h, BTN.h / 2);
      if (!M) {
        const bt = g.createLinearGradient(0, BTN.y, 0, BTN.y + BTN.h);
        bt.addColorStop(0, '#ececf0');
        bt.addColorStop(1, '#cfcfd5');
        g.fillStyle = bt;
        g.fill();
        g.fillStyle = '#0b0b0d';
        g.font = `800 22px ${FONT}`;
        g.fillText('무료 가입하기  →', TW / 2, BTN.y + BTN.h / 2 + 1);
      } else {
        g.fillStyle = '#000';
        g.fill();
      }
      g.font = `600 13px ${FONT}`;
      g.fillStyle = C('rgba(214,214,220,0.6)', 0.3);
      spaced(g, 1.5);
      g.textAlign = 'left';
      g.fillText('parallax.kr', 34, TH - 40);
      g.textAlign = 'right';
      g.fillText('FIRST LIGHT', TW - 32, TH - 40);
      spaced(g, 0);
    },
    0.05
  );
}

// 뒷면 세 장: 인류가 처음으로 시차를 잰 세 별(1838~1840년). 장마다 그림이 다릅니다.
//   01 61 CYGNI  — 궤도: 지구 궤도 양 끝(두 고리)에서 별(꼭짓점)을 바라보는 연주시차 그림
//   02 α CENTAURI — 빛살: 가장 가까운 별에서 사방으로 뻗는 빛
//   03 VEGA       — 성도: 망점 하늘 위에 거문고자리 별을 이은 별자리
export const VIEWS = [
  { no: '01', star: '61 CYGNI', name: 'ORBIT · 궤도', coord: 'RA 21h 06m · DEC +38° 44′', p: '0.286″' },
  { no: '02', star: 'α CENTAURI', name: 'BURST · 빛살', coord: 'RA 14h 39m · DEC −60° 50′', p: '0.747″' },
  { no: '03', star: 'VEGA', name: 'LYRA · 성도', coord: 'RA 18h 36m · DEC +38° 47′', p: '0.130″' },
];

function sky(g, seed, n, M) {
  if (M) return;
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const b = r() ** 3;
    g.fillStyle = `rgba(255,255,255,${0.1 + 0.5 * b})`;
    g.beginPath();
    g.arc(24 + r() * (TW - 48), 24 + r() * (TH - 48), 0.4 + b * 1.1, 0, Math.PI * 2);
    g.fill();
  }
}

// 01 궤도
function backOrbit(g, C, M) {
  const A = [200, 146];
  const E = [200, 338]; // 궤도 중심(해)
  const L = [104, 338];
  const R = [296, 338];
  sky(g, 31, 70, M);
  // 비스듬히 누운 궤도면: 바깥으로 갈수록 옅어지는 동심 타원
  g.save();
  for (let k = 0; k < 6; k++) {
    const rx = 96 * (1 + k * 0.32);
    g.strokeStyle = C(`rgba(255,255,255,${k === 0 ? 0.55 : 0.24 - k * 0.03})`, k === 0 ? 0.5 : 0.35);
    g.lineWidth = k === 0 ? 1.3 : 1;
    if (k === 0) g.setLineDash([4, 5]);
    else g.setLineDash([]);
    g.beginPath();
    g.ellipse(E[0], E[1], rx, rx * 0.26, 0, 0, Math.PI * 2);
    g.stroke();
  }
  // 두 자리에서 별을 지나 먼 하늘까지 이어지는 시선
  g.setLineDash([3, 5]);
  g.strokeStyle = C('rgba(255,255,255,0.32)', 0.5);
  g.lineWidth = 1;
  for (const P of [L, R]) {
    const dx = A[0] - P[0];
    const dy = A[1] - P[1];
    const d = Math.hypot(dx, dy);
    g.beginPath();
    g.moveTo(A[0] + (dx / d) * 18, A[1] + (dy / d) * 18);
    g.lineTo(A[0] + (dx / d) * 110, A[1] + (dy / d) * 110);
    g.stroke();
  }
  g.restore();
  // 먼 하늘에 맺히는 두 겉보기 자리
  for (const P of [L, R]) {
    const dx = A[0] - P[0];
    const dy = A[1] - P[1];
    const d = Math.hypot(dx, dy);
    starDot(g, A[0] + (dx / d) * 110, A[1] + (dy / d) * 110, 1.6, 0.9, M);
  }
  starDot(g, E[0], E[1], 2.2, 0.85, M);
  neonMark(g, A, L, R, 270, M, { px: K, glow: 0.9, ink: CARD_INK });
}

// 02 빛살
function backBurst(g, C, M) {
  const A = [200, 186];
  const L = [112, 352];
  const R = [288, 352];
  // 꼭짓점 별에서 사방으로 뻗는 가는 빛살(길고 짧은 것이 번갈아)
  g.save();
  g.lineCap = 'round';
  const n = 120;
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2;
    const long = i % 4 === 0;
    const mid = i % 2 === 0;
    const r0 = 14;
    const r1 = long ? 330 : mid ? 210 : 140;
    const gr = g.createLinearGradient(A[0], A[1], A[0] + Math.cos(th) * r1, A[1] + Math.sin(th) * r1);
    const a = long ? 0.34 : mid ? 0.2 : 0.13;
    gr.addColorStop(0, M ? `rgba(255,255,255,0.6)` : `rgba(255,255,255,${a})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.strokeStyle = gr;
    g.lineWidth = long ? 1.2 : 0.8;
    g.beginPath();
    g.moveTo(A[0] + Math.cos(th) * r0, A[1] + Math.sin(th) * r0);
    g.lineTo(A[0] + Math.cos(th) * r1, A[1] + Math.sin(th) * r1);
    g.stroke();
  }
  // 별 둘레의 옅은 빛(빛살 안쪽이 검게 비어 보이지 않게)
  if (!M) {
    const core = g.createRadialGradient(A[0], A[1], 0, A[0], A[1], 70);
    core.addColorStop(0, 'rgba(255,255,255,0.16)');
    core.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = core;
    g.fillRect(A[0] - 70, A[1] - 70, 140, 140);
  }
  // 빛살을 끊는 두 겹의 고리
  for (const [rad, a] of [[64, 0.3], [124, 0.16]]) {
    g.strokeStyle = C(`rgba(255,255,255,${a})`, 0.4);
    g.lineWidth = 1;
    g.beginPath();
    g.arc(A[0], A[1], rad, 0, Math.PI * 2);
    g.stroke();
  }
  g.restore();
  neonMark(g, A, L, R, 254, M, { px: K, glow: 1.1, ink: CARD_INK });
}

// 03 성도
function backLyra(g, C, M) {
  const A = [200, 150]; // 직녀성(베가)
  const L = [124, 296];
  const R = [276, 296];
  // 망점 하늘: 별 자리 둘레가 짙고 가장자리로 갈수록 성기게
  // 망점은 가장자리에서 0으로 사라지게 해, 네모난 영역이 보이지 않습니다.
  const step = 13;
  for (let y = 40; y < TH - 140; y += step) {
    for (let x = 34 + (Math.round(y / step) % 2) * (step / 2); x < TW - 30; x += step) {
      const d = Math.hypot((x - 200) / 176, (y - 250) / 180);
      const f = Math.max(0, 1 - d);
      if (f <= 0.01) continue;
      g.fillStyle = M ? `rgba(255,255,255,${0.5 * f})` : `rgba(255,255,255,${0.08 + 0.22 * f})`;
      g.beginPath();
      g.arc(x, y, 0.45 + 1.1 * f, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 거문고자리: 베가 옆의 ε 쌍둥이 별, 고리 둘 아래로 이어지는 평행사변형
  const eps = [[256, 118], [266, 130]];
  const Q = [[150, 392], [262, 404]];
  g.save();
  g.strokeStyle = C('rgba(255,255,255,0.42)', 0.5);
  g.lineWidth = 1.1;
  g.setLineDash([]);
  g.beginPath();
  g.moveTo(L[0], L[1] + 13);
  g.lineTo(Q[0][0], Q[0][1]);
  g.lineTo(Q[1][0], Q[1][1]);
  g.lineTo(R[0], R[1] + 13);
  g.stroke();
  g.setLineDash([2, 4]);
  g.beginPath();
  g.moveTo(A[0] + 16, A[1] - 6);
  g.lineTo(eps[0][0], eps[0][1]);
  g.stroke();
  g.restore();
  for (const [x, y] of [...eps, ...Q]) starDot(g, x, y, 2, 0.95, M);
  // 별 이름(아주 작게)
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  g.fillStyle = C('rgba(214,214,220,0.55)', 0.3);
  g.font = `600 9.5px ${FONT}`;
  spaced(g, 1.2);
  g.fillText('ε LYR', eps[1][0] + 8, eps[1][1] + 4);
  g.fillText('γ', Q[1][0] + 7, Q[1][1] + 1);
  g.textAlign = 'right';
  g.fillText('β', Q[0][0] - 7, Q[0][1] + 1);
  spaced(g, 0);
  neonMark(g, A, L, R, 250, M, { px: K, glow: 0.9, ink: CARD_INK });
}

export function cardBackTextures(i) {
  const v = VIEWS[i];
  return pair(
    TW * K,
    TH * K,
    (g, C, M) => {
      g.scale(K, K);
      cardBase(g, M);
      [backOrbit, backBurst, backLyra][i](g, C, M);
      g.textBaseline = 'middle';
      g.textAlign = 'left';
      g.fillStyle = C('rgba(214,214,220,0.75)', 0.5);
      g.font = `700 13px ${FONT}`;
      spaced(g, 2);
      g.fillText(`시선 ${v.no}`, 36, 46);
      g.textAlign = 'right';
      g.fillText(v.star, TW - 34, 46);
      g.textAlign = 'center';
      g.fillStyle = C(CARD_INK, 0.25);
      g.font = `800 19px ${FONT}`;
      spaced(g, 7);
      g.fillText('PARALLAX', TW / 2 + 3.5, TH - 104);
      g.fillStyle = C('rgba(214,214,220,0.7)', 0.3);
      g.font = `600 12.5px ${FONT}`;
      spaced(g, 1.5);
      g.fillText(v.coord, TW / 2, TH - 72);
      g.fillText(`${v.name}  ·  시차 p = ${v.p}`, TW / 2, TH - 50);
      spaced(g, 0);
    },
    0.08
  );
}

export const ALL_TEXT =
  'PARALLAX WELCOME PACK CREDIT FIRST LIGHT 첫 관측 카드 3장 · 한 장을 고르세요 $5 가입 선물 크레딧 계정 하나로 모든 서비스에서 사용 무료 가입하기 → parallax.kr 시선 시차 p = 0123456789 RA DEC CYGNI CENTAURI VEGA ORBIT 궤도 BURST 빛살 LYRA 성도 ε LYR γ β α ·';

// ---------- 로고 판: 원본 아이콘 모양 + 흰 빛 마크 ----------
// 모양(비례)은 원본 그대로 두고, 마크는 어둠 속 네온처럼 또렷한 흰빛으로 그립니다.
export function iconMaps() {
  const N = 2048;
  const u = (v) => v * N;
  const ax = u(0.5);
  const ay = u(0.274);
  const rings = [[u(0.268), u(0.706)], [u(0.732), u(0.706)]];
  const ro = u(0.05);
  const rw = u(0.019);
  const shapes = (g, bar, ring, bead) => {
    g.lineCap = 'butt';
    g.lineWidth = u(0.031);
    g.strokeStyle = bar;
    for (const [x, y] of rings) {
      const dx = ax - x;
      const dy = ay - y;
      const d = Math.hypot(dx, dy);
      g.beginPath();
      g.moveTo(x + (dx / d) * (ro - rw * 0.5), y + (dy / d) * (ro - rw * 0.5));
      g.lineTo(ax, ay);
      g.stroke();
    }
    g.lineWidth = rw;
    g.strokeStyle = ring;
    for (const [x, y] of rings) {
      g.beginPath();
      g.arc(x, y, ro - rw / 2, 0, Math.PI * 2);
      g.stroke();
    }
    g.fillStyle = bead;
    g.beginPath();
    g.arc(ax, ay, ro, 0, Math.PI * 2); // 구슬 = 고리와 같은 크기의 원
    g.fill();
  };
  // 흰 빛 마크: 막대·고리·구슬이 모두 흰빛이고, 빛 테는 선 바로 둘레에만 좁게(뿌연 큰 후광 없음).
  const neon = (g) => {
    g.shadowColor = 'rgba(255,255,255,0.55)';
    g.shadowBlur = u(0.016);
    shapes(g, '#ffffff', '#ffffff', '#ffffff');
    g.shadowColor = 'rgba(255,255,255,0.8)';
    g.shadowBlur = u(0.006);
    shapes(g, '#ffffff', '#ffffff', '#ffffff');
    g.shadowBlur = 0;
    shapes(g, '#ffffff', '#ffffff', '#ffffff');
  };
  const map = canvasTex(N, N, (g) => {
    rr(g, 0, 0, N, N, u(0.2));
    const bg = g.createLinearGradient(0, 0, 0, N);
    bg.addColorStop(0, '#141415');
    bg.addColorStop(1, '#0a0a0b');
    g.fillStyle = bg;
    g.fill();
    g.save();
    g.clip();
    neon(g);
    g.restore();
    // 판 가장자리의 아주 가는 밝은 테
    rr(g, u(0.002), u(0.002), N - u(0.004), N - u(0.004), u(0.2));
    g.lineWidth = u(0.003);
    g.strokeStyle = 'rgba(255,255,255,0.14)';
    g.stroke();
  });
  // 스스로 내는 빛: 마크와 그 둘레의 좁은 빛 테만(판은 검게)
  const glow = canvasTex(N, N, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, N, N);
    neon(g);
  });
  // 거칠기(G)·금속성(B): 판은 은은한 반사, 빛 마크는 무광(반사 줄이 맺히지 않게)
  const orm = canvasTex(
    N,
    N,
    (g) => {
      g.fillStyle = 'rgb(0,150,30)';
      g.fillRect(0, 0, N, N);
      shapes(g, 'rgb(0,235,0)', 'rgb(0,235,0)', 'rgb(0,235,0)');
    },
    false
  );
  // 높이: 막대와 고리의 단면이 둥글게 솟도록 흐리게 그립니다.
  const bump = canvasTex(
    1024,
    1024,
    (g) => {
      g.fillStyle = '#000';
      g.fillRect(0, 0, 1024, 1024);
      g.scale(0.5, 0.5);
      if ('filter' in g) g.filter = 'blur(5px)';
      shapes(g, '#fff', '#fff', '#fff');
    },
    false
  );
  return { map, glow, orm, bump };
}
