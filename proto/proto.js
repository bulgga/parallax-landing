import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { holoMaterial, CARD_W, CARD_H } from '../src/holo.js';
import { glowSprite, beam, setBeam, clamp, damp } from '../src/util.js';
import { studioEnvironment } from '../src/look.js';
import { createStars } from '../src/stars.js';
import { packTextures, cardFrontTextures, cardBackTextures, iconMaps, ALL_TEXT, PACK_W, PACK_H } from '../src/art.js';

// 시안 페이지: 사이트 코드는 건드리지 않고, 같은 재질·조명·별밭 위에서 새 팩·카드·로고만 따로 보여 줍니다.
const canvas = document.getElementById('scene');
const hint = document.getElementById('hint');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#040405');
scene.environment = studioEnvironment(renderer);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const stars = createStars();
scene.add(stars.group);
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.9));
composer.addPass(new OutputPass());

const TAN = Math.tan(THREE.MathUtils.degToRad(22.5));
let viewH = 8;
function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / h;
  // 카드 세 장이 가로로 다 들어오도록 거리를 맞춥니다.
  camera.position.set(0, 0, Math.max(9.5, 8.4 / 2 / (TAN * camera.aspect)));
  camera.updateProjectionMatrix();
  viewH = 2 * camera.position.z * TAN;
}
addEventListener('resize', resize);
resize();

const pointer = new THREE.Vector2();
const ndc = new THREE.Vector2(9, 9);
const raycaster = new THREE.Raycaster();
addEventListener('pointermove', (e) => {
  ndc.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  pointer.copy(ndc);
});

const Sp = (x = 0) => ({ x, v: 0 });
function spring(s, target, k, c, dt) {
  const h = dt / 3;
  for (let i = 0; i < 3; i++) {
    s.v += (k * (target - s.x) - c * s.v) * h;
    s.x += s.v * h;
  }
}
const easeIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);

// =====================================================================
// 카드팩
// =====================================================================
const PH = 3.4;
const PW = PH * (PACK_W / PACK_H);
const TEAR_Y = PH / 2 - 0.058 * PH;
const CRIMP = 0.042 * PH;
const PACK_SCALE = 1.5;

function bulge(x, y) {
  const nx = x / (PW / 2);
  const edge = 1 - THREE.MathUtils.smoothstep(Math.abs(y), PH / 2 - 0.34, PH / 2 - 0.12);
  return 0.012 + 0.16 * Math.sqrt(Math.max(0, 1 - nx ** 6)) * edge;
}
function pillow(y0, y1, front, center) {
  const g = new THREE.PlaneGeometry(PW, y1 - y0, 160, Math.max(2, Math.round((y1 - y0) * 22)));
  g.translate(0, (y0 + y1) / 2, 0);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const band = THREE.MathUtils.smoothstep(Math.abs(y), PH / 2 - CRIMP - 0.02, PH / 2 - CRIMP + 0.02);
    const ridge = band * 0.011 * (0.5 + 0.5 * Math.cos((x / 0.055) * Math.PI * 2));
    pos.setZ(i, bulge(x, y) * (1 - band * 0.7) + ridge);
    uv.setXY(i, x / PW + 0.5, (y + PH / 2) / PH);
  }
  g.computeVertexNormals();
  if (!front) g.rotateY(Math.PI);
  g.translate(0, -center, 0);
  return g;
}

const packScene = new THREE.Group();
scene.add(packScene);
const pack = new THREE.Group();
const lower = new THREE.Group();
const strip = new THREE.Group();
const lowerCenter = (TEAR_Y - PH / 2) / 2;
const stripCenter = (TEAR_Y + PH / 2) / 2;
packScene.add(pack);
let packMat = null;
let stripMat = null;
let lowerFront = null;
const tearLine = beam(0.012, '#ffffff', 1);
const tearGlow = beam(0.07, '#ffffff', 0.35);
pack.add(tearLine, tearGlow);
const backGlow = glowSprite('#d9dbe2', 6.5, 0);
backGlow.renderOrder = -5;
packScene.add(backGlow);

