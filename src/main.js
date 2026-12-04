import * as THREE from 'three';
import './style.css';
import { createBackdrop } from './backdrop.js';
import { createLogo } from './acts/logo.js';
import { studioEnvironment } from './look.js';
import { createPack } from './acts/pack.js';
import { createFlow, FEATURED } from './acts/flow.js';
import { iconSVG } from './icons.js';
import { createPieces } from './acts/pieces.js';
import { createEnding } from './acts/ending.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { LABELS, clamp, smooth, damp } from './util.js';

// 새로 고침해도 항상 맨 위, 인트로부터 시작합니다.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
scrollTo(0, 0);

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---------- 렌더러 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setClearColor('#05060a', 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
const scene = new THREE.Scene();
// 후처리 경로에서도 색이 바르게 나오도록 배경색은 장면 배경으로 둡니다.
scene.background = new THREE.Color('#05060a');
scene.environment = studioEnvironment(renderer);
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const TAN = Math.tan(THREE.MathUtils.degToRad(45 / 2));

// 빛나는 부분만 번지게 하는 블룸 후처리
// 후처리를 거치면 렌더러의 기본 안티앨리어싱이 꺼지므로, 다중 샘플 렌더 타깃을 직접 씁니다.
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: coarse ? 2 : 4 })
);
composer.addPass(new RenderPass(scene, camera));
// 인트로에서만 켜는 잔상 효과
const afterimage = new AfterimagePass(0.96);
composer.addPass(afterimage);
// 기본 잔상 셰이더는 색 채널마다 따로 잘라 내서 사라지는 빛 가장자리에 붉은 테가 남습니다.
// 밝기 하나로 부드럽게 지우도록 바꿉니다.
afterimage.compFsMaterial.fragmentShader = /* glsl */ `
  uniform float damp;
  uniform sampler2D tOld;
  uniform sampler2D tNew;
  varying vec2 vUv;
  void main() {
    vec4 o = texture2D(tOld, vUv) * damp;
    float m = max(o.r, max(o.g, o.b));
    o *= smoothstep(0.012, 0.05, m);
    gl_FragColor = max(texture2D(tNew, vUv), o);
  }
`;
afterimage.compFsMaterial.needsUpdate = true;
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), coarse ? 0.5 : 0.6, 0.55, 0.9);
composer.addPass(bloom);
composer.addPass(new OutputPass());

// 우주 대신 스튜디오 조명 같은 배경
const backdrop = createBackdrop();
scene.add(backdrop.mesh);

// ---------- 구간(막) ----------
const packBtn = document.getElementById('pack-btn');
const packSec = document.getElementById('pack');
const packHint = document.getElementById('pack-hint');
const cardLink = document.getElementById('card-link');
const PACK_LABEL = {
  idle: '팩 준비 중',
  drop: '팩 준비 중',
  sealed: '팩 열기',
  open: '여는 중',
  choose: '대신 골라 주기',
  pick: '뒤집는 중',
  done: '골랐어요',
};
const PACK_HINT = {
  sealed: '팩을 눌러서 열어 보세요.',
  open: '카드가 나오고 있어요.',
  choose: '세 장 중 한 장만 뒤집을 수 있어요. 마음에 드는 카드를 눌러 보세요.',
};
const pack = createPack({
  onState(state) {
    packBtn.textContent = PACK_LABEL[state];
    packBtn.disabled = state !== 'sealed' && state !== 'choose';
    if (PACK_HINT[state]) packHint.textContent = PACK_HINT[state];
    packSec.dataset.state = state;
  },
  // 고른 카드가 뒤집히면 가입 안내가 나타나고, 카드 자체가 가입 버튼이 됩니다.
  onReveal() {
    packSec.classList.add('revealed');
    cardLink.hidden = false;
  },
});
packBtn.addEventListener('click', () => pack.action());

