import * as THREE from 'three';

export const CARD_W = 1.3;
export const CARD_H = 1.82;
const TW = 400;
const TH = 560;
const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';

// 보는 각도와 기울기에 따라 무지갯빛이 흐르는 홀로그램 포일 재질
// layer를 주면 카드 속 두 깊이에 같은 그림을 한 번 더 그려, 기울이면 층이 어긋나 보이는 '카드 속 시차'를 만듭니다.
export function holoMaterial(
  map,
  mask,
  { foil = 1, tint = '#ffc86b', side = THREE.FrontSide, sparkle = 1, layer = null, depths = [0.34, 0.17], alphas = [0.35, 0.6], glare = 1 } = {}
) {
  return new THREE.ShaderMaterial({
    transparent: true,
    side,
    uniforms: {
      map: { value: map },
      mask: { value: mask },
      uTime: { value: 0 },
      uTilt: { value: new THREE.Vector2() },
      uFoil: { value: foil },
      uTint: { value: new THREE.Color(tint) },
      uOpacity: { value: 1 },
      uGlow: { value: 0 },
      uSpark: { value: sparkle },
      uGlare: { value: glare },
      layer: { value: layer },
      uLayer: { value: layer ? 1 : 0 },
      uDepth: { value: new THREE.Vector2(...depths) },
      uAlpha: { value: new THREE.Vector2(...alphas) },
      uSize: { value: new THREE.Vector2(CARD_W, CARD_H) },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vViewO;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vViewO = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
        vN = normalize(mat3(modelMatrix) * normal);
        vV = normalize(cameraPosition - wp.xyz);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D map;
      uniform sampler2D mask;
      uniform float uTime;
      uniform vec2 uTilt;
      uniform float uFoil;
      uniform vec3 uTint;
      uniform float uOpacity;
      uniform float uGlow;
      uniform float uSpark;
      uniform float uGlare;
      uniform sampler2D layer;
      uniform float uLayer;
      uniform vec2 uDepth;
      uniform vec2 uAlpha;
      uniform vec2 uSize;
      varying vec2 vUv;
      varying vec3 vN;
      varying vec3 vV;
      varying vec3 vViewO;
      vec4 sunk(float d) {
        vec3 v = normalize(vViewO);
        vec2 uv = vUv - (v.xy / max(v.z, 0.35)) * d / uSize;
        vec4 c = texture2D(layer, uv);
        float inside = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
        return c * inside;
      }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      void main() {
        vec4 base = texture2D(map, vUv);
        if (base.a < 0.5) discard;
        float m = texture2D(mask, vUv).r;
        float facing = clamp(dot(normalize(vN), normalize(vV)), 0.0, 1.0);
        vec2 tilt = uTilt + (vV.xy - vN.xy) * 0.6;
        float h = vUv.x * 0.9 + vUv.y * 0.6 + tilt.x * 1.1 - tilt.y * 0.8 + (1.0 - facing) * 1.4 + uTime * 0.025;
        vec3 rainbow = 0.5 + 0.5 * cos(6.28318 * (h + vec3(0.0, 0.33, 0.67)));
        rainbow = mix(rainbow, uTint, 0.35);
        vec2 gp = vec2(0.5) + vec2(tilt.x, -tilt.y) * 0.9;
        float glare = smoothstep(0.6, 0.0, distance(vUv * vec2(1.0, 1.4), gp * vec2(1.0, 1.4)));
        vec2 cell = floor(vUv * vec2(90.0, 126.0));
        float sp = step(0.988, hash(cell)) * (0.5 + 0.5 * sin(uTime * 4.0 + hash(cell + 3.1) * 6.28 + tilt.x * 9.0));
        vec3 col = base.rgb;
        if (uLayer > 0.5) {
          // 깊은 층부터 겹칩니다. 정면에서는 한 그림으로 겹치고, 기울이면 메아리처럼 갈라집니다.
          // 바탕(반투명으로 그린 곳)에만 비치고, 글자·테두리처럼 겉면에 찍힌 곳은 가리지 않습니다.
          float open = 1.0 - smoothstep(0.88, 0.97, base.a);
          vec4 l1 = sunk(uDepth.x);
          vec4 l2 = sunk(uDepth.y);
          col = mix(col, l1.rgb, l1.a * uAlpha.x * open);
          col = mix(col, l2.rgb, l2.a * uAlpha.y * open);
        }
        float f = m * uFoil;
        col = mix(col, col * 0.7 + rainbow * col * 1.6 + rainbow * 0.05, f * 0.45);
        col += glare * (0.03 + 0.07 * f) * uGlare + sp * (f * 0.7 + 0.35) * uSpark;
        col += uTint * uGlow * 0.35;
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
function maskTex(w, h, draw) {
  const t = canvasTex(w, h, (g) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    draw(g, w, h);
  });
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function rr(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function hexA(hex, a) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function wrap(g, text, maxW) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    const test = line ? line + ' ' + word : word;
    if (g.measureText(test).width > maxW && line) {
      lines.push(line);
      line = word;
    } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}

function fitFont(g, text, weight, size, maxW, min = 20) {
  g.font = `${weight} ${size}px ${FONT}`;
  while (g.measureText(text).width > maxW && size > min) {
    size -= 1;
    g.font = `${weight} ${size}px ${FONT}`;
  }
}


function mixHex(a, b, k) {
  const x = parseInt(a.slice(1), 16);
  const y = parseInt(b.slice(1), 16);
  const ch = (s) => Math.round(((x >> s) & 255) * (1 - k) + ((y >> s) & 255) * k);
  return '#' + ((1 << 24) | (ch(16) << 16) | (ch(8) << 8) | ch(0)).toString(16).slice(1);
}

// ---------- 가입 선물 카드 ----------
// 색만 살짝 다른 세 장: 금 · 장밋빛 · 얼음빛
export const TINTS = {
  gold: { name: 'GOLD', accent: '#ffc86b', light: '#ffe8bd', deep: '#3d2b0e' },
  rose: { name: 'ROSE', accent: '#ffa3b5', light: '#ffdbe2', deep: '#3e1522' },
  ice: { name: 'ICE', accent: '#9fc5ff', light: '#dde9ff', deep: '#11243f' },
};

// 카드 결 시안: metal(어두운 금속판) · pearl(밝은 진주빛) · holo(카드 전체 홀로그램)
export const CARD_STYLE = (() => {
  const v = new URLSearchParams(location.search).get('card');
  return v === 'pearl' || v === 'holo' ? v : 'metal';
})();

// 캔버스에 쓰는 글자(글꼴을 미리 받아 둘 때 씁니다)
export const CARD_TEXT =
  'PARALLAXWELCOMECREDITPACKGOLDROSEICEEDITION$5 가입 선물 크레딧 계정 하나로 Parallax 모든 서비스에서 사용 무료 가입하기 → parallax.kr 카드 세 장 중 한 장만 고르세요';

function pal(tint) {
  const t = TINTS[tint];
  if (CARD_STYLE === 'pearl') {
    return {
      ...t,
      bg: [mixHex('#d8d1c6', t.accent, 0.26), '#d3cec6', mixHex('#c9c1b6', t.accent, 0.38)],
      frame: hexA(t.deep, 0.55),
      text: '#1c1915',
      sub: 'rgba(40,34,28,0.62)',
      hi: mixHex(t.deep, t.accent, 0.25),
      num: [mixHex(t.deep, '#000000', 0.1), mixHex(t.deep, t.accent, 0.55), t.deep],
      numEdge: 'rgba(255,255,255,0.7)',
      btn: [t.deep, mixHex(t.deep, '#000000', 0.35)],
      btnInk: t.light,
      foil: 0.75,
    };
  }
  const holo = CARD_STYLE === 'holo';
  return {
    ...t,
    bg: holo
      ? ['#15141c', '#08080c', '#121019']
      : [mixHex(t.deep, '#000000', 0.05), '#0c0d11', mixHex(t.deep, '#000000', 0.45)],
    frame: hexA(t.accent, 0.55),
    text: '#f1ece2',
    sub: 'rgba(222,216,204,0.7)',
    hi: t.accent,
    num: [t.light, t.accent, mixHex(t.accent, '#000000', 0.42), t.light],
    numEdge: 'rgba(255,255,255,0.35)',
    btn: [t.light, t.accent],
    btnInk: mixHex(t.deep, '#000000', 0.3),
    foil: holo ? 2 : 1.25,
  };
}

// Parallax 표시: 공식 마크처럼 꼭짓점은 속이 찬 원, 아래 둘은 속이 빈 고리, 두 선은 고리 가장자리에서 꼭짓점으로 모입니다.
function mark(g, cx, cy, s, color, { glow = 0, lw = 4 } = {}) {
  const A = [cx, cy - 40 * s];
  const pts = [A, [cx - 40 * s, cy + 40 * s], [cx + 40 * s, cy + 40 * s]];
  const ringR = 8.5 * s; // 고리 선의 가운데 반지름
  if (glow) {
    // 빛나는 점은 꼭짓점 하나뿐입니다. 고리에는 아주 옅은 빛만 둡니다.
    pts.forEach(([x, y], i) => {
      const R = (i ? 26 : 46) * s;
      const k = i ? 0.25 : 1;
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, `rgba(255,236,200,${0.85 * glow * k})`);
      gr.addColorStop(0.3, `rgba(255,200,120,${0.35 * glow * k})`);
      gr.addColorStop(1, 'rgba(255,200,120,0)');
      g.fillStyle = gr;
      g.fillRect(x - R, y - R, R * 2, R * 2);
    });
  }
  g.strokeStyle = color;
  g.fillStyle = color;
  g.lineWidth = lw * s;
  g.lineCap = 'round';
  g.beginPath();
  for (const [x, y] of pts.slice(1)) {
    const dx = A[0] - x;
    const dy = A[1] - y;
    const d = Math.hypot(dx, dy);
    g.moveTo(x + (dx / d) * ringR, y + (dy / d) * ringR);
    g.lineTo(A[0], A[1]);
  }
  g.stroke();
  g.beginPath();
  g.arc(A[0], A[1], 11 * s, 0, Math.PI * 2);
  g.fill();
  for (const [x, y] of pts.slice(1)) {
    g.beginPath();
    g.arc(x, y, ringR, 0, Math.PI * 2);
    g.stroke();
  }
}

function spaced(g, px) {
  if ('letterSpacing' in g) g.letterSpacing = px + 'px';
}

const BTN = { x: 34, y: 410, w: TW - 68, h: 60 };

export function creditFront(tint) {
  const p = pal(tint);
  return canvasTex(TW, TH, (g) => {
    rr(g, 0, 0, TW, TH, 26);
    g.clip();
    const bg = g.createLinearGradient(0, 0, TW, TH);
    bg.addColorStop(0, p.bg[0]);
    bg.addColorStop(0.5, p.bg[1]);
    bg.addColorStop(1, p.bg[2]);
    // 바탕은 살짝 투명하게 칠해 둡니다(셰이더가 이곳에만 카드 속 층을 비춥니다).
    g.globalAlpha = 0.8;
    g.fillStyle = bg;
    g.fillRect(0, 0, TW, TH);
    mark(g, TW / 2, 214, 2.1, hexA(p.hi, 0.08), { lw: 3 });
    g.globalAlpha = 1;
    // 테두리
    g.strokeStyle = p.frame;
    g.lineWidth = 1.5;
    rr(g, 14, 14, TW - 28, TH - 28, 16);
    g.stroke();
    // 머리: 표시 + 이름 / 카드 이름
    mark(g, 46, 47, 0.24, p.hi, { lw: 6 });
    g.textBaseline = 'middle';
    g.textAlign = 'left';
    g.fillStyle = p.text;
    g.font = `800 17px ${FONT}`;
    spaced(g, 3);
    g.fillText('PARALLAX', 66, 48);
    g.textAlign = 'right';
    g.fillStyle = p.hi;
    g.font = `700 13px ${FONT}`;
    spaced(g, 1.5);
    g.fillText('WELCOME CREDIT', TW - 32, 48);
    spaced(g, 0);
    // $5: 금속을 찍어 낸 듯한 큰 숫자
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `800 172px ${FONT}`;
    const num = g.createLinearGradient(0, 150, 0, 282);
    p.num.forEach((c, i) => num.addColorStop(i / (p.num.length - 1), c));
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 16;
    g.shadowOffsetY = 6;
    g.fillStyle = num;
    g.fillText('$5', TW / 2, 282);
    g.shadowColor = 'transparent';
    g.lineWidth = 1;
    g.strokeStyle = p.numEdge;
    g.strokeText('$5', TW / 2, 282);
    g.restore();
    // 설명
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = p.text;
    g.font = `800 30px ${FONT}`;
    g.fillText('가입 선물 크레딧', TW / 2, 334);
    g.fillStyle = p.sub;
    g.font = `600 18px ${FONT}`;
    g.fillText('계정 하나로 Parallax 모든 서비스에서 사용', TW / 2, 370);
    // 카드에 붙은 가입 버튼
    const bt = g.createLinearGradient(BTN.x, 0, BTN.x + BTN.w, 0);
    bt.addColorStop(0, p.btn[0]);
    bt.addColorStop(1, p.btn[1]);
    g.save();
    g.shadowColor = 'rgba(0,0,0,0.35)';
    g.shadowBlur = 12;
    g.shadowOffsetY = 4;
    rr(g, BTN.x, BTN.y, BTN.w, BTN.h, BTN.h / 2);
    g.fillStyle = bt;
    g.fill();
    g.restore();
    g.fillStyle = p.btnInk;
    g.font = `800 22px ${FONT}`;
    g.fillText('무료 가입하기  →', TW / 2, BTN.y + BTN.h / 2 + 1);
    // 바닥글
    g.font = `600 13px ${FONT}`;
    g.fillStyle = p.sub;
    spaced(g, 1.5);
    g.textAlign = 'left';
    g.fillText('parallax.kr', 34, TH - 40);
    g.textAlign = 'right';
    g.fillText(`${p.name} EDITION`, TW - 32, TH - 40);
    spaced(g, 0);
  });
}

export function creditMask(tint) {
  const p = pal(tint);
  return maskTex(TW, TH, (g) => {
    if (CARD_STYLE !== 'metal') {
      g.fillStyle = `rgba(255,255,255,${CARD_STYLE === 'holo' ? 0.55 : 0.3})`;
      g.fillRect(0, 0, TW, TH);
    }
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 2;
    rr(g, 14, 14, TW - 28, TH - 28, 16);
    g.stroke();
    mark(g, 46, 47, 0.24, '#fff', { lw: 6 });
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'alphabetic';
    g.font = `800 172px ${FONT}`;
    g.fillText('$5', TW / 2, 282);
    // 버튼은 글자가 잘 읽히도록 무지갯빛을 거의 빼 둡니다.
    rr(g, BTN.x, BTN.y, BTN.w, BTN.h, BTN.h / 2);
    g.fillStyle = `rgba(0,0,0,${p.foil > 1.5 ? 0.9 : 0.85})`;
    g.fill();
  });
}

export function cardBack(tint) {
  const p = pal(tint);
  return canvasTex(TW, TH, (g) => {
    rr(g, 0, 0, TW, TH, 26);
    g.clip();
    const bg = g.createLinearGradient(TW, 0, 0, TH);
    bg.addColorStop(0, p.bg[0]);
    bg.addColorStop(0.55, p.bg[1]);
    bg.addColorStop(1, p.bg[2]);
    g.globalAlpha = 0.8;
    g.fillStyle = bg;
    g.fillRect(0, 0, TW, TH);
    g.globalAlpha = 1;
    g.strokeStyle = p.frame;
    g.lineWidth = 1.5;
    rr(g, 14, 14, TW - 28, TH - 28, 16);
    g.stroke();
    g.strokeStyle = hexA(p.hi, 0.3);
    g.lineWidth = 1;
    rr(g, 21, 21, TW - 42, TH - 42, 11);
    g.stroke();
    mark(g, TW / 2, TH / 2 - 16, 1.25, p.hi, { glow: CARD_STYLE === 'pearl' ? 0 : 0.6, lw: 4 });
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = p.text;
    g.font = `800 18px ${FONT}`;
    spaced(g, 6);
    g.fillText('PARALLAX', TW / 2 + 3, TH - 86);
    g.fillStyle = p.hi;
    g.font = `700 14px ${FONT}`;
    spaced(g, 3);
    g.fillText('WELCOME CREDIT', TW / 2 + 1.5, TH - 58);
    spaced(g, 0);
  });
}

export function cardBackMask() {
  return maskTex(TW, TH, (g) => {
    g.fillStyle = `rgba(255,255,255,${CARD_STYLE === 'holo' ? 0.5 : 0.12})`;
    g.fillRect(0, 0, TW, TH);
    g.strokeStyle = 'rgba(255,255,255,0.6)';
    g.lineWidth = 2;
    rr(g, 14, 14, TW - 28, TH - 28, 16);
    g.stroke();
    mark(g, TW / 2, TH / 2 - 16, 1.25, '#fff', { lw: 4 });
  });
}

// 카드 속 층: 투명한 바탕에 표시만 그립니다. 정면에서는 겉면의 표시와 겹쳐 하나로 보이고,
// 카드를 기울이면 깊이가 다른 층이 어긋나며 같은 표시가 여러 개로 갈라져 보입니다(하나의 진실, 여러 개의 시선).
function layerTex(draw) {
  const t = canvasTex(TW, TH, (g) => {
    if ('filter' in g) g.filter = 'blur(1.2px)';
    draw(g);
  });
  t.premultiplyAlpha = false;
  return t;
}
export function creditLayer(tint) {
  const p = pal(tint);
  return layerTex((g) => mark(g, TW / 2, 214, 2.1, p.hi, { lw: 3 }));
}
export function backLayer(tint) {
  const p = pal(tint);
  return layerTex((g) => mark(g, TW / 2, TH / 2 - 16, 1.25, p.hi, { glow: CARD_STYLE === 'pearl' ? 0 : 0.6, lw: 4 }));
}

export function cardFoil(tint) {
  return pal(tint).foil;
}

// ---------- 포장 팩 ----------
const PKW = 512;
const PKH = 726;
export const PACK_TEAR_V = 1 - 68 / PKH; // 텍스처 기준 뜯는 선 높이

// 팩 앞면 설계(텍스처 픽셀 기준). 마크의 두 고리는 팩에 뚫린 창이라, 안에 든 카드가 비칩니다.
export const PACK_MARK = { ax: PKW / 2, ay: 186, ar: 30, cx: 122, cy: 382, hole: 46, rim: 9 };
const SERIAL = String(1000 + (Date.now() % 9000));

function silverGrad(g, x0, y0, x1, y1) {
  const gr = g.createLinearGradient(x0, y0, x1, y1);
  gr.addColorStop(0, '#e6e8ec');
  gr.addColorStop(0.45, '#8e9098');
  gr.addColorStop(0.7, '#d2d4da');
  gr.addColorStop(1, '#8d9098');
  return gr;
}

// 팩 마크: 꼭짓점 구슬 + 두 시선 막대 + 두 고리 테. holes면 고리 안쪽을 뚫습니다.
function packMark(g, fill, { holes = false, glow = false } = {}) {
  const M = PACK_MARK;
  const rings = [[M.ax - M.cx, M.cy], [M.ax + M.cx, M.cy]];
  if (glow) {
    // 꼭짓점에서 새어 나오는 흰 빛
    const gr = g.createRadialGradient(M.ax, M.ay, 0, M.ax, M.ay, 120);
    gr.addColorStop(0, 'rgba(255,255,255,0.5)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.14)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(M.ax - 120, M.ay - 120, 240, 240);
  }
  g.strokeStyle = fill;
  g.fillStyle = fill;
  g.lineCap = 'round';
  g.lineWidth = 11;
  g.beginPath();
  for (const [x, y] of rings) {
    const dx = M.ax - x;
    const dy = M.ay - y;
    const d = Math.hypot(dx, dy);
    const r0 = M.hole + M.rim / 2;
    g.moveTo(x + (dx / d) * r0, y + (dy / d) * r0);
    g.lineTo(M.ax - (dx / d) * M.ar * 0.6, M.ay - (dy / d) * M.ar * 0.6);
  }
  g.stroke();
  g.lineWidth = M.rim;
  for (const [x, y] of rings) {
    g.beginPath();
    g.arc(x, y, M.hole + M.rim / 2, 0, Math.PI * 2);
    g.stroke();
  }
  g.beginPath();
  g.arc(M.ax, M.ay, M.ar, 0, Math.PI * 2);
  g.fill();
  if (holes) {
    g.save();
    g.globalCompositeOperation = 'destination-out';
    for (const [x, y] of rings) {
      g.beginPath();
      g.arc(x, y, M.hole, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
}

// 팩 그림: 관측소의 밤하늘. 두 고리(궤도 양 끝의 지구)를 지나는 궤도 타원과, 꼭짓점의 별에서 뻗는 회절 빛살.
// 빛살·궤도·이름은 홀로그램 포일이라 기울이면 무지갯빛이 흐릅니다.
function packRays(g, alpha, n = 28) {
  const M = PACK_MARK;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + 0.07;
    const w = i % 2 ? 0.012 : 0.026;
    g.beginPath();
    g.moveTo(M.ax, M.ay);
    g.arc(M.ax, M.ay, 900, a - w, a + w);
    g.closePath();
    const gr = g.createRadialGradient(M.ax, M.ay, 0, M.ax, M.ay, 620);
    gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fill();
  }
}
function packOrbit(g, stroke, width) {
  const M = PACK_MARK;
  g.save();
  g.strokeStyle = stroke;
  g.lineWidth = width;
  g.beginPath();
  g.ellipse(M.ax, M.cy, M.cx, 30, 0, 0, Math.PI * 2);
  g.stroke();
  g.lineWidth = width * 0.6;
  g.globalAlpha = 0.55;
  g.beginPath();
  g.ellipse(M.ax, M.cy + 4, M.cx + 86, 64, -0.05, 0, Math.PI * 2);
  g.stroke();
  g.globalAlpha = 0.3;
  g.beginPath();
  g.ellipse(M.ax, M.cy + 8, M.cx + 170, 104, -0.08, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}
function packSpikes(g, alpha) {
  const M = PACK_MARK;
  const spike = (dx, dy, len, w) => {
    const gr = g.createLinearGradient(M.ax, M.ay, M.ax + dx * len, M.ay + dy * len);
    gr.addColorStop(0, `rgba(255,255,255,${alpha})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(M.ax - dy * w, M.ay + dx * w);
    g.lineTo(M.ax + dx * len, M.ay + dy * len);
    g.lineTo(M.ax + dy * w, M.ay - dx * w);
    g.closePath();
    g.fill();
  };
  for (const [dx, dy, len] of [[0, -1, 170], [0, 1, 300], [-1, 0, 250], [1, 0, 250]]) spike(dx, dy, len, 4.5);
  const d = Math.SQRT1_2;
  for (const [dx, dy] of [[d, d], [-d, d], [d, -d], [-d, -d]]) spike(dx, dy, 90, 2.2);
}

export function packFront() {
  return canvasTex(PKW, PKH, (g) => {
    const M = PACK_MARK;
    // 밤하늘: 위가 깊고 꼭짓점 별 둘레가 살짝 밝은 중성 먹색
    const bg = g.createLinearGradient(0, 0, 0, PKH);
    bg.addColorStop(0, '#070708');
    bg.addColorStop(0.5, '#0d0d10');
    bg.addColorStop(1, '#060607');
    g.fillStyle = bg;
    g.fillRect(0, 0, PKW, PKH);
    const neb = g.createRadialGradient(M.ax, M.ay + 40, 0, M.ax, M.ay + 60, 330);
    neb.addColorStop(0, 'rgba(210,212,220,0.2)');
    neb.addColorStop(0.4, 'rgba(160,162,172,0.07)');
    neb.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = neb;
    g.fillRect(0, 0, PKW, PKH);
    // 별(같은 팩은 늘 같은 하늘)
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * PKW;
      const y = 40 + rnd() * (PKH - 80);
      const b = rnd() ** 3;
      g.fillStyle = `rgba(255,255,255,${(0.18 + b * 0.7).toFixed(2)})`;
      g.beginPath();
      g.arc(x, y, 0.5 + b * 1.4, 0, Math.PI * 2);
      g.fill();
    }
    packRays(g, 0.07);
    packOrbit(g, 'rgba(225,228,236,0.5)', 2);
    // 위아래 이음매: 눌러 붙인 금속 띠
    for (const y0 of [0, PKH - 34]) {
      const band = g.createLinearGradient(0, y0, 0, y0 + 34);
      band.addColorStop(0, '#2c2c31');
      band.addColorStop(0.5, '#45464d');
      band.addColorStop(1, '#232327');
      g.fillStyle = band;
      g.fillRect(0, y0, PKW, 34);
    }
    // 뜯는 자리: 고운 구멍줄과 양쪽 끝의 V자 홈
    g.fillStyle = 'rgba(255,255,255,0.4)';
    for (let x = 22; x < PKW - 18; x += 9) {
      g.beginPath();
      g.arc(x, 68, 1.3, 0, Math.PI * 2);
      g.fill();
    }
    g.save();
    g.globalCompositeOperation = 'destination-out';
    for (const [x, d] of [[0, 1], [PKW, -1]]) {
      g.beginPath();
      g.moveTo(x, 60);
      g.lineTo(x + d * 11, 68);
      g.lineTo(x, 76);
      g.fill();
    }
    g.restore();
    // 마크(속 빈 은빛 고리)와 별의 회절 빛살
    packMark(g, silverGrad(g, M.ax - 180, 120, M.ax + 180, 460), { holes: false, glow: true });
    g.save();
    g.globalCompositeOperation = 'source-over';
    for (const x of [M.ax - M.cx, M.ax + M.cx]) {
      g.fillStyle = '#0b0b0d';
      g.beginPath();
      g.arc(x, M.cy, M.hole, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    packSpikes(g, 0.85);
    const core = g.createRadialGradient(M.ax - 6, M.ay - 8, 0, M.ax, M.ay, M.ar);
    core.addColorStop(0, '#ffffff');
    core.addColorStop(0.55, '#eef0f4');
    core.addColorStop(1, '#a9acb4');
    g.fillStyle = core;
    g.beginPath();
    g.arc(M.ax, M.ay, M.ar, 0, Math.PI * 2);
    g.fill();
    // 모서리 표시
    g.textBaseline = 'middle';
    g.font = `700 12px ${FONT}`;
    spaced(g, 3);
    g.textAlign = 'left';
    g.fillStyle = 'rgba(255,255,255,0.7)';
    g.fillText('OBSERVATORY', 26, 104);
    g.textAlign = 'right';
    g.fillText('3 CARDS', PKW - 22, 104);
    // 이름: 크게 찍어 누른 은박
    g.textAlign = 'center';
    g.font = `900 64px ${FONT}`;
    spaced(g, 10);
    g.fillStyle = 'rgba(0,0,0,0.8)';
    g.fillText('PARALLAX', PKW / 2 + 8, 552);
    g.fillStyle = 'rgba(255,255,255,0.55)';
    g.fillText('PARALLAX', PKW / 2 + 5, 547.5);
    g.fillStyle = silverGrad(g, 90, 520, 420, 575);
    g.fillText('PARALLAX', PKW / 2 + 5, 549);
    g.font = `800 15px ${FONT}`;
    spaced(g, 7);
    g.fillStyle = 'rgba(240,242,246,0.86)';
    g.fillText('WELCOME PACK', PKW / 2 + 3.5, 598);
    g.font = `600 11px ${FONT}`;
    spaced(g, 3);
    g.fillStyle = 'rgba(255,255,255,0.4)';
    g.fillText(`NO. ${SERIAL}  ·  $5 CREDIT INSIDE  ·  2026`, PKW / 2 + 1.5, 656);
    spaced(g, 0);
    // 테두리
    g.strokeStyle = 'rgba(255,255,255,0.16)';
    g.lineWidth = 1.2;
    rr(g, 14, 84, PKW - 28, PKH - 126, 16);
    g.stroke();
  });
}

export function packMask() {
  return maskTex(PKW, PKH, (g) => {
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, PKW, PKH);
    packRays(g, 0.55);
    packOrbit(g, 'rgba(255,255,255,0.8)', 5);
    packSpikes(g, 0.7);
    packMark(g, 'rgba(255,255,255,0.45)');
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `900 64px ${FONT}`;
    spaced(g, 10);
    g.fillText('PARALLAX', PKW / 2 + 5, 549);
    spaced(g, 0);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    for (const y0 of [0, PKH - 34]) g.fillRect(0, y0, PKW, 34);
  });
}

// 글꼴이 글자 범위별로 나뉘어 있어서, 캔버스에 쓸 글자를 넘겨 미리 받아 둡니다.
export async function fontsReady(text) {
  try {
    await Promise.all([800, 700, 600, 500].map((w) => document.fonts.load(`${w} 40px ${FONT}`, text)));
  } catch {
    /* 글꼴을 못 불러와도 기본 글꼴로 그립니다. */
  }
}