// 카드
const THICK = 0.024;
const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
const edgeGeo = (() => {
  const sh = new THREE.Shape();
  const w = CARD_W / 2;
  const h = CARD_H / 2;
  const r = (26 / 400) * CARD_W;
  sh.moveTo(-w + r, -h);
  sh.lineTo(w - r, -h);
  sh.quadraticCurveTo(w, -h, w, -h + r);
  sh.lineTo(w, h - r);
  sh.quadraticCurveTo(w, h, w - r, h);
  sh.lineTo(-w + r, h);
  sh.quadraticCurveTo(-w, h, -w, h - r);
  sh.lineTo(-w, -h + r);
  sh.quadraticCurveTo(-w, -h, -w + r, -h);
  const g = new THREE.ExtrudeGeometry(sh, { depth: THICK, bevelEnabled: false, curveSegments: 6 });
  g.translate(0, 0, -THICK / 2);
  return g;
})();
// 뒤집힐 때 카드를 한 번 훑는 흰 빛 띠: 가장자리에서 무지개로 갈라집니다.
function sheenMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uK: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uK; varying vec2 vUv;
      float rrect(vec2 p, vec2 b, float r){ vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
      float band(float x, float c, float w){ float d = (x - c) / w; return exp(-d * d); }
      void main(){
        vec2 p = (vUv - 0.5) * vec2(${CARD_W.toFixed(3)}, ${CARD_H.toFixed(3)});
        float inside = 1.0 - smoothstep(-0.006, 0.0, rrect(p, vec2(${(CARD_W / 2).toFixed(3)}, ${(CARD_H / 2).toFixed(3)}), ${((26 / 400) * CARD_W).toFixed(4)}));
        float x = vUv.x + (vUv.y - 0.5) * 0.5;
        float c = mix(-0.55, 1.55, uK);
        vec3 col = vec3(band(x, c - 0.04, 0.06), band(x, c, 0.06), band(x, c + 0.04, 0.06));
        col += vec3(band(x, c, 0.016)) * 0.5;
        gl_FragColor = vec4(col * 0.36 * sin(3.14159 * uK) * inside, 1.0);
      }`,
  });
}
const cards = [0, 1, 2].map((i) => {
  const g = new THREE.Group();
  g.visible = false;
  packScene.add(g);
  return {
    g, i, px: Sp(), py: Sp(), pz: Sp(), ry: Sp(Math.PI), rz: Sp(), sc: Sp(1),
    tiltX: 0, tiltY: 0, tx: 0, ty: 0, flipped: false, flipAt: 9, sheenT: 9, slot: new THREE.Vector3(), slotRz: 0,
  };
});
const SLOT_SC = 1.5;
cards.forEach((c) => {
  const k = c.i - 1;
  c.slot.set(k * 2.25, 0.15 - Math.abs(k) * 0.1, 0.25 - Math.abs(k) * 0.12);
  c.slotRz = -k * 0.06;
});

async function buildPack() {
  try {
    await Promise.all([800, 700, 600, 500].map((w) => document.fonts.load(`${w} 40px "Pretendard Variable"`, ALL_TEXT)));
  } catch {
    /* 기본 글꼴로 그립니다. */
  }
  const art = packTextures();
  const mk = () => {
    const m = holoMaterial(art.map, art.mask, { foil: 0.8, tint: '#e9ebf0', sparkle: 0.25 });
    m.uniforms.uSize.value.set(PW, PH);
    return m;
  };
  packMat = mk();
  stripMat = mk();
  lowerFront = new THREE.Mesh(pillow(-PH / 2, TEAR_Y, true, lowerCenter), packMat);
  lower.add(lowerFront, new THREE.Mesh(pillow(-PH / 2, TEAR_Y, false, lowerCenter), packMat));
  strip.add(
    new THREE.Mesh(pillow(TEAR_Y, PH / 2, true, stripCenter), stripMat),
    new THREE.Mesh(pillow(TEAR_Y, PH / 2, false, stripCenter), stripMat)
  );
  const front = cardFrontTextures();
  cards.forEach((c) => {
    const back = cardBackTextures(c.i);
    c.mat = holoMaterial(front.map, front.mask, { foil: 1.0, tint: '#ffffff', sparkle: 0 });
    c.backMat = holoMaterial(back.map, back.mask, { foil: 0.9, tint: '#ffffff', sparkle: 0 });
    c.front = new THREE.Mesh(cardGeo, c.mat);
    c.front.position.z = THICK / 2 + 0.002;
    c.back = new THREE.Mesh(cardGeo, c.backMat);
    c.back.rotation.y = Math.PI;
    c.back.position.z = -THICK / 2 - 0.002;
    c.front.userData.card = c.back.userData.card = c;
    c.sheen = new THREE.Mesh(cardGeo, sheenMaterial());
    c.sheen.position.z = THICK / 2 + 0.006;
    c.sheen.visible = false;
    const edge = new THREE.Mesh(edgeGeo, [
      new THREE.MeshBasicMaterial({ color: '#07070a' }),
      new THREE.MeshStandardMaterial({ color: '#c9c9cf', metalness: 1, roughness: 0.3 }),
    ]);
    c.g.add(edge, c.front, c.back, c.sheen);
  });
  resetPack();
}

let state = 'loading';
let T = 0; // 지금 상태에서 흐른 시간
let tear = 0;
let appear = 0;
let chosen = null;
let hovered = null;
let packHover = false;
let packTiltX = 0;
let packTiltY = 0;
let glintAt = 1.2;
const stripV = new THREE.Vector3();
const stripW = new THREE.Vector3();
const HINTS = {
  sealed: '팩을 눌러 여세요',
  tear: '',
  rise: '',
  choose: '세 장 중 한 장을 고르세요',
  pick: '',
  all: '어느 시선으로 골라도, <b>진실은 하나</b>입니다.',
};
function setState(s) {
  state = s;
  T = 0;
  hint.innerHTML = HINTS[s] || '';
  hint.style.opacity = HINTS[s] ? 1 : 0;
}
function resetPack() {
  pack.add(lower, strip);
  lower.position.set(0, lowerCenter, 0);
  lower.rotation.set(0, 0, 0);
  strip.position.set(0, stripCenter, 0);
  strip.rotation.set(0, 0, 0);
  strip.scale.setScalar(1);
  pack.position.set(0, 0, 0);
  pack.rotation.set(0, 0, 0);
  pack.visible = true;
  packMat.uniforms.uOpacity.value = stripMat.uniforms.uOpacity.value = 1;
  tear = 0;
  appear = 0;
  chosen = null;
  hovered = null;
  tearLine.visible = tearGlow.visible = false;
  cards.forEach((c) => {
    c.g.visible = false;
    c.flipped = false;
    c.flipAt = 9;
    c.sheenT = 9;
    c.sheen.visible = false;
  });
  setState('sealed');
}
function openPack() {
  setState('rise');
  tearLine.visible = tearGlow.visible = false;
  packScene.attach(strip);
  const side = Math.random() > 0.5 ? 1 : -1;
  stripV.set(side * 3.2, 7.5, 2.2);
  stripW.set((Math.random() - 0.5) * 6, (Math.random() - 0.5) * 4, -side * 6);
  // 카드는 한 묶음으로 팩 안에 들어 있다가 함께 올라옵니다.
  cards.forEach((c) => {
    c.g.visible = true;
    c.px.x = (c.i - 1) * 0.02;
    c.py.x = 0.2;
    c.pz.x = (c.i - 1) * 0.012;
    c.px.v = c.py.v = c.pz.v = 0;
    c.ry.x = Math.PI;
    c.ry.v = 0;
    c.rz.x = 0;
    c.sc.x = 1.32;
    c.sc.v = 0;
    c.tiltX = c.tiltY = 0;
  });
}
function pick(c) {
  chosen = c;
  hovered = null;
  c.flipAt = 0.5;
  const others = cards.filter((o) => o !== c);
  others.forEach((o, n) => {
    o.side = n === 0 ? -1 : 1;
    o.flipAt = 1.75 + n * 0.28;
  });
  setState('pick');
}
function hitCard() {
  const meshes = [];
  cards.forEach((c) => c.g.visible && meshes.push(c.front, c.back));
  const hit = raycaster.intersectObjects(meshes, false)[0];
  return hit ? { c: hit.object.userData.card, uv: hit.uv, back: hit.object === hit.object.userData.card.back } : null;
}

function updatePack(t, dt) {
  if (state === 'loading') return;
  T += dt;
  raycaster.setFromCamera(ndc, camera);
  const sealed = state === 'sealed' || state === 'tear';

  // 팩
  appear = Math.min(1, appear + dt / 1.0);
  const ap = 1 - (1 - appear) ** 3;
  if (sealed) {
    packHover = state === 'sealed' && raycaster.intersectObject(lowerFront, false).length > 0;
    const k = packHover ? 1 : 0.4;
    packTiltX += (-pointer.y * 0.2 * k - packTiltX) * damp(5, dt);
    packTiltY += (pointer.x * 0.36 * k - packTiltY) * damp(5, dt);
    const sh = state === 'tear' ? Math.min(1, tear) : 0;
    pack.rotation.set(packTiltX + Math.sin(t * 1.3) * 0.02, packTiltY + (1 - ap) * 1.4, Math.sin(t * 61) * 0.012 * sh);
    pack.position.set(Math.sin(t * 73) * 0.025 * sh, Math.sin(t * 0.9) * 0.05 + (1 - ap) * 0.5, 0);
    pack.scale.setScalar((0.94 + 0.06 * ap) * PACK_SCALE);
    packMat.uniforms.uOpacity.value = stripMat.uniforms.uOpacity.value = ap;
  }
  if (t > glintAt + 1.2) glintAt = t + 3 + Math.random() * 2;
  const gk = clamp((t - glintAt) / 1.1);
  const glint = gk <= 0 || gk >= 1 ? 0 : (gk - 0.5) * 2.6;
  for (const m of [packMat, stripMat]) {
    m.uniforms.uTime.value = t;
    m.uniforms.uTilt.value.set(pack.rotation.y * 0.8 + pointer.x * 0.2 + glint, pack.rotation.x * 0.8 + pointer.y * 0.2 - glint * 0.4);
  }
  backGlow.position.set(0, pack.position.y, -0.7);
  const wantGlow = sealed ? (0.16 + (packHover ? 0.06 : 0)) * ap : state === 'all' || state === 'pick' ? 0.14 : 0;
  backGlow.material.opacity += (wantGlow - backGlow.material.opacity) * damp(4, dt);

  if (state === 'tear') {
    tear += dt * 2.3;
    const z = bulge(0, TEAR_Y) + 0.01;
    const a = new THREE.Vector3(-PW / 2, TEAR_Y, z);
    const b = new THREE.Vector3(-PW / 2 + PW * Math.min(1, tear), TEAR_Y, z);
    tearLine.visible = tearGlow.visible = true;
    setBeam(tearLine, a, b);
    setBeam(tearGlow, a, b);
    if (tear >= 1) openPack();
  }
  if (!sealed) {
    // 뜯긴 윗조각은 날아가고, 빈 팩은 아래로 물러나며 카드 묶음을 드러냅니다.
    stripV.y -= 20 * dt;
    strip.position.addScaledVector(stripV, dt);
    strip.rotation.x += stripW.x * dt;
    strip.rotation.y += stripW.y * dt;
    strip.rotation.z += stripW.z * dt;
    stripMat.uniforms.uOpacity.value = clamp(1 - (T - 0.5) / 0.6);
    const drop = state === 'rise' ? easeIO(clamp((T - 0.1) / 1.0)) : 1;
    pack.position.y = -drop * 5.2;
    pack.rotation.x = -drop * 0.5;
    packMat.uniforms.uOpacity.value = state === 'rise' ? clamp(1 - (T - 0.55) / 0.5) : 0;
    pack.visible = packMat.uniforms.uOpacity.value > 0.01 || stripMat.uniforms.uOpacity.value > 0.01;
  }

  // 카드
  hovered = null;
  if (state === 'choose') {
    const h = hitCard();
    if (h) {
      hovered = h.c;
      const u = (h.back ? 1 - h.uv.x : h.uv.x) - 0.5;
      h.c.tx = -(h.uv.y - 0.5) * 0.5;
      h.c.ty = u * 0.6;
    }
  }
  canvas.style.cursor = packHover || hovered ? 'pointer' : '';
  let settled = true;
  cards.forEach((c) => {
    if (!c.g.visible) return;
    const k = c.i - 1;
    let tx;
    let ty;
    let tz;
    let tsc;
    let trz;
    let try_ = Math.PI;
    if (state === 'rise' && T < 0.75) {
      // 한 묶음으로 팩 입구 위로 올라옵니다(살짝 어긋난 채).
      tx = k * 0.07;
      ty = 1.25;
      tz = 0.3 + k * 0.03;
      tsc = 1.32;
      trz = -k * 0.025;
    } else if (state === 'rise' || state === 'choose') {
      const lift = hovered === c ? 1 : 0;
      let hop = 0;
      if (state === 'choose' && !hovered) {
        const ph = (T * 0.8 - c.i * 0.22) % 2.4;
        hop = ph > 0 && ph < 0.5 ? Math.sin((ph / 0.5) * Math.PI) * 0.1 : 0;
      }
      tx = c.slot.x;
      ty = c.slot.y + hop + lift * 0.14;
      tz = c.slot.z + lift * 0.4;
      tsc = SLOT_SC * (1 + lift * 0.05);
      trz = c.slotRz;
      if (Math.abs(c.px.x - tx) > 0.05) settled = false;
    } else if (c === chosen) {
      tx = 0;
      ty = 0.22;
      tz = 0.8;
      tsc = 1.82;
      trz = 0;
    } else {
      tx = c.side * 2.75;
      ty = -0.3;
      tz = -0.5;
      tsc = 1.22;
      trz = -c.side * 0.07;
    }
    if (state === 'pick' || state === 'all') {
      const pt = state === 'pick' ? T : 99;
      if (!c.flipped && pt > c.flipAt) {
        c.flipped = true;
        c.sheenT = 0;
      }
      // 뒤집히기 직전, 힘을 모으듯 살짝 떨립니다.
      if (!c.flipped && c === chosen) {
        const ch = clamp((pt - 0.15) / 0.35);
        c.px.x += Math.sin(t * 90) * 0.01 * ch;
      }
      try_ = c.flipped ? (c === chosen ? pointer.x * 0.2 : c.side * -0.2) : Math.PI;
    }
    const wantX = hovered === c ? c.tx : c === chosen && c.flipped ? -pointer.y * 0.14 : 0;
    const wantY = hovered === c ? c.ty : 0;
    c.tiltX += (wantX - c.tiltX) * damp(8, dt);
    c.tiltY += (wantY - c.tiltY) * damp(8, dt);
    spring(c.px, tx, 42, 10, dt);
    spring(c.py, ty, 42, 10, dt);
    spring(c.pz, tz, 50, 10, dt);
    spring(c.ry, try_ + c.tiltY, 52, 8.5, dt);
    spring(c.rz, trz, 50, 9, dt);
    spring(c.sc, tsc, 60, 11, dt);
    c.g.position.set(c.px.x, c.py.x, c.pz.x);
    c.g.rotation.set(c.tiltX, c.ry.x, c.rz.x);
    c.g.scale.setScalar(c.sc.x);
    // 빛 띠
    c.sheenT += dt;
    const sk = clamp((c.sheenT - 0.12) / 0.95);
    c.sheen.visible = c.flipped && sk > 0 && sk < 1;
    c.sheen.material.uniforms.uK.value = sk;
    const sweep = c.sheen.visible ? (sk - 0.5) * 2.2 : 0;
    for (const [m, sx] of [[c.mat, 1], [c.backMat, -1]]) {
      m.uniforms.uTime.value = t;
      m.uniforms.uTilt.value.set(sx * (Math.sin(c.ry.x) * 0.6 + c.tiltY) + pointer.x * 0.35 + sweep, c.tiltX + pointer.y * 0.35 - sweep * 0.3);
    }
  });
  if (state === 'rise' && settled && T > 1.5) setState('choose');
  if (state === 'pick' && T > 3.1) setState('all');
}

canvas.addEventListener('click', () => {
  if (mode !== 'pack') return;
  raycaster.setFromCamera(ndc, camera);
  if (state === 'sealed' && raycaster.intersectObject(lowerFront, false).length) setState('tear');
  else if (state === 'choose') {
    const h = hitCard();
    if (h) pick(h.c);
  }
});
document.getElementById('again').addEventListener('click', () => state !== 'loading' && resetPack());

// =====================================================================
// 맨 위 로고
// =====================================================================
const ICON = 5.3;
function iconSlab() {
  const h = ICON / 2;
  const r = 0.2 * ICON;
  const pts = [];
  const N = 40;
  for (const [cx, cy, a0] of [[h - r, h - r, 0], [-h + r, h - r, Math.PI / 2], [-h + r, -h + r, Math.PI], [h - r, -h + r, Math.PI * 1.5]]) {
    for (let i = 0; i <= N; i++) {
      const a = a0 + (i / N) * (Math.PI / 2);
      pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
  }
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(pts), { depth: 0.3, bevelEnabled: true, bevelThickness: 0.17, bevelSize: 0.17, bevelSegments: 10 });
  geo.translate(0, 0, -0.47);
  return geo;
}
const logoScene = new THREE.Group();
logoScene.visible = false;
scene.add(logoScene);
const maps = iconMaps();
const slabGeo = iconSlab();
const faceGeo = new THREE.PlaneGeometry(ICON, ICON);
function makeIcon(opacity) {
  const g = new THREE.Group();
  const tr = opacity < 1;
  const off = { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 };
  const slab = new THREE.Mesh(slabGeo, [
    new THREE.MeshStandardMaterial({ color: '#151515', metalness: 0.2, roughness: 0.6, envMapIntensity: 0.3, transparent: tr, opacity, ...off }),
    new THREE.MeshStandardMaterial({ color: '#a2a2a8', metalness: 1, roughness: 0.34, envMapIntensity: 1.1, transparent: tr, opacity, ...off }),
  ]);
  // 앞면: 그림은 원본 그대로, 막대·고리·구슬만 금속으로 반응합니다(기울이면 빛이 막대를 타고 흐름).
  const face = new THREE.Mesh(
    faceGeo,
    new THREE.MeshPhysicalMaterial({
      map: maps.map,
      emissiveMap: maps.map,
      emissive: '#ffffff',
      emissiveIntensity: 0.5,
      metalnessMap: maps.orm,
      roughnessMap: maps.orm,
      metalness: 1,
      roughness: 1,
      bumpMap: maps.bump,
      bumpScale: 6,
      clearcoat: 0.6,
      clearcoatRoughness: 0.35,
      envMapIntensity: 1.9,
      transparent: true,
      depthWrite: false,
      opacity,
    })
  );
  face.position.z = 0.012;
  face.renderOrder = 2;
  g.add(slab, face);
  return g;
}
const iconG = makeIcon(1);
const mirrorG = makeIcon(0.3);
const FLOOR_Y = -ICON / 2 - 0.16;
mirrorG.scale.y = -1;
mirrorG.position.y = FLOOR_Y * 2;
// 꼭짓점의 별빛
const flare = new THREE.Mesh(
  new THREE.PlaneGeometry(2.4, 2.4),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uI: { value: 1 }, uRot: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uI; uniform float uRot; varying vec2 vUv;
      float streak(vec2 p, float ang, float len, float thin){
        float c = cos(ang), s = sin(ang);
        vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
        return exp(-abs(q.y) * thin) * exp(-abs(q.x) * len);
      }
      void main(){
        vec2 p = (vUv - 0.5) * 2.0;
        float r = length(p);
        float core = exp(-r * r * 400.0) * 0.9 + exp(-r * r * 60.0) * 0.16 + exp(-r * 6.0) * 0.08;
        float sp = streak(p, uRot, 2.2, 140.0) * 0.9 + streak(p, uRot + 1.5708, 4.5, 160.0) * 0.55
                 + streak(p, uRot + 0.785, 9.0, 220.0) * 0.22 + streak(p, uRot - 0.785, 9.0, 220.0) * 0.22;
        gl_FragColor = vec4(vec3(1.0, 0.99, 0.97) * (core + sp * 0.7) * uI * smoothstep(1.0, 0.7, r), 1.0);
      }`,
  })
);
flare.position.set(0, (0.5 - 0.274) * ICON, 0.06);
flare.renderOrder = 12;
iconG.add(flare);
// 바닥 쪽으로 갈수록 반사를 어둠에 묻는 가림막
const veil = new THREE.Mesh(
  new THREE.PlaneGeometry(ICON * 2.2, ICON * 1.2),
  new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    uniforms: {},
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `varying vec2 vUv; void main(){
      float a = smoothstep(1.0, 0.78, vUv.y) * smoothstep(0.0, 0.2, vUv.x) * smoothstep(1.0, 0.8, vUv.x);
      gl_FragColor = vec4(vec3(0.0012), a); }`,
  })
);
veil.position.set(0, FLOOR_Y - ICON * 0.6, 1);
veil.renderOrder = 20;
const backlight = glowSprite('#808086', 11, 0.2);
backlight.position.set(0, 0, -1.6);
backlight.renderOrder = -50;
logoScene.add(backlight, iconG, mirrorG, veil);
let floorOn = false;
let sway = 0;
let swayX = 0;
function updateLogo(t, dt) {
  // 지금보다 15%쯤 작게, 위 메뉴와 간격을 두고 놓습니다.
  const s = (0.36 * viewH) / ICON;
  logoScene.scale.setScalar(s);
  logoScene.position.y = viewH * 0.2;
  sway += (pointer.x * 0.3 - sway) * damp(3, dt);
  swayX += (-pointer.y * 0.18 - swayX) * damp(3, dt);
  iconG.rotation.set(swayX, sway, 0);
  mirrorG.rotation.set(-swayX, sway, 0);
  mirrorG.visible = veil.visible = floorOn;
  flare.material.uniforms.uRot.value = sway * 0.35;
}
const floorBtn = document.getElementById('floor');
floorBtn.addEventListener('click', () => {
  floorOn = !floorOn;
  floorBtn.setAttribute('aria-pressed', floorOn);
});

