import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { holoMaterial, fontsReady, CARD_W, CARD_H } from '../holo.js';
import { packTextures, cardFrontTextures, cardBackTextures, ALL_TEXT, PACK_W, PACK_H } from '../art.js';
import { glowSprite, ring, beam, setBeam, rng, clamp, damp } from '../util.js';
import { createGlints, createDust, createConfetti } from './burst.js';

// 팩 그림(코드로 그린 "FIRST LIGHT · 첫 관측") 비율에 맞춘 크기
const PH = 3.4;
const PW = PH * (PACK_W / PACK_H);
const TEAR_Y = PH / 2 - 0.058 * PH; // 팩 위쪽 뜯는 선(이음매 바로 아래)
const FLOOR = -PH / 2;
const COUNT = 3;
const BIG = 1.85; // 고른 카드 크기
// 팩 그림 위의 점(0~1 비율)을 팩 좌표로
const texX = (u) => (u - 0.5) * PW;
const texY = (v) => (0.5 - v) * PH;
const CRIMP = 0.021 * PH; // 위아래 이음매 띠 높이(그림의 38px 띠와 맞춤)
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
    const band = THREE.MathUtils.smoothstep(Math.abs(y), PH / 2 - CRIMP - 0.012, PH / 2 - CRIMP + 0.012);
    const ridge = band * 0.004 * (0.5 + 0.5 * Math.cos((x / 0.03) * Math.PI * 2));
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
  let packArt = null; // 가루 색을 뽑을 팩 그림(캔버스)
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

  // 팩 그림 속 별(꼭짓점)에서 새어 나오는 빛
  const STAR_V = 520 / PACK_H;
  const leak = glowSprite('#ffffff', 0.9, 0);
  leak.position.set(texX(0.5), texY(STAR_V), bulge(0, texY(STAR_V)) + 0.04);
  leak.renderOrder = 9;
  pack.add(leak);

  // 팩 위 반짝임: 큰 마크의 꼭짓점·고리, 모서리 장식, 제목, 먼 별 위에서 가끔 별빛이 맺힙니다.
  const glintSpots = (() => {
    const u = 1129;
    const at = (x, y, jx = 0, jy = 0) => ({ x: texX(x / PACK_W), y: texY(y / PACK_H), z: bulge(texX(x / PACK_W), texY(y / PACK_H)) + 0.05, jx, jy });
    const sx = PACK_W / 2;
    return [
      at(sx, 520), at(sx, 520),
      at(sx - 0.232 * u, 520 + 0.432 * u), at(sx + 0.232 * u, 520 + 0.432 * u),
      at(46, 136), at(PACK_W - 46, 136), at(46, PACK_H - 126), at(PACK_W - 46, PACK_H - 126),
      at(sx, 1300, PW * 0.6, 0.1), at(sx, 1300, PW * 0.6, 0.1),
      at(sx, 1196), at(sx - 262, 330), at(sx + 262, 330),
      at(sx, 900, PW * 0.8, PH * 0.6),
    ];
  })();
  const glints = createGlints(pack, glintSpots, { count: 5, size: 0.42 });

  // 팩 그림은 코드로 그립니다: 검은 은박 위의 연주시차 그림. 색은 흰 빛이 은박에서 갈라질 때만 나옵니다.
  function buildPack() {
    const art = packTextures();
    // 넓은 광택(glare)은 검은 팩을 뿌옇게 덮으므로 약하게, 대신 잘게 반짝이는 은가루(sparkle)를 켭니다.
    packMat = holoMaterial(art.map, art.mask, { foil: 0.8, tint: '#e9ebf0', sparkle: 0.9, glare: 0.25 });
    packArt = art.map.image;
    packMat.uniforms.uSize.value.set(PW, PH);
    lower.add(
      new THREE.Mesh(pillow(-PH / 2, TEAR_Y, true, lowerCenter), packMat),
      new THREE.Mesh(pillow(-PH / 2, TEAR_Y, false, lowerCenter), packMat)
    );
    strip.add(
      new THREE.Mesh(pillow(TEAR_Y, PH / 2, true, stripCenter), packMat),
      new THREE.Mesh(pillow(TEAR_Y, PH / 2, false, stripCenter), packMat)
    );
  }

  // ---------- 카드 세 장: 뒷면의 별만 다르고 모두 $5 크레딧 ----------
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
  const cards = [0, 1, 2].map((i) => {
    const g = new THREE.Group();
    g.visible = false;
    group.add(g);
    return {
      g, i, mat: null, backMat: null, front: null, back: null, edgeMat: null, sheen: null, sheenT: 9,
      px: S(), py: S(), pz: S(), ry: S(Math.PI), rx: S(), rz: S(), sc: S(0),
      tx: 0, ty: 0, tiltX: 0, tiltY: 0, flipped: false, live: false, launchAt: 0,
      slot: new THREE.Vector3(), slotRz: 0, slotSc: 1, fall: null,
    };
  });

  // 뒤집힐 때 카드를 한 번 훑는 흰 빛 띠: 가장자리에서 무지개로 갈라집니다.
  function sheenMaterial() {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uK: { value: 0 }, uOp: { value: 1 } },
      vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform float uK; uniform float uOp; varying vec2 vUv;
        float rrect(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
        float band(float x, float c, float w) { float d = (x - c) / w; return exp(-d * d); }
        void main() {
          vec2 p = (vUv - 0.5) * vec2(${CARD_W.toFixed(3)}, ${CARD_H.toFixed(3)});
          float inside = 1.0 - smoothstep(-0.006, 0.0, rrect(p, vec2(${(CARD_W / 2).toFixed(3)}, ${(CARD_H / 2).toFixed(3)}), ${((26 / 400) * CARD_W).toFixed(4)}));
          float x = vUv.x + (vUv.y - 0.5) * 0.5;
          float c = mix(-0.55, 1.55, uK);
          vec3 col = vec3(band(x, c - 0.04, 0.06), band(x, c, 0.06), band(x, c + 0.04, 0.06));
          col += vec3(band(x, c, 0.016)) * 0.5;
          gl_FragColor = vec4(col * 0.36 * sin(3.14159 * uK) * inside * uOp, 1.0);
        }`,
    });
  }

  let frontArt = null;
  function dressCard(c) {
    if (c.front) return;
    frontArt = frontArt || cardFrontTextures();
    const back = cardBackTextures(c.i);
    // 검은 유리판에 은빛 음각: 색은 기울일 때 은박에서 갈라지는 빛뿐입니다.
    // 넓고 흐린 광택(glare)은 화면을 뿌옇게 만들어 약하게 둡니다.
    c.mat = holoMaterial(frontArt.map, frontArt.mask, { foil: 0.8, tint: '#ffffff', sparkle: 0, glare: 0.3 });
    c.backMat = holoMaterial(back.map, back.mask, { foil: 0.9, tint: '#ffffff', sparkle: 0, glare: 0.4 });
    c.front = new THREE.Mesh(cardGeo, c.mat);
    c.front.position.z = THICK / 2 + 0.002;
    c.back = new THREE.Mesh(cardGeo, c.backMat);
    c.back.rotation.y = Math.PI;
    c.back.position.z = -THICK / 2 - 0.002;
    c.front.userData.card = c.back.userData.card = c;
    c.sheen = new THREE.Mesh(cardGeo, sheenMaterial());
    c.sheen.position.z = THICK / 2 + 0.006;
    c.sheen.visible = false;
    const capMat = new THREE.MeshBasicMaterial({ color: '#07070a', transparent: true });
    c.edgeMat = new THREE.MeshStandardMaterial({ color: '#c9c9cf', metalness: 1, roughness: 0.3, transparent: true });
    c.edge = new THREE.Mesh(edgeGeo, [capMat, c.edgeMat]);
    c.capMat = capMat;
    c.g.add(c.edge, c.front, c.back, c.sheen);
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
  // 개봉할 때 팩이 부서지는 가루와 축포 꽃가루
  const dust = createDust(group);
  const confetti = createConfetti(group);
  const tmpM = new THREE.Matrix4();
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
  let sprayAt = 0;

  // ---------- 상태 ----------
  let state = 'idle';
  let ready = false;
  let building = false;
  let weight = 0;
  let portrait = false;
  let pf = 1;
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

  function setState(s) {
    state = s;
    onState(s);
  }

  async function prepare() {
    if (ready || building) return;
    building = true;
    await fontsReady(ALL_TEXT);
    buildPack();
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
    dust.reset();
    confetti.reset();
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
      c.sheenT = 9;
      if (c.sheen) c.sheen.visible = false;
    });
    setState('sealed');
  }

  // 세 장을 부채꼴로 나란히 놓습니다.
  function layoutSlots() {
    // 세로 화면에서는 화면 너비에 맞춰 카드를 키웁니다(pf: 좁은 전화 1 ~ 넓은 세로 화면 1.7).
    // 커진 만큼 조금 내려, 위 머리띠와 아래 글 사이 한가운데에 오게 합니다.
    const gap = portrait ? 1.36 * pf : 2.68;
    const sc = portrait ? 0.94 * pf : 1.86;
    cards.forEach((c) => {
      const k = c.i - 1;
      c.slot.set(k * gap, (portrait ? 0.45 - (pf - 1) : 0.12) - Math.abs(k) * 0.1, 0.25 - Math.abs(k) * 0.12);
      c.slotRz = -k * 0.06;
      c.slotSc = sc;
    });
  }

  function open() {
    setState('open');
    openT = 0;
    tearLine.visible = tearSpark.visible = tearGlow.visible = false;
    glints.hide();
    // 다 뜯기는 순간 팩이 통째로 가루가 되어 사방으로 팡 흩어지고, 위로는 꽃가루가 터져 오릅니다.
    group.updateMatrixWorld(true);
    tmpM.copy(group.matrixWorld).invert().multiply(pack.matrixWorld);
    pack.getWorldPosition(tmpV);
    group.worldToLocal(tmpV);
    const center = tmpV.clone();
    pack.visible = false;
    if (!reducedMotion) {
      dust.fire({ toLocal: tmpM, w: PW, h: PH, img: packArt, surf: bulge, center: center.clone().add(new THREE.Vector3(0, PH * 0.12 * packSize, 0)), tearY: TEAR_Y });
      confetti.fire(center.clone().add(new THREE.Vector3(0, PH * 0.2 * packSize, 0.3)), 1);
    }
    burst(center.clone().add(new THREE.Vector3(0, 0, 0.3)), 1.3);
    pillar.position.set(center.x, center.y - 0.1, 0.1);
    pillarT = 0.25; // 빛기둥은 짧게만(가루가 주인공)
    layoutSlots();
    // 세 장이 한 묶음으로 팩 입구에서 올라온 뒤 부채꼴로 펼쳐집니다(실제 팩에서 카드를 꺼내듯).
    cards.forEach((c) => {
      c.launchAt = 0.24; // 팡 터진 직후, 흩어지는 가루 속에서 카드가 떠오릅니다.
    });
  }

  function launch(c) {
    const k = c.i - 1;
    c.live = true;
    c.g.visible = true;
    c.px.x = k * 0.02;
    c.py.x = 0.2;
    c.pz.x = k * 0.012;
    c.px.v = 0;
    c.py.v = 0;
    c.pz.v = 0;
    c.ry.x = Math.PI;
    c.ry.v = 0;
    c.rz.x = 0;
    c.rx.x = 0;
    c.sc.x = c.slotSc * 0.88;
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
    // 가로 화면: 글이 아래 가운데에 오므로 장면을 위로 올리고(offY), 세 장이 화면 폭을 넉넉히 채우게 가깝게 둡니다.
    camera: { pos: [0, 0.35, 9.5], target: [0, 0.1, 0], center: true, offY: 0.14, offYP: 0.15, fitW: 8.1, fitWP: 4.7, fitH: 4.6, fitHP: 7.6 },
    action,
    get state() {
      return state;
    },
    update({ w, t, dt, camera, pointer, portrait: pt, shift, viewH, reduced, width = 1, height = 1 }) {
      // 세로 화면에서 실제로 보이는 너비(전화는 약 4.7, 넓을수록 큼)에 맞춘 카드 배율
      const nf = pt ? clamp((Math.max(4.7, (10 * width) / height) * 0.84) / 3.94, 1, 1.7) : 1;
      if (Math.abs(nf - pf) > 0.01) {
        pf = nf;
        layoutSlots();
      }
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
      // 가로 화면에서는 카메라가 가까워졌으므로 조금 작게 둡니다(아래 글과 겹치지 않게).
      packSize += ((sealed ? (portrait ? 1.5 : 1.02) : 1) - packSize) * damp(4, dt);
      pack.scale.setScalar((sealed ? 0.94 + 0.06 * ap : 1) * packSize);

      // 절취선의 작은 빛: 저마다 다른 때에 잠깐 생겼다 사라집니다.
      const twinkleOn = sealed && !dragging && tear < 0.01 ? w.pack * ap : 0;
      twinkles.forEach((k) => {
        const v = reducedMotion ? 0.35 : Math.max(0, Math.sin(t * k.sp + k.ph)) ** 10;
        k.s.material.opacity = v * twinkleOn;
        k.s.scale.setScalar(0.12 + v * 0.14);
      });
      backGlow.position.set(pack.position.x, pack.position.y, -0.6);
      const want = state === 'sealed' ? (0.05 + (packHover ? 0.03 : 0)) * ap : state === 'done' ? 0.2 : 0;
      backGlow.material.opacity += (want * w.pack - backGlow.material.opacity) * damp(4, dt);
      // 몇 초마다 광택이 팩 위를 한 번 훑고 지나갑니다.
      if (t > glintAt + 1.2) glintAt = t + 3.5 + r() * 2.5;
      const gk = clamp((t - glintAt) / 1.1);
      const glint = reducedMotion || gk <= 0 || gk >= 1 ? 0 : (gk - 0.5) * 2.6;
      if (packMat) {
        packMat.uniforms.uTime.value = t;
        packMat.uniforms.uTilt.value.set(pack.rotation.y * 0.8 + pointer.x * 0.2 + glint, pack.rotation.x * 0.8 + pointer.y * 0.2 - glint * 0.4);
        packMat.uniforms.uOpacity.value = w.pack * ap;
      }
      // 팩 그림 속 별의 빛
      // 가만히 있을 때는 끄고(뿌옇게 보임), 뜯기 시작하면 틈에서 빛이 샙니다.
      leak.material.opacity = sealed ? Math.min(1, tear) * 0.3 * w.pack * ap : 0;
      leak.scale.setScalar(0.6 + Math.min(1, tear) * 0.35);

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

      glints.update(t, dt, sealed && !dragging && !tearAuto && tear < 0.01 && !reducedMotion ? w.pack * ap : 0);
      dust.update(dt, w.pack, innerHeight * Math.min(devicePixelRatio, 1.5));
      confetti.update(dt, w.pack);

      // 빛
      flashT += dt;
      // 번쩍임은 짧고 작게(넓게 퍼지면 화면이 뿌옇게 됨), 충격파 고리는 또렷하게 멀리 퍼집니다.
      const fl = Math.max(0, 1 - flashT / 0.35);
      flash.material.opacity = fl * fl * 0.85;
      flash.scale.setScalar(1 + (1 - fl) * 3.5);
      const sk = Math.max(0, 1 - flashT / 0.8);
      shock.material.opacity = sk * sk * 0.9;
      shock.scale.setScalar(0.4 + (1 - sk) * 5.5);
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
          spring(c.px, go ? sd * (portrait ? 1.42 * pf : 2.2) : c.slot.x, 30, 9, dt);
          spring(c.py, go ? (portrait ? -0.75 * pf : -0.55) : c.slot.y, 30, 9, dt);
          spring(c.pz, go ? -0.7 : c.slot.z, 30, 9, dt);
          spring(c.ry, Math.PI + (go ? sd * 0.18 : 0), 40, 9, dt);
          spring(c.rx, 0, 40, 9, dt);
          spring(c.rz, go ? -sd * 0.14 : c.slotRz, 30, 9, dt);
          spring(c.sc, go ? (portrait ? 0.82 * pf : 1.2) : c.slotSc, 40, 10, dt);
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
          // 팩에서 막 나올 때는 세 장이 한 묶음으로(살짝 어긋난 채) 올라옵니다.
          const stacked = state === 'open' && openT < 0.8;
          const kk = c.i - 1;
          const tx = isChosen ? 0 : stacked ? kk * 0.07 : c.slot.x;
          const ty = isChosen ? (portrait ? 0.3 - (pf - 1) * 0.9 : 0.2) : stacked ? c.slot.y + (portrait ? 0.7 : 1.0) : c.slot.y + hop + lift * 0.14;
          const tz = isChosen ? 0.7 : stacked ? 0.3 + kk * 0.03 : c.slot.z + lift * 0.4;
          const tsc = isChosen ? (portrait ? 1.7 * pf : BIG) : stacked ? c.slotSc * 0.88 : c.slotSc * (1 + lift * 0.05);
          spring(c.px, tx, isChosen ? 40 : 55, 10, dt);
          spring(c.py, ty, isChosen ? 40 : 55, 10, dt);
          spring(c.pz, tz, 50, 10, dt);
          if (isChosen && !c.flipped && pickT > 0.5) {
            c.flipped = true;
            c.sheenT = 0;
          }
          // 뒤집히기 직전, 고른 카드가 힘을 모으듯 떨립니다.
          if (isChosen && !c.flipped && !reducedMotion) {
            const ch = clamp((pickT - 0.15) / 0.35);
            c.px.x += Math.sin(t * 90) * 0.012 * ch;
            c.py.x += Math.cos(t * 77) * 0.01 * ch;
          }
          spring(c.ry, (c.flipped ? 0 : Math.PI) + c.tiltY, c.flipped ? 60 : 70, 8, dt);
          spring(c.rx, 0, 60, 10, dt);
          spring(c.rz, isChosen ? 0 : stacked ? -kk * 0.025 : c.slotRz - hop * 0.15, 60, 9, dt);
          spring(c.sc, tsc, 70, 11, dt);
          if ((stacked || Math.abs(c.py.x - c.slot.y) > 0.15 || Math.abs(c.px.x - c.slot.x) > 0.1) && !isChosen) allLanded = false;
        }
        c.g.position.set(c.px.x, c.py.x, c.pz.x);
        c.g.rotation.set(c.tiltX + c.rx.x, c.ry.x, c.rz.x);
        c.g.scale.setScalar(Math.max(0.01, c.sc.x));
        for (const m of [c.mat, c.backMat]) {
          // 시간에 따라 무지갯빛이 저절로 흐르지 않게 둡니다(가만히 있어도 빛이 일렁여 보임). 기울일 때만 변합니다.
          m.uniforms.uTime.value = 0;
          m.uniforms.uOpacity.value = w.pack;
        }
        c.edgeMat.opacity = c.capMat.opacity = w.pack;
        // 뒤집힌 직후 빛 띠가 한 번 훑고 지나가며, 그동안 은박의 무지갯빛도 함께 흐릅니다.
        c.sheenT += dt;
        const sk = clamp((c.sheenT - 0.12) / 0.95);
        c.sheen.visible = c.flipped && !reducedMotion && sk > 0 && sk < 1;
        c.sheen.material.uniforms.uK.value = sk;
        c.sheen.material.uniforms.uOp.value = w.pack;
        const sweep = c.sheen.visible ? (sk - 0.5) * 2.2 : 0;
        const tilt = (m, sx) => m.uniforms.uTilt.value.set(sx * (Math.sin(c.ry.x) * 0.6 + c.tiltY) + pointer.x * 0.35 + sweep, c.tiltX + pointer.y * 0.35 - sweep * 0.3);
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