// 대표 서비스: 한 창이 묻기 → 만들기 → 내보내기로 변신합니다.
const flow = createFlow({ scene, reduced });
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = iconSVG(el.dataset.icon, 24)));
document.querySelector('[data-flow="next"]').addEventListener('click', () => flow.nextQuestion());
document.querySelector('[data-flow="rollback"]').addEventListener('click', () => flow.rollback());
const themeBtns = [...document.querySelectorAll('[data-theme]')];
themeBtns.forEach((b) =>
  b.addEventListener('click', () => {
    flow.setTheme(+b.dataset.theme);
    themeBtns.forEach((x) => x.classList.toggle('on', x === b));
  })
);
// 나머지 서비스: 시점이 맞으면 로고로 모이는 조각
const pieces = createPieces({ scene, reduced, featured: FEATURED });
const acts = [
  { id: 'hero', camera: { pos: [0, 0, 10.5], target: [0, 0, 0], offX: 0, offY: 0.21, offYP: 0.22, center: true, fitW: 7, fitWP: 6.2, fitH: 5.9 } },
  flow,
  pieces,
  pack,
  { id: 'cta', camera: { pos: [0, 0, 10.5], target: [0, 0, 0], offX: 0, offY: 0.22, offYP: 0.24, center: true, fitW: 7, fitH: 6.6 } },
];
scene.add(pack.group);
const logo = createLogo({ scene, reduced });
// 고른 카드의 표시가 빛 구슬이 되어 마지막 로고로 돌아가는 끝맺음
const ending = createEnding({ scene, pack, logo, reduced });
acts[0].camera.fitH = logo.fitH;
acts[0].camera.fitWP = logo.fitWP;
acts[acts.length - 1].camera.fitH = logo.fitH + 0.7;
document.body.classList.toggle('intro', !logo.intro.ui);
// 스크롤·클릭·키 입력이 있으면 인트로를 빨리 감습니다.
for (const ev of ['wheel', 'keydown', 'touchmove']) addEventListener(ev, () => logo.skip(), { passive: true });
// 셰이더를 미리 컴파일해 로고가 굳는 순간 끊기지 않게 합니다.
renderer.compile(scene, camera);
const sections = Object.fromEntries([...document.querySelectorAll('[data-act]')].map((el) => [el.dataset.act, el]));
const steps = Object.fromEntries(
  Object.entries(sections).map(([id, el]) => [id, [...el.querySelectorAll('.step')]])
);
const W = {};
const P = {};
// 고정 무대가 화면에서 얼마나 밀려나 있는지(화면 높이 단위). 3D가 글과 함께 움직이게 합니다.
const S = {};
const stageEls = {};
for (const a of acts) {
  W[a.id] = 0;
  P[a.id] = 0;
  S[a.id] = 0;
  stageEls[a.id] = sections[a.id].querySelector('.stage');
}
let viewH = 1;

function measure() {
  const vh = innerHeight;
  for (const a of acts) {
    const r = sections[a.id].getBoundingClientRect();
    const enter = smooth((vh * 0.7 - r.top) / (vh * 0.45));
    const exit = smooth((r.bottom - vh * 0.3) / (vh * 0.45));
    W[a.id] = Math.min(enter, exit);
    P[a.id] = clamp(-r.top / Math.max(1, r.height - vh));
    const st = stageEls[a.id];
    S[a.id] = st ? st.getBoundingClientRect().top / vh : 0;
  }
}

// 구간 안의 단계 문장 바꾸기
const stepState = {};
function updateSteps() {
  for (const [id, list] of Object.entries(steps)) {
    if (!list.length) continue;
    const idx = Math.min(list.length - 1, Math.floor(P[id] * list.length * 0.999));
    if (stepState[id] === idx) continue;
    stepState[id] = idx;
    list.forEach((el, i) => el.classList.toggle('on', i === idx));
    sections[id].dataset.step = idx;
  }
}

// ---------- 카메라 ----------
const camPos = new THREE.Vector3(0, 0, 12);
const camTarget = new THREE.Vector3();
const blendPos = new THREE.Vector3();
const blendTarget = new THREE.Vector3();
const off = { x: 0, y: 0 };
const pushDir = new THREE.Vector3();
const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
let width = 1;
let height = 1;
let portrait = false;

