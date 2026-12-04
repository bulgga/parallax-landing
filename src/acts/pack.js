import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import {
  holoMaterial, creditFront, creditMask, cardBack, cardBackMask, cardFoil, packFront, packMask, fontsReady,
  CARD_W, CARD_H, CARD_TEXT, TINTS, creditLayer, backLayer,
} from '../holo.js';
import { glowSprite, ring, beam, setBeam, rng, clamp, damp } from '../util.js';

// 팩 그림(public/media/pack.jpg, 1024×1820) 비율에 맞춘 크기
const PH = 3.4;
const PW = PH * (1024 / 1820);
const TEAR_Y = PH / 2 - 0.058 * PH; // 팩 위쪽 뜯는 선(이음매 바로 아래)
const FLOOR = -PH / 2;
const TINT_ORDER = ['rose', 'gold', 'ice'];
const COUNT = TINT_ORDER.length;
const BIG = 1.85; // 고른 카드 크기
// 팩 그림 위의 점(0~1 비율)을 팩 좌표로
const texX = (u) => (u - 0.5) * PW;
const texY = (v) => (0.5 - v) * PH;
const CRIMP = 0.042 * PH; // 위아래 이음매 띠 높이
export const SIGNUP_URL = 'https://parallax.kr';

// 감쇠 스프링: 목표로 끌려가며 살짝 넘쳤다 돌아옵니다.
const S = (x = 0) => ({ x, v: 0 });
function spring(s, target, k, c, dt) {
  const h = dt / 3;
  for (let i = 0; i < 3; i++) {
    s.v += (k * (target - s.x) - c * s.v) * h;
    s.x += s.v * h;
  }
}

function bulge(x, y) {
  const nx = x / (PW / 2);
  const ay = Math.abs(y);
  const edge = 1 - THREE.MathUtils.smoothstep(ay, PH / 2 - 0.34, PH / 2 - 0.12);
  const bx = Math.sqrt(Math.max(0, 1 - nx ** 6));
  return 0.012 + 0.16 * bx * edge;
}

