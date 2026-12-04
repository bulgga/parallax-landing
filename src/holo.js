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
  { foil = 1, tint = '#ffc86b', side = THREE.FrontSide, sparkle = 1, layer = null, depths = [0.34, 0.17], alphas = [0.35, 0.6] } = {}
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
        col += glare * (0.03 + 0.07 * f) + sp * f * 0.7 * uSpark;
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
  'PARALLAXWELCOMECREDITPACKGOLDROSEICEEDITION$5 가입 선물 크레딧 계정 하나로 Parallax의 모든 AI 서비스에 무료 가입하기 → parallax.kr 카드 세 장 중 한 장만 고르세요';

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

// Parallax 표시: 꼭짓점 하나와 아래 두 점을 잇는 두 선, 세 점은 모두 속이 찬 원
function mark(g, cx, cy, s, color, { glow = 0, lw = 4 } = {}) {
  const A = [cx, cy - 40 * s];
  const pts = [A, [cx - 40 * s, cy + 40 * s], [cx + 40 * s, cy + 40 * s]];
  if (glow) {
    pts.forEach(([x, y], i) => {
      const R = (i ? 34 : 46) * s;
      const gr = g.createRadialGradient(x, y, 0, x, y, R);
      gr.addColorStop(0, `rgba(255,236,200,${0.85 * glow})`);
      gr.addColorStop(0.3, `rgba(255,200,120,${0.35 * glow})`);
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
  g.moveTo(pts[1][0], pts[1][1]);
  g.lineTo(A[0], A[1]);
  g.lineTo(pts[2][0], pts[2][1]);
  g.stroke();
  pts.forEach(([x, y]) => {
    g.beginPath();
    g.arc(x, y, 10 * s, 0, Math.PI * 2);
    g.fill();
  });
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
    mark(g, TW / 2, 214, 2.1, hexA(p.hi, 0.16), { lw: 3 });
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
    g.font = `800 15px ${FONT}`;
    spaced(g, 3);
    g.fillText('PARALLAX', 66, 48);
    g.textAlign = 'right';
    g.fillStyle = p.hi;
    g.font = `700 11px ${FONT}`;
    spaced(g, 2.5);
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
    g.font = `500 15px ${FONT}`;
    g.fillText('계정 하나로 Parallax의 모든 AI 서비스에', TW / 2, 370);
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
    g.font = `600 11px ${FONT}`;
    g.fillStyle = p.sub;
    spaced(g, 2);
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
    g.font = `700 11px ${FONT}`;
    spaced(g, 3);
    g.fillText('WELCOME CREDIT', TW / 2 + 1.5, TH - 60);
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

export function packFront() {
  return canvasTex(PKW, PKH, (g) => {
    const bg = g.createLinearGradient(0, 0, PKW, PKH);
    bg.addColorStop(0, '#2b2316');
    bg.addColorStop(0.4, '#111117');
    bg.addColorStop(0.75, '#0c0d12');
    bg.addColorStop(1, '#221c12');
    g.fillStyle = bg;
    g.fillRect(0, 0, PKW, PKH);
    // 위아래 주름
    g.strokeStyle = 'rgba(255,214,150,0.3)';
    for (const y0 of [0, PKH - 30]) {
      for (let x = 0; x < PKW; x += 7) {
        g.beginPath();
        g.moveTo(x, y0);
        g.lineTo(x, y0 + 30);
        g.stroke();
      }
    }
    // 뜯는 선
    g.setLineDash([10, 8]);
    g.strokeStyle = 'rgba(255,214,150,0.75)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(16, 68);
    g.lineTo(PKW - 16, 68);
    g.stroke();
    g.setLineDash([]);
    g.textBaseline = 'middle';
    // 가운데 표시와 장식
    const cy = 280;
    const halo = g.createRadialGradient(PKW / 2, cy, 0, PKW / 2, cy, 230);
    halo.addColorStop(0, 'rgba(255,200,107,0.16)');
    halo.addColorStop(1, 'rgba(255,200,107,0)');
    g.fillStyle = halo;
    g.fillRect(0, 0, PKW, PKH);
    mark(g, PKW / 2, cy, 1.7, '#dcc08a', { glow: 0.45, lw: 3.4 });
    g.textAlign = 'center';
    g.fillStyle = '#d6cdbb';
    g.font = `800 46px ${FONT}`;
    spaced(g, 12);
    g.fillText('PARALLAX', PKW / 2 + 6, 478);
    g.fillStyle = 'rgba(255,214,150,0.9)';
    g.font = `700 16px ${FONT}`;
    spaced(g, 6);
    g.fillText('WELCOME PACK', PKW / 2 + 3, 522);
    spaced(g, 0);
    // 안에 든 카드 세 장의 색
    ['rose', 'gold', 'ice'].forEach((k, i) => {
      g.fillStyle = TINTS[k].accent;
      g.beginPath();
      g.arc(PKW / 2 + (i - 1) * 24, 580, 5, 0, Math.PI * 2);
      g.fill();
    });
    g.strokeStyle = 'rgba(255,214,150,0.45)';
    g.lineWidth = 1.5;
    rr(g, 16, 86, PKW - 32, PKH - 130, 18);
    g.stroke();
  });
}

export function packMask() {
  return maskTex(PKW, PKH, (g) => {
    g.fillStyle = 'rgba(255,255,255,0.1)';
    g.fillRect(0, 0, PKW, PKH);
    g.strokeStyle = '#fff';
    g.lineWidth = 4;
    rr(g, 16, 86, PKW - 32, PKH - 130, 18);
    g.stroke();
    mark(g, PKW / 2, 280, 1.7, 'rgba(255,255,255,0.6)', { lw: 3.4 });
    g.fillStyle = 'rgba(255,255,255,0.35)';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `800 46px ${FONT}`;
    spaced(g, 12);
    g.fillText('PARALLAX', PKW / 2 + 6, 478);
    spaced(g, 0);
    for (const y0 of [0, PKH - 30]) g.fillRect(0, y0, PKW, 30);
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
