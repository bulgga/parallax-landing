import * as THREE from 'three';
import './style.css';
import { createStarfield } from './starfield.js';
import { createTruth } from './acts/truth.js';
import { createConcept } from './acts/concept.js';
import { createChat } from './acts/chat.js';
import { createConstellation } from './acts/constellation.js';
import { createCards } from './acts/cards.js';
import { CATEGORIES, PERSONAS } from './services.js';
import { LABELS, clamp, smooth, damp } from './util.js';

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---------- 렌더러 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setClearColor('#05060a', 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
const scene = new THREE.Scene();
scene.fog = null;
const camera = new THREE.PerspectiveCamera(45, 1, 0.1, 200);
const TAN = Math.tan(THREE.MathUtils.degToRad(45 / 2));

const starfield = createStarfield(coarse ? 1700 : 2800);
scene.add(starfield);

// ---------- 구간(막) ----------
const svcCard = document.getElementById('svc-card');
const constellation = createConstellation({
  onSelect(s) {
    const cat = CATEGORIES.find((c) => c.id === s.cat);
    svcCard.querySelector('.svc-empty').hidden = true;
    svcCard.querySelector('.svc-body').hidden = false;
    document.getElementById('svc-cat').textContent = `${cat.en} · ${cat.name}`;
    document.getElementById('svc-name').textContent = s.name;
    document.getElementById('svc-desc').textContent = s.desc;
    const link = document.getElementById('svc-link');
    link.href = s.url;
    link.textContent = s.url.replace('https://', '') + ' ↗';
  },
});
const cardPick = document.getElementById('card-pick');
const cards = createCards({
  onCard(s) {
    cardPick.innerHTML = '';
    const b = document.createElement('b');
    b.textContent = s.name;
    cardPick.append(b, ' · ' + s.desc);
  },
});
const truth = createTruth();
const concept = createConcept();
const chat = createChat();

const acts = [
  { id: 'hero', camera: { pos: [0, 0, 12], target: [0, 0, 0], offX: 0, offY: 0.12, offYP: 0.22, center: true } },
  concept,
  chat,
  constellation,
  cards,
  { id: 'cta', camera: { pos: [0, -0.4, 11], target: [0, 0, 0], offX: 0, offY: 0.14, offYP: 0.2, center: true } },
];
for (const a of [truth, concept, chat, constellation, cards]) scene.add(a.group);
const sections = Object.fromEntries([...document.querySelectorAll('[data-act]')].map((el) => [el.dataset.act, el]));
const steps = Object.fromEntries(
  Object.entries(sections).map(([id, el]) => [id, [...el.querySelectorAll('.step')]])
);
const W = {};
const P = {};
for (const a of acts) (W[a.id] = 0), (P[a.id] = 0);

function measure() {
  const vh = innerHeight;
  for (const a of acts) {
    const r = sections[a.id].getBoundingClientRect();
    const enter = smooth((vh * 0.7 - r.top) / (vh * 0.45));
    const exit = smooth((r.bottom - vh * 0.3) / (vh * 0.45));
    W[a.id] = Math.min(enter, exit);
    P[a.id] = clamp(-r.top / Math.max(1, r.height - vh));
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
  starfield.material.uniforms.uPR.value = renderer.getPixelRatio();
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
  for (const a of acts) {
    const w = W[a.id];
    if (w <= 0) continue;
    const c = a.camera;
    blendPos.x += c.pos[0] * w; blendPos.y += c.pos[1] * w; blendPos.z += c.pos[2] * w;
    blendTarget.x += c.target[0] * w; blendTarget.y += c.target[1] * w; blendTarget.z += c.target[2] * w;
    ox += (portrait || c.center ? 0 : c.offX) * w;
    oy += (portrait ? c.offYP ?? c.offY : c.center ? c.offY : 0) * w;
    fitW += (portrait ? c.fitWP || 8.4 : c.fitW || 9.2) * w;
    sum += w;
  }
  if (sum < 1e-3) return;
  blendPos.divideScalar(sum);
  blendTarget.divideScalar(sum);
  ox /= sum;
  oy /= sum;
  fitW /= sum;

  // 3D가 차지할 영역에 장면이 들어가도록 카메라를 뒤로 뺍니다.
  const dist = blendPos.distanceTo(blendTarget);
  const visW = 2 * TAN * camera.aspect * dist;
  const visH = 2 * TAN * dist;
  const fitH = 7.6;
  const k = Math.max(1, fitW / (visW * (1 - 2.7 * Math.abs(ox))), fitH / (visH * (1 - 1.6 * Math.abs(oy))));
  blendPos.sub(blendTarget).multiplyScalar(k).add(blendTarget);

  // 시차: 포인터(또는 기울기)를 따라 카메라가 옆으로 움직이고, 시선은 진짜 별을 향합니다.
  const amp = (W.cards > 0.5 ? 0.5 : 1.5) * Math.sqrt(k) * (reduced ? 0.4 : 1);
  pointer.sx += (pointer.x - pointer.sx) * damp(3.5, dt);
  pointer.sy += (pointer.y - pointer.sy) * damp(3.5, dt);
  blendPos.x += pointer.sx * amp;
  blendPos.y += pointer.sy * amp * 0.6;

  camPos.lerp(blendPos, damp(5, dt));
  camTarget.lerp(blendTarget, damp(5, dt));
  off.x += (ox - off.x) * damp(5, dt);
  off.y += (oy - off.y) * damp(5, dt);
  camera.position.copy(camPos);
  camera.lookAt(camTarget);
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
const interactive = [concept, constellation, cards];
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
    captured.pointerUp(clock);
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
  cards.pointerLeave();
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
const personaLine = document.getElementById('persona-line');
document.querySelectorAll('[data-persona]').forEach((btn) => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('[data-persona]').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
    const p = PERSONAS.find((x) => x.id === btn.dataset.persona);
    constellation.setPersona(p.id);
    personaLine.textContent = p.line;
  });
});
document.getElementById('pour').addEventListener('click', () => {
  cards.pour();
  cardPick.textContent = '';
});

const dots = [...document.querySelectorAll('.dots button')];
dots.forEach((d) =>
  d.addEventListener('click', () => {
    const el = sections[d.dataset.go];
    const target = el.offsetTop + (d.dataset.go === 'hero' ? 0 : innerHeight * 0.35);
    scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
  })
);
document.querySelector('.mark').addEventListener('click', (e) => {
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
const ctx = { w: W, p: P, t: 0, dt: 0, camera, reduced, portrait };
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
  truth.update(ctx);
  concept.update(ctx);
  chat.update(ctx);
  constellation.update(ctx);
  cards.update(ctx);

  const u = starfield.material.uniforms;
  u.uTime.value = clock;
  const maxScroll = Math.max(1, document.documentElement.scrollHeight - innerHeight);
  const travel = (scrollY / maxScroll) * 40 + (reduced ? 0 : clock * 0.35);
  u.uTravel.value += (travel - u.uTravel.value) * damp(3, dt);
  u.uDim.value = 1 - 0.45 * Math.max(W.stars, W.cards);

  renderer.render(scene, camera);
  updateLabels();
}
function frame(now) {
  tick(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
