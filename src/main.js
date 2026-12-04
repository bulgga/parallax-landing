import * as THREE from 'three';
import './style.css';
import { createBackdrop } from './backdrop.js';
import { createStars } from './stars.js';
import { createLogo } from './acts/logo.js';
import { studioEnvironment } from './look.js';
import { createPack } from './acts/pack.js';
import { createFlow, FEATURED, SCREEN_LAYER } from './acts/flow.js';
import { iconSVG } from './icons.js';
import { createPieces } from './acts/pieces.js';
import { createEnding } from './acts/ending.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { LABELS, clamp, smooth, damp } from './util.js';

// 새로 고침해도 항상 맨 위, 인트로부터 시작합니다.
if ('scrollRestoration' in history) history.scrollRestoration = 'manual';
scrollTo(0, 0);

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const coarse = matchMedia('(hover: none) and (pointer: coarse)').matches;

// ---------- 렌더러 ----------
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
renderer.setClearColor('#050506', 1);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1;
const scene = new THREE.Scene();
// 후처리 경로에서도 색이 바르게 나오도록 배경색은 장면 배경으로 둡니다.
scene.background = new THREE.Color('#050506');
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
// 조각이 판에 박히는 순간 화면을 한 번 일그러뜨리는 굴절 충격파
const shockPass = new ShaderPass({
  uniforms: { tDiffuse: { value: null }, uCenter: { value: new THREE.Vector2(0.5, 0.5) }, uT: { value: 1 }, uAspect: { value: 1 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uCenter;
    uniform float uT;
    uniform float uAspect;
    varying vec2 vUv;
    void main() {
      vec2 d = vUv - uCenter;
      d.x *= uAspect;
      float r = length(d);
      float R = 0.04 + uT * 1.05;
      float w = 0.05 + 0.09 * uT;
      float k = exp(-pow((r - R) / w, 2.0)) * (1.0 - uT) * (1.0 - uT);
      vec2 dir = r > 1e-4 ? d / r : vec2(0.0);
      dir.x /= uAspect;
      vec2 o = dir * k * 0.028;
      // 굴절 가장자리에 아주 옅은 색 갈림
      float rr = texture2D(tDiffuse, vUv - o * 1.15).r;
      vec4 c = texture2D(tDiffuse, vUv - o);
      float bb = texture2D(tDiffuse, vUv - o * 0.85).b;
      gl_FragColor = vec4(rr, c.g, bb, c.a) + vec4(vec3(k * 0.035), 0.0);
    }
  `,
});
shockPass.enabled = false;
composer.addPass(shockPass);
// 번짐 반경은 작게: 빛이 선 둘레에만 좁게 맺혀야 또렷해 보입니다(넓으면 화면 전체가 뿌옇게 일렁임).
const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), coarse ? 0.5 : 0.6, 0.18, 0.92);
// 번짐은 흐릿해도 티가 나지 않으므로 절반 해상도에서 계산합니다(가장 무거운 단계).
const bloomSetSize = bloom.setSize.bind(bloom);
bloom.setSize = (w, h) => bloomSetSize(Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)));
composer.addPass(bloom);
composer.addPass(new OutputPass());

// 관측소의 밤하늘 바탕
const backdrop = createBackdrop();
scene.add(backdrop.mesh);
// 깊이가 다른 세 겹의 별(시점과 스크롤에 따라 겹마다 다르게 움직입니다)
const stars = createStars({ reduced });
scene.add(stars.group);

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

// 대표 서비스 넷: 창 안에서는 공식 시연 영상이, 창 앞에는 직접 써 본 화면이 깊이를 달리해 떠 있습니다.
const flow = createFlow({ scene, reduced });
document.querySelectorAll('[data-icon]').forEach((el) => (el.innerHTML = iconSVG(el.dataset.icon, 24)));
// 나머지 서비스: 시점이 맞으면 로고로 모이는 조각
const pieces = createPieces({ scene, reduced, featured: FEATURED });
const acts = [
  { id: 'hero', camera: { pos: [0, 0, 10.5], target: [0, 0, 0], offX: 0, offY: 0.16, offYP: 0.22, center: true, fitW: 7, fitWP: 6.2, fitH: 5.9 } },
  flow,
  pieces,
  pack,
  { id: 'cta', camera: { pos: [0, 0, 10.5], target: [0, 0, 0], offX: 0, offY: 0.17, offYP: 0.24, center: true, fitW: 7, fitH: 6.6 } },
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

// ---------- 배지 정돈 동안 스크롤 붙잡기 ----------
// 배지 구간에서 정해 둔 자리까지 내려오면 화면을 그 자리에 세워 두고, 배지가 모두 제자리에 앉을 때까지 기다립니다.
// 다 앉은 뒤에도 아래로 두 번 더 스크롤해야 다음 구간으로 내려갑니다. 위로 올리는 것은 언제든 됩니다.
// state: free(정돈 전) → hold(붙잡고 정돈 중) → armed(정돈 끝, 두 번 기다림) → done(풀림)
const HOLD_AT = 0.8; // 배지 구간 고정 무대가 이만큼 지나간 자리에서 붙잡습니다.
const EXTRA_STEPS = 2;
const hold = { state: 'free', y: 0, steps: 0, acc: 0, lastStep: 0, settledAt: 0, touchY: null, skipUntil: 0, skipTo: 0 };
function holdY() {
  const el = sections.pieces;
  return el.offsetTop + HOLD_AT * Math.max(1, el.offsetHeight - innerHeight);
}
const holding = () => hold.state === 'hold' || hold.state === 'armed';
// 아래로 한 번 스크롤한 것으로 셉니다(정돈이 끝난 뒤에만, 너무 잦은 입력은 한 번으로).
function holdStep(amount) {
  if (hold.state !== 'armed') return;
  hold.acc += amount;
  const now = performance.now();
  if (hold.acc < 60 || now - hold.lastStep < 180) return;
  hold.acc = 0;
  hold.lastStep = now;
  if (++hold.steps >= EXTRA_STEPS) hold.state = 'done';
}
function updateHold() {
  const y = scrollY;
  hold.y = holdY();
  // 메뉴·링크로 건너뛰는 중에는 붙잡지 않고, 배지만 서둘러 앉힙니다.
  if (performance.now() < hold.skipUntil) {
    // 목적지에 닿으면 건너뛰기를 끝냅니다.
    if (Math.abs(y - hold.skipTo) < 4) {
      hold.skipUntil = 0;
      hold.state = y >= hold.y - 2 ? 'done' : 'free';
    }
  } else if (hold.state === 'free' && y > hold.y + innerHeight * 0.6) {
    // 이미 훨씬 아래에 있으면(새로 고침 등) 붙잡지 않습니다.
    hold.state = 'done';
  } else if (hold.state === 'free' && y >= hold.y - 1) {
    hold.state = 'hold';
    hold.steps = 0;
    hold.acc = 0;
    hold.settledAt = 0;
    if (y > hold.y + 1) scrollTo(0, hold.y);
  } else if (y < hold.y - innerHeight * 0.12) {
    // 위로 올라가 정돈 자리를 벗어나면 처음으로 돌아갑니다(배지가 다시 흩어집니다).
    hold.state = 'free';
  }
  if (hold.state === 'hold' && pieces.settled()) {
    // 마지막 배지가 앉으며 출렁이는 동안은 조금 더 기다립니다.
    hold.settledAt ||= clock;
    if (clock - hold.settledAt > 0.35) {
      hold.state = 'armed';
      hold.lastStep = performance.now();
    }
  }
  if (holding() && scrollY > hold.y + 1) scrollTo(0, hold.y);
  pieces.hold = hold.state !== 'free';
  pieces.rush = performance.now() < hold.skipUntil;
}
const DOWN_KEYS = new Set(['ArrowDown', 'PageDown', 'End', ' ', 'Spacebar']);
addEventListener(
  'wheel',
  (e) => {
    if (!holding() || e.deltaY <= 0 || e.ctrlKey) return;
    e.preventDefault();
    holdStep(e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? innerHeight : 1));
  },
  { passive: false }
);
addEventListener('keydown', (e) => {
  if (!holding() || !DOWN_KEYS.has(e.key) || (e.key === ' ' && e.shiftKey)) return;
  if (e.target instanceof HTMLElement && e.target.closest('input, textarea, select, [contenteditable]')) return;
  e.preventDefault();
  holdStep(1000);
});
addEventListener('touchstart', (e) => (hold.touchY = e.touches[0]?.clientY ?? null), { passive: true });
addEventListener(
  'touchmove',
  (e) => {
    if (!holding() || hold.touchY == null) return;
    const dy = hold.touchY - e.touches[0].clientY;
    if (dy > 0) e.preventDefault();
  },
  { passive: false }
);
addEventListener(
  'touchend',
  (e) => {
    if (!holding() || hold.touchY == null) return;
    const dy = hold.touchY - (e.changedTouches[0]?.clientY ?? hold.touchY);
    hold.touchY = null;
    if (dy > 30) holdStep(1000);
  },
  { passive: true }
);
addEventListener('scroll', () => {
  if (holding() && performance.now() >= hold.skipUntil && scrollY > hold.y + 1) scrollTo(0, hold.y);
}, { passive: true });
// 메뉴·링크로 정돈 자리를 건너뛸 때 부릅니다.
function skipHold(target) {
  if (target > holdY() - 2) {
    hold.skipUntil = performance.now() + 6000;
    hold.skipTo = Math.min(target, document.documentElement.scrollHeight - innerHeight);
    hold.state = 'done';
  }
}
// 건너뛰는 도중에 직접 스크롤하면 건너뛰기를 멈추고 평소대로 돌아갑니다.
for (const ev of ['wheel', 'touchstart', 'keydown']) addEventListener(ev, (e) => {
  if (e.isTrusted) hold.skipUntil = 0;
}, { passive: true, capture: true });

// 구간 안의 단계 문장 바꾸기
const stepState = {};
function updateSteps() {
  for (const [id, list] of Object.entries(steps)) {
    if (!list.length) continue;
    // 배지 구간의 둘째 문장은 정돈이 시작될 때 나옵니다.
    const idx = id === 'pieces' ? (hold.state === 'free' ? 0 : 1) : Math.min(list.length - 1, Math.floor(P[id] * list.length * 0.999));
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
// 장면별로 제자리일 때의 화면 높이(computeRestViewH가 채움)
const restViewH = {};
let width = 1;
let height = 1;
let portrait = false;

// 화면 해상도 배율: 그래픽 카드가 버거워하면 조금씩 낮추고, 여유가 생기면 되돌립니다.
// 몇 초마다 세 프레임만 그래픽 카드가 그리기를 마칠 때까지 기다려 실제로 걸린 시간을 잽니다
// (절전 모드처럼 화면 갱신만 느려진 경우와 구별하려고, 프레임 간격 대신 이렇게 잽니다).
// 화면 배율(브라우저 확대·모니터 이동)이 바뀌면 상한도 다시 정합니다.
const prLimit = () => Math.min(devicePixelRatio, 1.5);
let PR_MAX = prLimit();
let PR_MIN = Math.min(PR_MAX, 1); // 1배 아래로는 내리지 않습니다(흐릿해 보임).
let prNow = PR_MAX;
let prCeil = PR_MAX; // 올려 봤다가 바로 버거워진 단계는 다시 올리지 않습니다.
const r2 = (v) => Math.round(v * 100) / 100; // 0.1씩 더하고 빼며 생기는 소수 오차를 없앱니다.
const gl = renderer.getContext();
const probePx = new Uint8Array(4);
// slow: 연달아 느렸던 횟수, raisedAt: 마지막으로 해상도를 올린 시각
const perf = { next: 2.5, left: 0, min: 1e9, good: 0, slow: 0, raisedAt: -1e9 };
// 바꿀 일이 생기면 표시만 해 두고, 다음 프레임을 그리기 직전에 바꿉니다.
// (그린 직후에 캔버스 크기를 바꾸면 방금 그린 그림이 지워져 검은 프레임이 한 번 나갑니다.)
const pending = { size: false, pr: false };
const gpuSync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, probePx);
// 한 프레임 그리기: 후처리를 거친 장면 위에, 시연 영상 판만 원래 색 그대로 덧그립니다
// (영상이 색 보정과 빛 번짐을 거치면 흰 화면이 회색으로 가라앉습니다).
function drawFrame() {
  composer.render();
  if (!flow.group.visible) return;
  // 배경색이 있으면 그릴 때마다 화면을 지우므로, 덧그리는 동안만 배경을 비웁니다.
  const bg = scene.background;
  scene.background = null;
  camera.layers.set(SCREEN_LAYER);
  renderer.autoClear = false;
  renderer.setRenderTarget(null);
  renderer.render(scene, camera);
  renderer.autoClear = true;
  camera.layers.set(0);
  scene.background = bg;
}
function measuredRender() {
  // 인트로처럼 잠깐 무거운 장면은 재지 않습니다(그 순간 때문에 해상도가 깎이지 않게).
  if (document.hidden || clock < perf.next || logo.intro.active) {
    if (logo.intro.active) perf.next = Math.max(perf.next, clock + 1.5);
    drawFrame();
    return;
  }
  gpuSync();
  const t0 = performance.now();
  drawFrame();
  gpuSync();
  perf.min = Math.min(perf.min, performance.now() - t0);
  if (++perf.left < 3) return;
  // 세 번 중 가장 빠른 값으로 판단합니다(잠깐 튄 프레임 하나로 해상도를 깎지 않게).
  const avg = perf.min;
  perf.min = 1e9;
  perf.left = 0;
  perf.next = clock + 3;
  if (avg > 16 && prNow > PR_MIN) {
    perf.good = 0;
    // 영상 첫 해독·빛 기둥처럼 잠깐 무거운 순간이 아닌지, 조금 뒤 한 번 더 재서 연달아 느릴 때만 내립니다.
    if (++perf.slow < 2) {
      perf.next = clock + 1.5;
      return;
    }
    perf.slow = 0;
    // 방금 올린 단계에서 바로 버거워졌다면 그 단계가 이 기기의 한계이므로 상한을 낮춥니다.
    // 그렇지 않으면 상한은 그대로 두어, 장면이 가벼워지면 원래 해상도까지 되돌아갈 수 있게 합니다.
    if (clock - perf.raisedAt < 12) prCeil = r2(Math.max(PR_MIN, prNow - 0.1));
    // 조금씩 여러 번 내리면 깜빡임도 여러 번이므로, 한 번에 넉넉히 내립니다.
    prNow = r2(Math.max(PR_MIN, prNow - (avg > 24 ? 0.5 : 0.25)));
    perf.next = clock + 1;
    pending.pr = true;
    return;
  }
  perf.slow = 0;
  // 다시 올리지 않습니다: 올렸다 내렸다를 되풀이하면 그때마다 캔버스와 후처리 버퍼를 새로 만들어
  // 화면이 깜빡입니다. 한 번 내린 해상도는 유지하고, 측정 간격도 넉넉히 둡니다.
  perf.next = clock + 6;
}

// 해상도 배율만 바꿉니다: 화면 크기와 무관한 배경 굽기는 건너뜁니다.
function applyPixelRatio() {
  renderer.setPixelRatio(prNow);
  renderer.setSize(width, height, false);
  const pr = renderer.getPixelRatio();
  backdrop.uniforms.uPR.value = pr;
  backdrop.uniforms.uRes.value.set(width * pr, height * pr);
  composer.setPixelRatio(pr);
  composer.setSize(width, height);
}

function resize() {
  width = innerWidth;
  height = innerHeight;
  portrait = width / height < 0.85;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  applyPixelRatio();
  bloom.resolution.set(width / 2, height / 2);
  backdrop.bake(renderer, width, height);
  computeRestViewH();
}

// 표시해 둔 변경을 그리기 직전에 한꺼번에 적용합니다.
function applyPending() {
  if (pending.size) {
    syncDPR();
    resize();
  } else if (pending.pr) applyPixelRatio();
  pending.size = pending.pr = false;
}
addEventListener('resize', () => (pending.size = true));

// 화면 배율이 바뀌면 상한을 새로 정합니다. 최고 해상도로 그리던 중이었다면 새 최고값으로 맞춥니다.
// 배율 변경 알림과 창 크기 변경 양쪽에서 확인합니다(브라우저에 따라 한쪽만 오기도 합니다).
function syncDPR() {
  const max = prLimit();
  if (max === PR_MAX) return;
  const atMax = prNow >= PR_MAX;
  PR_MAX = max;
  PR_MIN = Math.min(PR_MAX, 1);
  prCeil = PR_MAX;
  prNow = atMax ? PR_MAX : r2(Math.min(PR_MAX, Math.max(PR_MIN, prNow)));
  perf.good = perf.slow = 0;
}
function watchDPR() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
    'change',
    () => {
      pending.size = true;
      watchDPR();
    },
    { once: true }
  );
}
watchDPR();
resize();

// 한 장면이 화면을 혼자 차지하고 제자리에 있을 때의 화면 높이(장면 단위, 시선 거리에서).
// 장면이 바뀌며 카메라가 다가가거나 물러나는 동안에도, 드나드는 물체를 이 비율로 맞춰 글과 같은 크기로 움직이게 합니다.
function computeRestViewH() {
  for (const a of acts) {
    const c = a.camera;
    const dist = Math.hypot(c.pos[0] - c.target[0], c.pos[1] - c.target[1], c.pos[2] - c.target[2]);
    const ox = portrait || c.center ? 0 : c.offX;
    const oy = portrait ? c.offYP ?? c.offY : c.center ? c.offY : 0;
    const fitW = portrait ? c.fitWP || 8.4 : c.fitW || 9.2;
    const fitH = (portrait ? c.fitHP ?? c.fitH : c.fitH) || 7.6;
    const visW = 2 * TAN * camera.aspect * dist;
    const visH = 2 * TAN * dist;
    const k = Math.max(1, fitW / (visW * (1 - 2.7 * Math.abs(ox))), fitH / (visH * (1 - 1.6 * Math.abs(oy))));
    restViewH[a.id] = visH * k;
  }
}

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
    fitH += ((portrait ? c.fitHP ?? c.fitH : c.fitH) || 7.6) * w;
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
    if (a.pointerDown && a.pointerDown(screen, rayAt(e.clientX, e.clientY), project, e.pointerType)) {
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
// 구간으로 건너뛸 때 구간 머리에서 얼마나 더 내려갈지: 첫 화면과 대표 서비스(한 화면씩 이어 붙인 구간)는 머리 그대로.
const jumpPad = (id) => (id === 'hero' || id === 'flow' ? 0 : innerHeight * 0.35);
const dots = [...document.querySelectorAll('.dots button')];
dots.forEach((d) =>
  d.addEventListener('click', () => {
    const el = sections[d.dataset.go];
    const target = el.offsetTop + jumpPad(d.dataset.go);
    skipHold(target);
    scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
  })
);
document.querySelectorAll('[data-jump]').forEach((a) =>
  a.addEventListener('click', (e) => {
    e.preventDefault();
    const el = sections[a.dataset.jump];
    const target = el.offsetTop + jumpPad(a.dataset.jump);
    skipHold(target);
    scrollTo({ top: target, behavior: reduced ? 'auto' : 'smooth' });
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
  // 마지막 앱 소개처럼 어느 장면에도 걸치지 않으면 지금 표시를 그대로 둡니다.
  if (W[acts[best].id] < 0.02 && activeDot >= 0) return;
  if (best === activeDot) return;
  activeDot = best;
  dots.forEach((d, i) => d.classList.toggle('on', i === best));
}

// ---------- 루프 ----------
let last = performance.now();
const ctx = { w: W, p: P, shift: S, viewH: 1, restViewH, t: 0, dt: 0, camera, reduced, portrait, pointer: { x: 0, y: 0 } };
function tick(now) {
  const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
  last = now;
  clock += dt;
  applyPending();
  measure();
  updateHold();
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
  const aiOn = logo.intro.afterimage > 0.01;
  // 다시 켜질 때 예전에 남은 프레임이 섞여 번쩍이지 않게 잔상 버퍼를 비웁니다.
  if (aiOn && !afterimage.enabled) {
    for (const rt of [afterimage.textureComp, afterimage.textureOld]) {
      renderer.setRenderTarget(rt);
      renderer.clear();
    }
    renderer.setRenderTarget(null);
  }
  afterimage.enabled = aiOn;
  afterimage.uniforms.damp.value = logo.intro.afterimage;
  scene.environmentRotation.y = pointer.sx * 0.06;
  flow.update(ctx);
  pieces.update(ctx);
  shockPass.enabled = pieces.shock.t < 1;
  if (shockPass.enabled) {
    shockPass.uniforms.uCenter.value.set(pieces.shock.x, pieces.shock.y);
    shockPass.uniforms.uT.value = pieces.shock.t;
    shockPass.uniforms.uAspect.value = width / height;
  }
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
  backdrop.uniforms.uScroll.value = scrollY / Math.max(1, height);
  stars.update({ t: clock, dt, scroll: scrollY / Math.max(1, height), pr: renderer.getPixelRatio(), fade: logo.intro.reveal, camera });
  flow.tint(backdrop.uniforms.uTint.value, W);

  measuredRender();
  updateLabels();
}
function frame(now) {
  tick(now);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// 개발 중 화면 검수용: 패널이 가려져 프레임이 멈춰도 원하는 만큼 장면을 진행합니다.
if (import.meta.env.DEV) {
  window.__dbg = { bloom, scene, composer, renderer, backdrop, logo, afterimage, camera, pieces, pack };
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