function resize() {
  width = innerWidth;
  height = innerHeight;
  portrait = width / height < 0.85;
  renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.75 : 2));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  backdrop.uniforms.uPR.value = renderer.getPixelRatio();
  backdrop.uniforms.uRes.value.set(width * renderer.getPixelRatio(), height * renderer.getPixelRatio());
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(width, height);
  bloom.resolution.set(width / 2, height / 2);
}
addEventListener('resize', resize);
resize();

function updateCamera(dt) {
  let sum = 0;
  blendPos.set(0, 0, 0);
  blendTarget.set(0, 0, 0);
  let ox = 0;
  let oy = 0;
  let fitW = 0;
  let fitH = 0;
  for (const a of acts) {
    const w = W[a.id];
    if (w <= 0) continue;
    const c = a.camera;
    blendPos.x += c.pos[0] * w; blendPos.y += c.pos[1] * w; blendPos.z += c.pos[2] * w;
    blendTarget.x += c.target[0] * w; blendTarget.y += c.target[1] * w; blendTarget.z += c.target[2] * w;
    ox += (portrait || c.center ? 0 : c.offX) * w;
    oy += (portrait ? c.offYP ?? c.offY : c.center ? c.offY : 0) * w;
    fitW += (portrait ? c.fitWP || 8.4 : c.fitW || 9.2) * w;
    fitH += (c.fitH || 7.6) * w;
    sum += w;
  }
  if (sum < 1e-3) return;
  blendPos.divideScalar(sum);
  blendTarget.divideScalar(sum);
  ox /= sum;
  oy /= sum;
  fitW /= sum;
  fitH /= sum;

  // 3D가 차지할 영역에 장면이 들어가도록 카메라를 뒤로 뺍니다.
  const dist = blendPos.distanceTo(blendTarget);
  const visW = 2 * TAN * camera.aspect * dist;
  const visH = 2 * TAN * dist;
  const k = Math.max(1, fitW / (visW * (1 - 2.7 * Math.abs(ox))), fitH / (visH * (1 - 1.6 * Math.abs(oy))));
  blendPos.sub(blendTarget).multiplyScalar(k).add(blendTarget);

  // 시차: 포인터(또는 기울기)를 따라 카메라가 옆으로 움직이고, 시선은 진짜 별을 향합니다.
  // 조각 장면에서는 시점이 많이 흔들리면 로고가 맞춰지지 않으므로 작게 움직입니다.
  const amp = (W.pack > 0.5 ? 0.6 : W.pieces > 0.5 ? 0.25 : 1.5) * Math.sqrt(k) * (reduced ? 0.4 : 1);
  pointer.sx += (pointer.x - pointer.sx) * damp(3.5, dt);
  pointer.sy += (pointer.y - pointer.sy) * damp(3.5, dt);
  blendPos.x += pointer.sx * amp;
  blendPos.y += pointer.sy * amp * 0.6;

  camPos.lerp(blendPos, damp(5, dt));
  camTarget.lerp(blendTarget, damp(5, dt));
  off.x += (ox - off.x) * damp(5, dt);
  off.y += (oy - off.y) * damp(5, dt);
  camera.position.copy(camPos);
  if (logo.intro.push > 1e-3) {
    pushDir.subVectors(camTarget, camPos).normalize();
    camera.position.addScaledVector(pushDir, logo.intro.push);
  }
  camera.lookAt(camTarget);
  viewH = 2 * TAN * camera.position.distanceTo(camTarget);
  camera.setViewOffset(width, height, off.x * width, off.y * height, width, height);
}

// ---------- 이름표 ----------
const proj = new THREE.Vector3();
function project(v) {
  proj.copy(v).project(camera);
  return { x: (proj.x + 1) * 0.5 * width, y: (1 - proj.y) * 0.5 * height, z: proj.z };
}
function updateLabels() {
  for (const l of LABELS) {
    const a = l.alpha > 0.01 ? l.alpha : 0;
    if (a === 0) {
      if (l.shown !== 0) {
        l.el.style.opacity = 0;
        l.shown = 0;
      }
      continue;
    }
    const s = project(l.pos);
    if (s.z > 1) {
      l.el.style.opacity = 0;
      l.shown = 0;
      continue;
    }
    l.el.style.opacity = a.toFixed(3);
    l.el.style.transform = `translate(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px) translate(-50%, -50%)`;
    l.shown = 1;
  }
}