// =====================================================================
let mode = 'pack';
function setMode(m) {
  mode = m;
  document.body.classList.toggle('logo', m === 'logo');
  packScene.visible = m === 'pack';
  logoScene.visible = m === 'logo';
  document.getElementById('tab-pack').setAttribute('aria-pressed', m === 'pack');
  document.getElementById('tab-logo').setAttribute('aria-pressed', m === 'logo');
  canvas.style.cursor = '';
}
document.getElementById('tab-pack').addEventListener('click', () => setMode('pack'));
document.getElementById('tab-logo').addEventListener('click', () => setMode('logo'));
if (new URLSearchParams(location.search).get('view') === 'logo') setMode('logo');

buildPack();
let last = performance.now();
let clock = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  tick(dt);
  requestAnimationFrame(frame);
}
function tick(dt) {
  clock += dt;
  stars.update({ t: clock, dt, scroll: 0, pr: renderer.getPixelRatio(), fade: 1, camera });
  scene.environmentRotation.y = pointer.x * 0.06;
  if (mode === 'pack') updatePack(clock, dt);
  else updateLogo(clock, dt);
  composer.render();
}
requestAnimationFrame(frame);
// 시안을 화면 없이 점검할 때 쓰는 손잡이
window.__proto = {
  setMode,
  resetPack,
  get state() {
    return state;
  },
  open: () => setState('tear'),
  pick: (i) => pick(cards[i]),
  point: (x, y) => {
    ndc.set(x, y);
    pointer.set(x, y);
  },
  run: (sec) => {
    for (let i = 0; i < sec * 60; i++) tick(1 / 60);
  },
};