// 팩의 한 조각(앞면 또는 뒷면). y0~y1 구간만 만들고, 텍스처 좌표는 팩 전체를 기준으로 맞춥니다.
function pillow(y0, y1, front, center) {
  const rows = Math.max(2, Math.round((y1 - y0) * 22));
  const g = new THREE.PlaneGeometry(PW, y1 - y0, 160, rows);
  g.translate(0, (y0 + y1) / 2, 0);
  const pos = g.attributes.position;
  const uv = g.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    // 위아래 이음매에는 눌러 붙인 세로 골이 있습니다(빛을 받아 줄지어 반짝임).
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

function shuffle(arr, r) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 마무리 구간: 팩이 눌러 보라고 들썩이고, 열면 가입 선물 카드 한 장이 솟아올라 뒤집힙니다.
export function createPack({ onState, onReveal }) {
  const group = new THREE.Group();
  const r = rng(Date.now() % 100000);

  // ---------- 물리 세계: 팩이 떨어져 튀고, 뜯긴 조각과 빈 팩이 날아갑니다 ----------
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -22, 0) });
  world.defaultContactMaterial.restitution = 0.38;
  world.defaultContactMaterial.friction = 0.3;
  const floor = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
  floor.quaternion.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
  floor.position.set(0, FLOOR, 0);
  world.addBody(floor);
  const packBody = new CANNON.Body({ mass: 1, shape: new CANNON.Box(new CANNON.Vec3(PW / 2, PH / 2, 0.12)) });
  const stripH = PH / 2 - TEAR_Y;
  const stripBody = new CANNON.Body({ mass: 0.15, shape: new CANNON.Box(new CANNON.Vec3(PW / 2, stripH / 2, 0.06)) });
  stripBody.collisionResponse = false;

  // ---------- 팩 ----------
  let packMat = null;
  const pack = new THREE.Group();
  const lowerCenter = (TEAR_Y - PH / 2) / 2;
  const stripCenter = (TEAR_Y + PH / 2) / 2;
  const lower = new THREE.Group();
  const strip = new THREE.Group();
  pack.add(lower, strip);
  pack.visible = false;
  group.add(pack);
  const tearLine = beam(0.012, '#ffffff', 1);
  const tearSpark = glowSprite('#ffffff', 0.7, 1);
  tearLine.visible = tearSpark.visible = false;
  pack.add(tearLine, tearSpark);

  // 마크의 두 고리 창으로 비치는, 팩 안에 든 카드 세 장(실제 깊이에 놓여 기울이면 창 뒤에서 어긋납니다)
  const inside = new THREE.Group();
  lower.add(inside);
  const insideMats = [];
  // 꼭짓점 구슬에서 새어 나오는 빛
  const leak = glowSprite('#ffffff', 0.9, 0);
  // 그림 위쪽의 큰 별 자리
  leak.position.set(texX(0.5), texY(0.141), bulge(0, texY(0.141)) + 0.04);
  leak.renderOrder = 9;
  pack.add(leak);

  // 팩 그림을 불러와, 밝은 금박·글자일수록 무지갯빛이 강하게 도는 포일 지도를 만듭니다.
  function loadPackArt() {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        const tex = new THREE.Texture(img);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = 8;
        tex.needsUpdate = true;
        const w = 256;
        const h = Math.round((w * img.height) / img.width);
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h);
        for (let i = 0; i < d.data.length; i += 4) {
          const r = d.data[i] / 255;
          const gg = d.data[i + 1] / 255;
          const b = d.data[i + 2] / 255;
          const l = 0.3 * r + 0.55 * gg + 0.15 * b;
          const v = Math.min(1, 0.12 + l * l * 1.1) * 255;
          d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
          d.data[i + 3] = 255;
        }
        g.putImageData(d, 0, 0);
        const mask = new THREE.CanvasTexture(c);
        mask.colorSpace = THREE.NoColorSpace;
        resolve({ tex, mask });
      };
      img.onerror = () => resolve({ tex: packFront(), mask: packMask() });
      img.src = '/media/pack.jpg';
    });
  }

  async function buildPack() {
    const art = await loadPackArt();
    packMat = holoMaterial(art.tex, art.mask, { foil: 0.55, tint: '#e6e8ee', sparkle: 0.4 });
    packMat.uniforms.uSize.value.set(PW, PH);
    // 고리는 창이 아니라 은빛 고리로 그립니다(창 너머 무지갯빛 판은 쓰지 않습니다).
    lower.add(
      new THREE.Mesh(pillow(-PH / 2, TEAR_Y, true, lowerCenter), packMat),
      new THREE.Mesh(pillow(-PH / 2, TEAR_Y, false, lowerCenter), packMat)
    );
    strip.add(
      new THREE.Mesh(pillow(TEAR_Y, PH / 2, true, stripCenter), packMat),
      new THREE.Mesh(pillow(TEAR_Y, PH / 2, false, stripCenter), packMat)
    );
  }

  // ---------- 카드 세 장: 색만 살짝 다르고 모두 $5 크레딧 ----------
  const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
  // 카드 두께: 둥근 모서리 판을 얇게 밀어 내 옆면이 금속처럼 보이게 합니다.
  const THICK = 0.024;
  const edgeGeo = (() => {
    const w = CARD_W / 2;
    const h = CARD_H / 2;
    const rad = (26 / 400) * CARD_W;
    const sh = new THREE.Shape();
    sh.moveTo(-w + rad, -h);
    sh.lineTo(w - rad, -h);
    sh.quadraticCurveTo(w, -h, w, -h + rad);
    sh.lineTo(w, h - rad);
    sh.quadraticCurveTo(w, h, w - rad, h);
    sh.lineTo(-w + rad, h);
    sh.quadraticCurveTo(-w, h, -w, h - rad);
    sh.lineTo(-w, -h + rad);
    sh.quadraticCurveTo(-w, -h, -w + rad, -h);
    const g = new THREE.ExtrudeGeometry(sh, { depth: THICK, bevelEnabled: false, curveSegments: 6 });
    g.translate(0, 0, -THICK / 2);
    return g;
  })();
  const cards = TINT_ORDER.map((tint, i) => {
    const g = new THREE.Group();
    g.visible = false;
    group.add(g);
    return {
      g, i, tint, mat: null, backMat: null, front: null, back: null, edgeMat: null,
      px: S(), py: S(), pz: S(), ry: S(Math.PI), rx: S(), rz: S(), sc: S(0),
      tx: 0, ty: 0, tiltX: 0, tiltY: 0, flipped: false, live: false, launchAt: 0,
      slot: new THREE.Vector3(), slotRz: 0, slotSc: 1, fall: null,
    };
  });

  function dressCard(c) {
    if (c.front) return;
    const foil = cardFoil(c.tint);
    const accent = TINTS[c.tint].accent;
    c.mat = holoMaterial(creditFront(c.tint), creditMask(c.tint), {
      // 카드 속 층은 기울였을 때 살짝 갈라질 만큼만: 깊고 진하면 흔들린 사진처럼 여러 겹으로 보입니다.
      foil, tint: accent, layer: creditLayer(c.tint), depths: [0.2, 0.1], alphas: [0.06, 0.1], sparkle: 0,
    });
    c.backMat = holoMaterial(cardBack(c.tint), cardBackMask(c.tint), {
      foil: foil * 0.8, tint: accent, layer: backLayer(c.tint), depths: [0.22, 0.11], alphas: [0.16, 0.3], sparkle: 0,
    });
    c.front = new THREE.Mesh(cardGeo, c.mat);
    c.front.position.z = THICK / 2 + 0.002;
    c.back = new THREE.Mesh(cardGeo, c.backMat);
    c.back.rotation.y = Math.PI;
    c.back.position.z = -THICK / 2 - 0.002;
    c.front.userData.card = c.back.userData.card = c;
    const capMat = new THREE.MeshBasicMaterial({ color: '#07080b', transparent: true });
    c.edgeMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(accent).multiplyScalar(0.8), metalness: 1, roughness: 0.32, transparent: true,
    });
    c.edge = new THREE.Mesh(edgeGeo, [capMat, c.edgeMat]);
    c.capMat = capMat;
    c.g.add(c.edge, c.front, c.back);
  }

  // ---------- 빛 효과 ----------
  const flash = glowSprite('#ffffff', 1, 0);
  const shock = ring(0.985, 1, '#ffffff', 0);
  group.add(flash, shock);
  // 팩 뒤쪽의 은은한 빛
  const backGlow = glowSprite('#d9dbe2', 5.5, 0);
  backGlow.renderOrder = -5;
  group.add(backGlow);
  // 절취선 위에서 생겼다 사라지는 작은 빛: 여기를 뜯으라고 알려 줍니다.
  const twinkles = Array.from({ length: 0 }, (_, i) => {
    const x = -PW / 2 + 0.16 + ((PW - 0.32) * (i + 0.5)) / 13 + (r() - 0.5) * 0.06;
    const s = glowSprite('#ffe6b8', 0.2, 0);
    s.position.set(x, TEAR_Y, bulge(x, TEAR_Y) + 0.03);
    s.renderOrder = 8;
    pack.add(s);
    return { s, ph: r() * Math.PI * 2, sp: 1.1 + r() * 0.9 };
  });
  let appear = 0;
  const sparks = Array.from({ length: 36 }, () => {
    const s = glowSprite('#ffffff', 0.16, 0);
    group.add(s);
    return { s, v: new THREE.Vector3(), life: 0 };
  });
  let flashT = 9;
  const flashAt = new THREE.Vector3();
  function burst(at, power = 1) {
    flashAt.copy(at);
    flashT = 0;
    flash.position.copy(at);
    shock.position.copy(at);
    sparks.forEach((p) => {
      p.s.position.copy(at);
      const a = r() * Math.PI * 2;
      const sp = (2 + r() * 4) * power;
      p.v.set(Math.cos(a) * sp, Math.sin(a) * sp * 0.8 + 2, (r() - 0.3) * 2);
      p.life = 0.6 + r() * 0.7;
    });
  }

  // 팩 위의 별 하나에서 내려오는 별빛 줄기와 그 속을 떠도는 별 부스러기
  const beamMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOp;
      varying vec2 vUv;
      void main() {
        // 위 끝(별)에서 가늘게 시작해 아래로 넓게 퍼지며 옅어집니다.
        float hw = mix(0.5, 0.0, vUv.y);
        float x = abs(vUv.x - 0.5);
        float side = 1.0 - smoothstep(hw * 0.1, hw + 0.004, x);
        side *= side;
        // 별 바로 밑은 옅게(기둥처럼 보이지 않게), 팩 근처에서 가장 넓고 고르게
        float len = smoothstep(0.0, 0.45, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
        gl_FragColor = vec4(vec3(1.0), side * len * uOp);
      }
    `,
  });
  const STAR_Y = 3.4;
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 6.4), beamMat);
  spot.position.set(0, STAR_Y - 3.2, -1.3);
  const beacon = glowSprite('#ffffff', 0.28, 0);
  const beaconHalo = glowSprite('#ffffff', 1.6, 0);
  beacon.position.set(0, STAR_Y, -1.25);
  beaconHalo.position.copy(beacon.position);
  beacon.renderOrder = beaconHalo.renderOrder = -5;
  group.add(beacon, beaconHalo);
  spot.renderOrder = -6;
  group.add(spot);
  const dust = Array.from({ length: 46 }, () => {
    const s = glowSprite('#ffffff', 0.03 + r() * 0.035, 0);
    s.renderOrder = -4;
    group.add(s);
    return { s, x: (r() - 0.5) * 2.6, y: -2 + r() * 5, z: -1 + r() * 2.2, ph: r() * 6.28, sp: -(0.03 + r() * 0.06), a: 0.25 + r() * 0.55 };
  });
  let glintAt = 2;

  // ---------- 개봉 연출 ----------
  // 뜯는 틈에서 새는 빛(넓고 흐린 빛 띠)
  const tearGlow = beam(0.07, '#ffffff', 0.35);
  tearGlow.visible = false;
  pack.add(tearGlow);
  // 다 뜯기면 팩 입구에서 위로 치솟는 빛기둥
  const pillarMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uW: { value: 1 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOp; uniform float uW; varying vec2 vUv;
      void main() {
        float x = abs(vUv.x - 0.5) * 2.0 / max(0.05, uW);
        float core = exp(-x * x * 10.0) * 0.8 + exp(-x * x * 90.0);
        float len = smoothstep(0.0, 0.08, vUv.y) * pow(1.0 - vUv.y, 1.6);
        gl_FragColor = vec4(vec3(1.0), core * len * uOp);
      }`,
  });
  const pillar = new THREE.Mesh(new THREE.PlaneGeometry(PW * 1.05, 8).translate(0, 4, 0), pillarMat);
  pillar.renderOrder = 5;
  pillar.visible = false;
  group.add(pillar);
  let pillarT = 9;
  // 고른 카드 뒤에서 도는 빛살: 뒤집히는 순간 터졌다가 은은하게 남습니다.
  const raysMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOp: { value: 0 }, uRot: { value: 0 } },
    vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform float uOp; uniform float uRot; varying vec2 vUv;
      void main() {
        vec2 p = vUv - 0.5;
        float r = length(p) * 2.0;
        float a = atan(p.y, p.x) + uRot;
        float rays = pow(max(0.0, sin(a * 9.0)), 6.0) * 0.8 + pow(max(0.0, sin(a * 14.0 + 1.3)), 14.0) * 0.5;
        float fall = smoothstep(1.0, 0.15, r) * smoothstep(0.0, 0.12, r);
        float glow = exp(-r * r * 9.0) * 0.35;
        gl_FragColor = vec4(vec3(1.0), (rays * fall + glow) * uOp);
      }`,
  });
  const rays = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), raysMat);
  rays.renderOrder = -2;
  rays.visible = false;
  group.add(rays);
  let raysOp = 0;
  let revealT = 9;
  let sprayAt = 0;

  // ---------- 상태 ----------
  let state = 'idle';
  let ready = false;
  let building = false;
  let weight = 0;
  let portrait = false;
  let tear = 0;
  let tearAuto = false;
  let dragging = false;
  let dragStart = 0;
  let tearStart = 0;
  let openT = 0;
  let hovered = null;
  let chosen = null;
  let reducedMotion = false;
  let pickT = 0;
  let packHover = false;
  let packTiltX = 0;
  let packSize = 1.5;
  let packTiltY = 0;
  const tmpV = new THREE.Vector3();
  const tmpQ = new THREE.Quaternion();

  function setState(s) {
    state = s;
    onState(s);
  }

  async function prepare() {
    if (ready || building) return;
    building = true;
    await fontsReady(CARD_TEXT);
    await buildPack();
    cards.forEach((c) => dressCard(c));
    ready = true;
    building = false;
  }

  function dropPack() {
    // 뜯긴 조각을 다시 붙이고 제자리에 조용히 나타나게 합니다(떨어지거나 튀지 않습니다).
    if (strip.parent !== pack) pack.add(strip);
    strip.position.set(0, stripCenter, 0);
    strip.quaternion.identity();
    lower.position.set(0, lowerCenter, 0);
    if (stripBody.world) world.removeBody(stripBody);
    packBody.position.set(0, 0, 0);
    packBody.velocity.set(0, 0, 0);
    packBody.angularVelocity.set(0, 0, 0);
    packBody.quaternion.set(0, 0, 0, 1);
    packBody.linearFactor.set(0, 1, 0);
    packBody.angularFactor.set(0, 0, 0);
    packBody.collisionResponse = true;
    if (packBody.world) world.removeBody(packBody);
    pack.visible = true;
    inside.visible = true;
    appear = 0;
    tear = 0;
    tearAuto = false;
    packMat.uniforms.uOpacity.value = 1;
    chosen = null;
    cards.forEach((c) => {
      c.g.visible = false;
      c.live = false;
      c.flipped = false;
      c.fall = null;
    });
    setState('sealed');
  }

  // 세 장을 부채꼴로 나란히 놓습니다.
  function layoutSlots() {
    const gap = portrait ? 1.36 : 2.2;
    const sc = portrait ? 0.94 : 1.5;
    cards.forEach((c) => {
      const k = c.i - 1;
      c.slot.set(k * gap, (portrait ? 0.45 : 0.12) - Math.abs(k) * 0.1, 0.25 - Math.abs(k) * 0.12);
      c.slotRz = -k * 0.06;
      c.slotSc = sc;
    });
  }

  function open() {
    setState('open');
    openT = 0;
    // 창으로 비치던 카드는 진짜 카드가 솟아오르며 자리를 넘깁니다.
    inside.visible = false;
    tearLine.visible = tearSpark.visible = tearGlow.visible = false;
    // 뜯긴 윗조각을 장면으로 옮겨 물리로 날려 보냅니다.
    group.attach(strip);
    strip.getWorldPosition(tmpV);
    group.worldToLocal(tmpV);
    stripBody.position.set(tmpV.x, tmpV.y, tmpV.z);
    strip.getWorldQuaternion(tmpQ);
    stripBody.quaternion.set(tmpQ.x, tmpQ.y, tmpQ.z, tmpQ.w);
    const side = r() > 0.5 ? 1 : -1;
    stripBody.velocity.set(side * (2.5 + r() * 1.5), 7.5, 2.5);
    stripBody.angularVelocity.set((r() - 0.5) * 7, (r() - 0.5) * 5, -side * (5 + r() * 4));
    world.addBody(stripBody);
    if (!packBody.world) world.addBody(packBody);
    pack.getWorldPosition(tmpV);
    group.worldToLocal(tmpV);
    burst(tmpV.add(new THREE.Vector3(0, TEAR_Y * packSize, 0.25)), 1.1);
    pillar.position.set(tmpV.x, tmpV.y - 0.1, 0.1);
    pillarT = 0;
    tearGlow.visible = false;
    layoutSlots();
    // 가운데 → 왼쪽 → 오른쪽 순으로 솟아오릅니다.
    [1, 0, 2].forEach((ci, n) => {
      cards[ci].launchAt = 0.28 + n * 0.16;
    });
  }

  function launch(c) {
    c.live = true;
    c.g.visible = true;
    c.px.x = (r() - 0.5) * 0.3;
    c.py.x = TEAR_Y - 0.6;
    c.pz.x = 0;
    c.px.v = 0;
    c.py.v = 7 + r() * 2;
    c.pz.v = 1.5;
    c.ry.x = Math.PI + (r() - 0.5) * 0.4;
    c.ry.v = (r() - 0.5) * 6;
    c.rz.x = (r() - 0.5) * 0.4;
    c.rx.x = 0;
    c.sc.x = 0.5;
    c.sc.v = 0;
  }

  // 한 장을 고르면: 고른 카드는 가운데 앞으로 나와 뒤집히고, 나머지 두 장은 뒤집히지 않은 채 양옆 아래로 내려앉습니다.
  function pick(c) {
    if (state !== 'choose' || chosen) return;
    chosen = c;
    pickT = 0;
    hovered = null;
    cards.forEach((o) => {
      if (o === c) return;
      // 고른 카드의 왼쪽에 있던 카드는 왼쪽으로, 오른쪽에 있던 카드는 오른쪽으로 갑니다.
      const others = cards.filter((x) => x !== c);
      const side = o === others[0] ? -1 : 1;
      o.fall = { delay: 0.08 + others.indexOf(o) * 0.1, side };
    });
    setState('pick');
  }

  function action() {
    if (!ready) return;
    if (state === 'sealed') tearAuto = true;
    else if (state === 'choose') pick(cards[Math.floor(r() * COUNT)]);
    else if (state === 'idle') dropPack();
  }

  function packScreenRect(project) {
    const pts = [
      [-PW / 2, -PH / 2], [PW / 2, -PH / 2], [-PW / 2, PH / 2], [PW / 2, PH / 2],
    ].map(([x, y]) => project(pack.localToWorld(tmpV.set(x, y, 0))));
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => p.y);
    return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  }

  const raycaster = new THREE.Raycaster();
  function hitCard(ray) {
    raycaster.ray.copy(ray);
    const meshes = [];
    cards.forEach((c) => c.live && c.g.visible && !c.fall && meshes.push(c.front, c.back));
    const hit = raycaster.intersectObjects(meshes, false)[0];
    return hit ? { c: hit.object.userData.card, uv: hit.uv, back: hit.object === hit.object.userData.card.back } : null;
  }

  return {
    id: 'pack',
    group,
    camera: { pos: [0, 0.35, 9.5], target: [0, 0.1, 0], offX: -0.2, offY: 0.15, fitW: 6.8, fitWP: 4.7 },
    action,
    get state() {
      return state;
    },
    update({ w, t, dt, camera, pointer, portrait: pt, shift, viewH, reduced }) {
      reducedMotion = reduced;
      weight = w.pack;
      // 팩은 자기 글 화면과 똑같이 위아래로 움직여, 앞 구간의 글과 겹치지 않습니다.
      group.visible = w.pack > 0.003 && Math.abs(shift.pack) < 1.05;
      group.position.y = -shift.pack * viewH;
      if (pt !== portrait) {
        portrait = pt;
        layoutSlots();
      }
      if (w.pack > 0.02 && !ready) prepare();
      if (!ready) return;
      if (state === 'idle' && w.pack > 0.5) dropPack();
      if (w.pack < 0.01) return;

      // 물리
      world.step(1 / 60, Math.min(dt, 1 / 30), 4);

      // 팩: 제자리에서 천천히 나타나고, 포인터를 올렸을 때만 살짝 그쪽으로 기웁니다.
      const sealed = state === 'sealed';
      appear = Math.min(1, appear + dt / 1.1);
      const ap = 1 - (1 - appear) ** 3;
      pack.position.set(packBody.position.x, packBody.position.y, packBody.position.z);
      pack.quaternion.set(packBody.quaternion.x, packBody.quaternion.y, packBody.quaternion.z, packBody.quaternion.w);
      if (sealed) {
        // 들어올 때 옆으로 돌아 있던 팩이 정면으로 돌아서며, 포일 광택이 한 번 훑고 지나갑니다.
        const k = !reducedMotion ? (packHover ? 1 : 0.35) : 0;
        packTiltX += (-pointer.y * 0.2 * k - packTiltX) * damp(5, dt);
        packTiltY += (pointer.x * 0.34 * k - packTiltY) * damp(5, dt);
        const swing = reducedMotion ? 0 : (1 - ap) * 1.5;
        const bob = reducedMotion ? 0 : Math.sin(t * 0.9) * 0.05;
        // 뜯는 동안 손끝 힘만큼 떨립니다.
        const sh = reducedMotion ? 0 : Math.min(1, tear) * (dragging || tearAuto ? 1 : 0);
        pack.rotation.set(packTiltX + Math.sin(t * 1.3) * 0.02, packTiltY + swing, Math.sin(t * 61) * 0.012 * sh);
        pack.position.y += bob + (1 - ap) * 0.5;
        pack.position.x += Math.sin(t * 73) * 0.025 * sh;
      }
      // 닫힌 팩은 이 구간의 주인공이라 크게 두고, 열리기 시작하면 카드 크기로 부드럽게 돌아옵니다.
      packSize += ((sealed ? 1.5 : 1) - packSize) * damp(4, dt);
      pack.scale.setScalar((sealed ? 0.94 + 0.06 * ap : 1) * packSize);

      // 절취선의 작은 빛: 저마다 다른 때에 잠깐 생겼다 사라집니다.
      const twinkleOn = sealed && !dragging && tear < 0.01 ? w.pack * ap : 0;
      twinkles.forEach((k) => {
        const v = reducedMotion ? 0.35 : Math.max(0, Math.sin(t * k.sp + k.ph)) ** 10;
        k.s.material.opacity = v * twinkleOn;
        k.s.scale.setScalar(0.12 + v * 0.14);
      });
      backGlow.position.set(pack.position.x, pack.position.y, -0.6);
      const want = state === 'sealed' ? (0.15 + (packHover ? 0.05 : 0)) * ap : state === 'done' ? 0.2 : 0;
      backGlow.material.opacity += (want * w.pack - backGlow.material.opacity) * damp(4, dt);
      // 몇 초마다 광택이 팩 위를 한 번 훑고 지나갑니다.
      if (t > glintAt + 1.2) glintAt = t + 3.5 + r() * 2.5;
      const gk = clamp((t - glintAt) / 1.1);
      const glint = reducedMotion || gk <= 0 || gk >= 1 ? 0 : (gk - 0.5) * 2.6;
      if (packMat) {
        packMat.uniforms.uTime.value = t;
        packMat.uniforms.uTilt.value.set(pack.rotation.y * 0.8 + pointer.x * 0.2 + glint, pack.rotation.x * 0.8 + pointer.y * 0.2 - glint * 0.4);
        packMat.uniforms.uOpacity.value = w.pack * ap;
        for (const m of insideMats) {
          m.uniforms.uTime.value = t;
          m.uniforms.uTilt.value.copy(packMat.uniforms.uTilt.value).multiplyScalar(1.4);
          m.uniforms.uOpacity.value = w.pack * ap;
        }
      }
      // 꼭짓점의 새는 빛: 숨 쉬듯 은은하다가, 뜯기 시작하면 틈으로 강해집니다.
      const breathe = reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(t * 1.7);
      leak.material.opacity = sealed ? (0.18 + 0.1 * breathe + Math.min(1, tear) * 0.5) * w.pack * ap : 0;
      leak.scale.setScalar(0.75 + 0.15 * breathe + Math.min(1, tear) * 0.9);
      // 스포트라이트와 먼지
      const lit = w.pack * (state === 'done' ? 0.55 : 1);
      // 세로 화면에서는 별이 머리말 밑에 숨으므로 별빛 줄기를 쓰지 않습니다(부스러기만 남김).
      const sky = portrait ? 0 : 1;
      beamMat.uniforms.uOp.value = 0.06 * lit * sky;
      const twk = reducedMotion ? 1 : 0.85 + 0.15 * Math.sin(t * 2.3) * Math.sin(t * 0.9);
      beacon.material.opacity = 0.95 * lit * twk * sky;
      beaconHalo.material.opacity = 0.22 * lit * twk * sky;
      dust.forEach((d) => {
        if (!reducedMotion) {
          d.y += d.sp * dt;
          d.x += Math.sin(t * 0.3 + d.ph) * 0.03 * dt;
          if (d.y < -2.2) d.y = STAR_Y - 0.2;
        }
        const inBeam = 1 - clamp(Math.abs(d.x) / Math.max(0.05, 0.15 + (STAR_Y - d.y) * 0.22));
        d.s.position.set(d.x, d.y, d.z);
        d.s.material.opacity = d.a * inBeam * lit * (0.5 + 0.5 * Math.sin(t * 0.8 + d.ph));
      });

      // 뜯기
      if (state === 'sealed') {
        if (tearAuto) tear += dt * 2.4;
        else if (!dragging) tear = Math.max(0, tear - dt * 1.5);
        const on = tear > 0.002;
        tearLine.visible = tearSpark.visible = on;
        if (!on) tearGlow.visible = false;
        if (on) {
          const z = bulge(0, TEAR_Y) + 0.01;
          const a = tmpV.set(-PW / 2, TEAR_Y, z);
          const b = new THREE.Vector3(-PW / 2 + PW * Math.min(1, tear), TEAR_Y, z);
          setBeam(tearLine, a, b);
          tearGlow.visible = true;
          setBeam(tearGlow, a, b);
          tearGlow.material.opacity = 0.18 + 0.25 * Math.min(1, tear);
          tearSpark.position.copy(b);
          tearSpark.scale.setScalar(0.7 + Math.min(1, tear) * 0.5);
          // 뜯기는 끝에서 불티가 튑니다.
          if (!reducedMotion && t > sprayAt && (dragging || tearAuto)) {
            sprayAt = t + 0.035;
            const p = sparks.find((q) => q.life <= 0);
            if (p) {
              p.s.position.copy(b);
              pack.localToWorld(p.s.position);
              group.worldToLocal(p.s.position);
              p.v.set((r() - 0.3) * 2.5, 1.5 + r() * 2.5, 0.5 + r());
              p.life = 0.35 + r() * 0.35;
            }
          }
        }
        if (tear >= 1) open();
      }

      if (state !== 'idle' && state !== 'drop' && state !== 'sealed') openT += dt;
      if (state === 'open' && openT > 0.4 && packBody.angularFactor.x === 0) {
        packBody.linearFactor.set(1, 1, 1);
        packBody.angularFactor.set(1, 1, 1);
        packBody.collisionResponse = false;
        packBody.velocity.set(0, 1.2, -0.6);
        packBody.angularVelocity.set(-1.4 - r(), (r() - 0.5) * 1.5, (r() - 0.5) * 1.2);
      }
      if (state !== 'sealed' && state !== 'drop' && packMat) {
        packMat.uniforms.uOpacity.value = w.pack * clamp(1 - (packBody.position.y + 3) / -6);
      }
      if (stripBody.world) {
        strip.position.set(stripBody.position.x, stripBody.position.y, stripBody.position.z);
        strip.quaternion.set(stripBody.quaternion.x, stripBody.quaternion.y, stripBody.quaternion.z, stripBody.quaternion.w);
        if (stripBody.position.y < -14) world.removeBody(stripBody);
      }
      if (packBody.position.y < -14 && state !== 'drop' && state !== 'sealed') {
        pack.visible = false;
        if (packBody.world) world.removeBody(packBody);
      }

      // 빛
      flashT += dt;
      const fl = Math.max(0, 1 - flashT / 0.7);
      flash.material.opacity = fl * fl;
      flash.scale.setScalar(1 + (1 - fl) * 7);
      shock.material.opacity = fl * fl * 0.7;
      shock.scale.setScalar(0.4 + (1 - fl) * 3.2);
      shock.quaternion.copy(camera.quaternion);
      sparks.forEach((p) => {
        if (p.life <= 0) {
          p.s.material.opacity = 0;
          return;
        }
        p.life -= dt;
        p.v.y -= 9 * dt;
        p.s.position.addScaledVector(p.v, dt);
        p.s.material.opacity = Math.min(1, p.life * 2);
      });

      // 빛기둥: 솟았다가 가늘어지며 사라집니다.
      pillarT += dt;
      const pk = clamp(pillarT / 1.4);
      pillar.visible = pk < 1 && !reducedMotion;
      if (pillar.visible) {
        pillarMat.uniforms.uOp.value = (pk < 0.12 ? pk / 0.12 : (1 - pk) / 0.88) * 0.85 * w.pack;
        pillarMat.uniforms.uW.value = 0.5 + 0.5 * (1 - pk);
        pillar.scale.set(1, 0.4 + 0.6 * Math.min(1, pk * 4), 1);
      }
      // 고른 카드 뒤 빛살
      revealT += dt;
      const wantRays = state === 'done' || (state === 'pick' && chosen && chosen.flipped) ? 0.16 : 0;
      raysOp += (wantRays - raysOp) * damp(2, dt);
      const pop = revealT < 1.4 ? Math.exp(-revealT * 2.2) * 0.9 : 0;
      rays.visible = !!chosen && raysOp + pop > 0.003;
      if (rays.visible) {
        rays.position.set(chosen.px.x, chosen.py.x, chosen.pz.x - 0.5);
        rays.scale.setScalar((portrait ? 0.75 : 1) * (1 + pop * 0.3));
        raysMat.uniforms.uRot.value = reducedMotion ? 0 : t * 0.12;
        raysMat.uniforms.uOp.value = (raysOp + pop) * w.pack;
      }

      // 카드
      let allLanded = true;
      if (state === 'pick' || state === 'done') pickT += dt;
      const inviting = state === 'choose' && !hovered;
      cards.forEach((c) => {
        if (state === 'open' && !c.live && openT >= c.launchAt) launch(c);
        if (!c.live) {
          allLanded = false;
          return;
        }
        const isChosen = chosen === c;
        if (c.fall) {
          // 고르지 않은 카드: 뒷면 그대로 고른 카드 양옆 조금 아래로 내려앉아 함께 머뭅니다.
          const go = pickT > c.fall.delay;
          const sd = c.fall.side;
          spring(c.px, go ? sd * (portrait ? 1.42 : 2.2) : c.slot.x, 30, 9, dt);
          spring(c.py, go ? (portrait ? -0.75 : -0.55) : c.slot.y, 30, 9, dt);
          spring(c.pz, go ? -0.7 : c.slot.z, 30, 9, dt);
          spring(c.ry, Math.PI + (go ? sd * 0.18 : 0), 40, 9, dt);
          spring(c.rx, 0, 40, 9, dt);
          spring(c.rz, go ? -sd * 0.14 : c.slotRz, 30, 9, dt);
          spring(c.sc, go ? (portrait ? 0.82 : 1.2) : c.slotSc, 40, 10, dt);
          c.tiltX += (0 - c.tiltX) * damp(8, dt);
          c.tiltY += (0 - c.tiltY) * damp(8, dt);
        } else {
          const isHover = hovered === c;
          // 고른 카드는 포인터 쪽으로 살짝 기울고, 고르기 전에는 손댄 카드만 기웁니다.
          const follow = isChosen && state === 'done';
          const wantX = isHover ? c.tx : follow ? -pointer.y * 0.14 : 0;
          const wantY = isHover ? c.ty : follow ? pointer.x * 0.2 : 0;
          c.tiltX += (wantX - c.tiltX) * damp(8, dt);
          c.tiltY += (wantY - c.tiltY) * damp(8, dt);
          // 고르기 전에는 세 장이 차례로 살짝 들썩이며 눌러 보라고 손짓합니다.
          let hop = 0;
          if (inviting && !reducedMotion) {
            const ph = (openT * 0.8 - c.i * 0.22) % 2.4;
            hop = ph > 0 && ph < 0.5 ? Math.sin((ph / 0.5) * Math.PI) * 0.12 : 0;
          }
          const lift = isHover ? 1 : 0;
          const tx = isChosen ? 0 : c.slot.x;
          const ty = isChosen ? (portrait ? 0.3 : 0.08) : c.slot.y + hop + lift * 0.14;
          const tz = isChosen ? 0.7 : c.slot.z + lift * 0.4;
          const tsc = isChosen ? (portrait ? 1.7 : BIG) : c.slotSc * (1 + lift * 0.05);
          spring(c.px, tx, isChosen ? 40 : 55, 10, dt);
          spring(c.py, ty, isChosen ? 40 : 55, 10, dt);
          spring(c.pz, tz, 50, 10, dt);
          if (isChosen && !c.flipped && pickT > 0.5) {
            c.flipped = true;
            revealT = 0;
            burst(tmpV.set(c.px.x, c.py.x, c.pz.x + 0.3), 1.4);
          }
          // 뒤집히기 직전, 고른 카드가 힘을 모으듯 떨립니다.
          if (isChosen && !c.flipped && !reducedMotion) {
            const ch = clamp((pickT - 0.15) / 0.35);
            c.px.x += Math.sin(t * 90) * 0.012 * ch;
            c.py.x += Math.cos(t * 77) * 0.01 * ch;
          }
          spring(c.ry, (c.flipped ? 0 : Math.PI) + c.tiltY, c.flipped ? 60 : 70, 8, dt);
          spring(c.rx, 0, 60, 10, dt);
          spring(c.rz, isChosen ? (state === 'done' && !reducedMotion ? Math.sin(t * 0.7) * 0.025 : 0) : c.slotRz - hop * 0.15, 60, 9, dt);
          spring(c.sc, tsc, 70, 11, dt);
          if (Math.abs(c.py.x - c.slot.y) > 0.15 && !isChosen) allLanded = false;
        }
        c.g.position.set(c.px.x, c.py.x, c.pz.x);
        c.g.rotation.set(c.tiltX + c.rx.x, c.ry.x, c.rz.x);
        c.g.scale.setScalar(Math.max(0.01, c.sc.x));
        for (const m of [c.mat, c.backMat]) {
          m.uniforms.uTime.value = t;
          m.uniforms.uOpacity.value = w.pack;
        }
        c.edgeMat.opacity = c.capMat.opacity = w.pack;
        const tilt = (m, sx) => m.uniforms.uTilt.value.set(sx * (Math.sin(c.ry.x) * 0.6 + c.tiltY) + pointer.x * 0.35, c.tiltX + pointer.y * 0.35);
        tilt(c.mat, 1);
        tilt(c.backMat, -1);
      });
      if (state === 'open' && allLanded && openT > 1.1) setState('choose');
      if (state === 'pick' && pickT > 1.15) {
        setState('done');
        onReveal();
      }
    },
    pointerDown(screen, ray, project) {
      if (weight < 0.6 || state !== 'sealed') return false;
      const rc = packScreenRect(project);
      if (screen.x < rc.x0 || screen.x > rc.x1 || screen.y < rc.y0 || screen.y > rc.y1) return false;
      dragging = true;
      dragStart = screen.x;
      tearStart = tear;
      packW = rc.x1 - rc.x0;
      return true;
    },
    pointerMove(screen) {
      if (!dragging || tearAuto) return;
      tear = Math.max(tear, tearStart + (Math.abs(screen.x - dragStart) / Math.max(60, packW)) * 1.2);
    },
    pointerUp(t, moved) {
      if (!dragging) return;
      dragging = false;
      if (moved < 10 || tear > 0.55) tearAuto = true;
    },
    pointerTap(screen, project, ray) {
      if (weight < 0.6) return false;
      if (state !== 'choose' && state !== 'done') return false;
      const h = hitCard(ray);
      if (!h) return false;
      if (state === 'choose') pick(h.c);
      else if (h.c === chosen) window.open(SIGNUP_URL, '_blank', 'noopener');
      return true;
    },
    // 고른 카드 앞면에 그려진 표시의 세 점(꼭짓점, 왼쪽 아래, 오른쪽 아래)의 장면 속 위치와 점 반지름.
    // 고르기 전이면 null을 돌려줍니다.
    markPoints(out) {
      if (state !== 'done' || !chosen) return null;
      const P = [[200, 130], [116, 298], [284, 298]];
      P.forEach(([px, py], i) => {
        chosen.g.localToWorld(out[i].set((px / 400 - 0.5) * CARD_W, (0.5 - py / 560) * CARD_H, THICK / 2 + 0.01));
      });
      return (21 / 400) * CARD_W * chosen.g.scale.x;
    },
    // 고른 카드가 화면에서 차지하는 영역(키보드용 가입 링크를 그 위에 겹칩니다)
    chosenRect(project) {
      if (state !== 'done' || !chosen) return null;
      const pts = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([x, y]) =>
        project(chosen.g.localToWorld(tmpV.set((x * CARD_W) / 2, (y * CARD_H) / 2, 0)))
      );
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
    },
    hoverable(screen, project, ray, isMouse) {
      hovered = null;
      packHover = false;
      if (weight < 0.6 || !ready) return false;
      if (state === 'sealed') {
        const rc = packScreenRect(project);
        packHover = screen.x > rc.x0 && screen.x < rc.x1 && screen.y > rc.y0 && screen.y < rc.y1;
        return packHover;
      }
      if (!isMouse || (state !== 'choose' && state !== 'done')) return false;
      const h = hitCard(ray);
      if (!h || (state === 'done' && h.c !== chosen)) return false;
      hovered = h.c;
      const u = (h.back ? 1 - h.uv.x : h.uv.x) - 0.5;
      const v = h.uv.y - 0.5;
      h.c.tx = -v * 0.5;
      h.c.ty = u * 0.6;
      return true;
    },
    pointerLeave() {
      hovered = null;
      packHover = false;
    },
  };
}
let packW = 200;