// ---------- 포인터 ----------
const raycaster = new THREE.Raycaster();
const ndc = new THREE.Vector2();
function rayAt(x, y) {
  ndc.set((x / width) * 2 - 1, -(y / height) * 2 + 1);
  raycaster.setFromCamera(ndc, camera);
  return raycaster.ray;
}
const interactive = [pack, pieces];
let captured = null;
let down = null;
let gyro = false;
let clock = 0;

canvas.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY, t: performance.now(), px: pointer.x, moved: 0 };
  const screen = { x: e.clientX, y: e.clientY };
  for (const a of interactive) {
    if (a.pointerDown && a.pointerDown(screen, rayAt(e.clientX, e.clientY), project)) {
      captured = a;
      canvas.setPointerCapture(e.pointerId);
      break;
    }
  }
});
canvas.addEventListener('pointermove', (e) => {
  const screen = { x: e.clientX, y: e.clientY };
  if (down) down.moved = Math.max(down.moved, Math.hypot(e.clientX - down.x, e.clientY - down.y));
  if (captured) {
    captured.pointerMove(screen, rayAt(e.clientX, e.clientY), clock);
    return;
  }
  if (e.pointerType === 'mouse') {
    if (!gyro) {
      pointer.x = (e.clientX / width) * 2 - 1;
      pointer.y = -((e.clientY / height) * 2 - 1);
    }
    let hot = false;
    for (const a of interactive) {
      if (a.hoverable && a.hoverable(screen, project, rayAt(e.clientX, e.clientY), true)) hot = true;
    }
    canvas.style.cursor = hot ? 'pointer' : '';
  } else if (down && !gyro) {
    pointer.x = clamp(down.px + ((e.clientX - down.x) / width) * 2.4, -1, 1);
  }
});
function endPointer(e, cancelled) {
  if (captured) {
    captured.pointerUp(clock, down ? down.moved : 99);
    captured = null;
  } else if (down && !cancelled && down.moved < 10 && performance.now() - down.t < 500) {
    const screen = { x: e.clientX, y: e.clientY };
    for (const a of interactive) {
      if (a.pointerTap && a.pointerTap(screen, project, rayAt(e.clientX, e.clientY))) break;
    }
  }
  down = null;
}
canvas.addEventListener('pointerup', (e) => endPointer(e, false));
canvas.addEventListener('pointercancel', (e) => endPointer(e, true));
canvas.addEventListener('pointerleave', () => {
  pack.pointerLeave();
  if (!gyro && !coarse) (pointer.x = 0), (pointer.y = 0);
});

// 폰 기울기로 시차 보기
let beta0 = null;
function onOrient(e) {
  if (e.gamma == null) return;
  gyro = true;
  if (beta0 === null) beta0 = e.beta;
  pointer.x = clamp(e.gamma / 28, -1, 1);
  pointer.y = clamp(-(e.beta - beta0) / 28, -1, 1);
}
const tiltBtn = document.getElementById('tilt');
if (coarse && window.DeviceOrientationEvent) {
  if (typeof DeviceOrientationEvent.requestPermission === 'function') {
    tiltBtn.hidden = false;
    tiltBtn.addEventListener('click', async () => {
      try {
        if ((await DeviceOrientationEvent.requestPermission()) === 'granted') {
          addEventListener('deviceorientation', onOrient);
          tiltBtn.hidden = true;
        }
      } catch {
        tiltBtn.hidden = true;
      }
    });
  } else {
    addEventListener('deviceorientation', onOrient);
  }
}

// ---------- 패널 조작 ----------
const dots = [...document.querySelectorAll('.dots button')];
dots.forEach((d) =>
  d.addEventListener('click', () => {
    const el = sections[d.dataset.go];
    const target = el.offsetTop + (d.dataset.go === 'hero' ? 0 : innerHeight * 0.35);
    scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
  })
);
document.querySelectorAll('[data-jump]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const el = sections[a.dataset.jump];
    scrollTo({ top: el.offsetTop + innerHeight * 0.35, behavior: reduced ? 'auto' : 'smooth' });
  })
);
document.querySelector('.brand').addEventListener('click', (e) => {
  e.preventDefault();
  scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
});
let activeDot = -1;
function updateDots() {
  let best = 0;
  acts.forEach((a, i) => {
    if (W[a.id] > W[acts[best].id]) best = i;
  });
  if (best === activeDot) return;
  activeDot = best;
  dots.forEach((d, i) => d.classList.toggle('on', i === best));
}

// ---------- 루프 ----------
let last = performance.now();
const ctx = { w: W, p: P, shift: S, viewH: 1, t: 0, dt: 0, camera, reduced, portrait, pointer: { x: 0, y: 0 } };
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  measure();
  updateSteps();
  updateDots();
  updateCamera(dt);
  ctx.t = clock;
  ctx.dt = dt;
  ctx.portrait = portrait;
  ctx.viewH = viewH;
  ctx.width = width;
  ctx.height = height;
  ctx.pointer.x = pointer.sx;
  ctx.pointer.y = pointer.sy;
  logo.update(ctx);
  if (logo.intro.active && scrollY > 40) logo.finish();
  document.body.classList.toggle('intro', !logo.intro.ui);
  afterimage.enabled = logo.intro.afterimage > 0.01;
  afterimage.uniforms.damp.value = logo.intro.afterimage;
  scene.environmentRotation.y = pointer.sx * 0.06;
  flow.update(ctx);
  pieces.update(ctx);
  pack.update(ctx);
  ending.update(ctx);
  // 키보드로도 고른 카드(가입 버튼)를 누를 수 있게, 보이지 않는 링크를 카드 위에 겹칩니다.
  if (!cardLink.hidden) {
    const rc = pack.chosenRect(project);
    if (rc && W.pack > 0.5) {
      cardLink.style.transform = `translate(${rc.x0}px, ${rc.y0}px)`;
      cardLink.style.width = `${rc.x1 - rc.x0}px`;
      cardLink.style.height = `${rc.y1 - rc.y0}px`;
      cardLink.tabIndex = 0;
    } else cardLink.tabIndex = -1;
  }

  backdrop.uniforms.uReveal.value = logo.intro.reveal;
  flow.tint(backdrop.uniforms.uTint.value, W);

  composer.render();
  updateLabels();
}
function frame(now) {
  tick(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 개발 중 화면 검수용: 패널이 가려져 프레임이 멈춰도 원하는 만큼 장면을 진행합니다.
if (import.meta.env.DEV) {
  window.__dbg = { bloom, scene, composer, renderer, backdrop, logo, afterimage, camera };
  window.__step = (n = 120) => {
    for (let i = 0; i < n; i++) tick(last + 1000 / 60);
    return pack.state;
  };
  // 캔버스 일부를 화면 가득 확대해 덮어씌웁니다(재질 검수용). __unzoom()으로 치웁니다.
  window.__zoom = (x0, y0, x1, y1) => {
    window.__step(1);
    const c = canvas;
    const o = document.createElement('canvas');
    o.id = 'zoomov';
    o.width = innerWidth;
    o.height = innerHeight;
    Object.assign(o.style, { position: 'fixed', inset: 0, zIndex: 99, background: '#000' });
    const g = o.getContext('2d');
    const sx = x0 * c.width, sy = y0 * c.height, sw = (x1 - x0) * c.width, sh = (y1 - y0) * c.height;
    const s = Math.min(o.width / sw, o.height / sh);
    g.drawImage(c, sx, sy, sw, sh, (o.width - sw * s) / 2, (o.height - sh * s) / 2, sw * s, sh * s);
    window.__unzoom();
    document.body.appendChild(o);
  };
  window.__unzoom = () => document.getElementById('zoomov')?.remove();
}
