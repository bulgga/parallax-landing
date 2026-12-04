import * as THREE from 'three';
import { SERVICES, CATEGORIES } from '../services.js';
import { drawIcon } from '../icons.js';
import { clamp, damp, rng, makeLabel } from '../util.js';

// 나머지 서비스 34개: 무중력 속에 제멋대로 떠다니는 배지.
// - 흩어져 있을 때: 범주마다 모양과 색이 다른 배지가 천천히 구르며 떠다닙니다. 커서로 휘저으면 밀려나고 돕니다.
// - 스크롤하면: 하나씩 염력에 끌리듯 제 색의 잔상을 남기며 날아가 범주별로 가지런히 정돈됩니다.
// - 누르면 그 서비스가 열립니다(손가락은 첫 번째 누름에 설명, 두 번째 누름에 열기).

const easeIO = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
const touch = matchMedia('(hover: none)').matches;

const B = 0.42; // 배지 크기(바깥 반지름)
const STEP = 1.08; // 정돈된 배지 사이 간격
const COLS = 2; // 범주 하나가 한 줄에 놓는 배지 수
const TRAIL = 24; // 잔상 점 개수(최대)
const SPAN = 0.26; // 잔상이 남는 시간(초): 프레임 속도와 상관없이 같은 길이

// 범주별 모양: [꼭짓점 목록(단위 반지름), 아이콘이 들어갈 안쪽 반지름, 아이콘 중심 y]
function polygon(n, rot = Math.PI / 2, inner = null) {
  const pts = [];
  const m = inner ? n * 2 : n;
  for (let i = 0; i < m; i++) {
    const a = rot + (i / m) * Math.PI * 2;
    const r = inner && i % 2 ? inner : 1;
    pts.push(new THREE.Vector2(Math.cos(a) * r, Math.sin(a) * r));
  }
  return pts;
}
const SHAPES = {
  think: { pts: polygon(6), round: 0.16, icon: 0.78, cy: 0 }, // 육각형
  make: { pts: polygon(4, Math.PI / 4).map((p) => p.multiplyScalar(1.02)), round: 0.24, icon: 0.74, cy: 0 }, // 둥근 사각
  // 방패: 평평한 윗변, 곧은 옆선, 아래로 모이는 끝(다른 다섯 모양과 겹치지 않음)
  ship: {
    pts: [[-0.84, 0.86], [-0.84, -0.12], [0, -0.98], [0.84, -0.12], [0.84, 0.86]].map(([x, y]) => new THREE.Vector2(x, y)),
    round: 0.22,
    icon: 0.66,
    cy: 0.1,
  },
  keep: { pts: polygon(4, Math.PI / 2), round: 0.14, icon: 0.62, cy: 0 }, // 마름모
  lens: { pts: null, round: 0, icon: 0.8, cy: 0 }, // 원
  play: { pts: polygon(5, Math.PI / 2, 0.66), round: 0.1, icon: 0.5, cy: -0.02 }, // 별
};

// 꼭짓점마다 모서리를 둥글린 다각형
function roundedShape(pts, r) {
  const s = new THREE.Shape();
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const p = pts[i];
    const a = pts[(i + n - 1) % n];
    const b = pts[(i + 1) % n];
    const da = a.clone().sub(p);
    const db = b.clone().sub(p);
    const ra = Math.min(r, da.length() * 0.45);
    const rb = Math.min(r, db.length() * 0.45);
    const p0 = p.clone().add(da.normalize().multiplyScalar(ra));
    const p1 = p.clone().add(db.normalize().multiplyScalar(rb));
    if (i === 0) s.moveTo(p0.x, p0.y);
    else s.lineTo(p0.x, p0.y);
    s.quadraticCurveTo(p.x, p.y, p1.x, p1.y);
  }
  s.closePath();
  return s;
}

function badgeGeometry(cat) {
  const sh = SHAPES[cat];
  // 윤곽을 촘촘한 점 목록으로 직접 만듭니다. 곡선 하나로 둔 원은 10각형처럼 꺾이고,
  // 시작점과 끝점이 겹친 자리에서 테가 깨져 보이기 때문입니다.
  let pts;
  if (sh.pts) {
    pts = roundedShape(sh.pts.map((p) => p.clone().multiplyScalar(B)), sh.round * B).getPoints(12);
  } else {
    const n = 96;
    pts = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2;
      return new THREE.Vector2(Math.cos(a) * B * 0.92, Math.sin(a) * B * 0.92);
    });
  }
  // 겹친 점(이웃끼리 거의 같은 점, 끝점 = 시작점)을 지웁니다.
  const clean = [];
  for (const p of pts) if (!clean.length || clean[clean.length - 1].distanceTo(p) > 1e-4) clean.push(p);
  while (clean.length > 3 && clean[0].distanceTo(clean[clean.length - 1]) < 1e-4) clean.pop();
  const geo = new THREE.ExtrudeGeometry(new THREE.Shape(clean), {
    depth: 0.05,
    bevelEnabled: true,
    bevelThickness: 0.035,
    bevelSize: 0.03,
    bevelSegments: 3,
  });
  geo.translate(0, 0, -0.025);
  geo.computeBoundingSphere();
  return geo;
}

function iconTexture(id) {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.strokeStyle = '#ffffff';
  drawIcon(g, id, 28, 28, 200, 2.4);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

function makeTip() {
  const el = document.createElement('div');
  el.className = 'piece-tip';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<em></em><b></b><p></p><small></small>';
  document.body.appendChild(el);
  return el;
}

export function createPieces({ scene, featured, reduced }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const list = SERVICES.filter((s) => !featured.includes(s.id));
  const R = rng(23);

  // ---------- 배지: 범주마다 모양·색이 다른 검은 판 + 제 색 금속 테 + 빛나는 아이콘 ----------
  // 조명·반사를 받지 않는 재질: 판은 짙은 색, 옆면(테)은 제 색 그대로. 각도에 따라 반짝이는 결이 없어 지직거리지 않습니다.
  const faceMat = new THREE.MeshBasicMaterial({ color: '#0d0e11' });
  const kinds = {};
  for (const cat of CATEGORIES) {
    const hue = new THREE.Color(cat.hue);
    kinds[cat.id] = {
      geo: badgeGeometry(cat.id),
      rim: new THREE.MeshBasicMaterial({ color: hue.clone().multiplyScalar(0.62) }),
      hue,
    };
  }
  const faceGeo = new THREE.PlaneGeometry(1, 1);

  const tiles = list.map((s, i) => {
    const cat = CATEGORIES.find((c) => c.id === s.cat);
    const kind = kinds[cat.id];
    const shape = SHAPES[cat.id];
    const holder = new THREE.Group();
    const body = new THREE.Mesh(kind.geo, [faceMat, kind.rim]);
    body.userData.index = i;
    const face = new THREE.Mesh(
      faceGeo,
      new THREE.MeshBasicMaterial({ map: iconTexture(s.id), color: kind.hue.clone().multiplyScalar(0.8), transparent: true, depthWrite: false })
    );
    const isz = shape.icon * B * 1.5;
    face.scale.set(isz, isz, 1);
    face.position.set(0, shape.cy * B, 0.065);
    face.renderOrder = 2;
    holder.add(body, face);
    group.add(holder);
    return {
      s,
      cat,
      hue: kind.hue,
      holder,
      body,
      face,
      // 떠다니는 상태(물리)
      pos: new THREE.Vector3(),
      vel: new THREE.Vector3(),
      q: new THREE.Quaternion(),
      spin: new THREE.Vector3(),
      seed: R() * 100,
      // 정돈
      slot: new THREE.Vector3(),
      on: false, // 정돈 자리로 가는 중이거나 도착함
      fly: null, // 날아가는 중인 경로
      wob: 0,
      hot: 0,
      speed: 0,
      trail: Array.from({ length: TRAIL }, () => new THREE.Vector3()),
      trailT: new Float32Array(TRAIL).fill(-9),
      trailOn: 0,
    };
  });

  // ---------- 잔상: 배지마다 제 색의 꼬리 띠(한 번에 그립니다) ----------
  const TV = tiles.length * TRAIL * 2;
  const tPos = new Float32Array(TV * 3);
  const tCol = new Float32Array(TV * 4);
  const tIdx = [];
  const tSide = new Float32Array(TV);
  for (let v = 0; v < TV; v++) tSide[v] = v % 2 ? -1 : 1;
  tiles.forEach((_, k) => {
    for (let j = 0; j < TRAIL - 1; j++) {
      const a = (k * TRAIL + j) * 2;
      tIdx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  });
  const trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 4).setUsage(THREE.DynamicDrawUsage));
  trailGeo.setAttribute('side', new THREE.BufferAttribute(tSide, 1));
  trailGeo.setIndex(tIdx);
  const trailMesh = new THREE.Mesh(
    trailGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      vertexShader: /* glsl */ `
        attribute vec4 color;
        attribute float side;
        varying vec4 vC;
        varying float vS;
        void main() { vC = color; vS = side; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        varying vec4 vC;
        varying float vS;
        void main() {
          float e = 1.0 - abs(vS);
          float core = e * e * e;
          gl_FragColor = vec4(vC.rgb * vC.a * (core * 0.8 + pow(e, 8.0) * 0.9), 1.0);
        }`,
    })
  );
  trailMesh.frustumCulled = false;
  trailMesh.renderOrder = 1;
  group.add(trailMesh);

  // ---------- 정돈된 자리: 범주마다 한 열(두 개씩), 열 위에 범주 이름 ----------
  const catLabels = {};
  let layoutKey = '';
  const box = { w: 1, h: 1 };
  function layout(portrait) {
    const key = portrait ? 'p' : 'l';
    if (key === layoutKey) return;
    layoutKey = key;
    const perRow = portrait ? 3 : 6; // 한 줄에 놓는 범주 수
    const colW = COLS * STEP + 0.5;
    const rowsOf = (c) => Math.ceil(tiles.filter((t) => t.cat.id === c.id).length / COLS);
    const lines = [];
    for (let i = 0; i < CATEGORIES.length; i += perRow) lines.push(CATEGORIES.slice(i, i + perRow));
    const lineH = lines.map((l) => Math.max(...l.map(rowsOf)) * STEP + 0.55);
    box.w = perRow * colW - 0.5;
    box.h = lineH.reduce((a, b) => a + b, 0) + (lines.length - 1) * 0.35;
    let y = box.h / 2;
    lines.forEach((line, li) => {
      line.forEach((cat, ci) => {
        const x0 = -box.w / 2 + ci * colW + (COLS * STEP) / 2 - STEP / 2;
        const members = tiles.filter((t) => t.cat.id === cat.id);
        members.forEach((t, k) => {
          t.slot.set(x0 + (k % COLS) * STEP - ((COLS - 1) * STEP) / 2 + STEP / 2, y - 0.55 - STEP / 2 - Math.floor(k / COLS) * STEP, 0);
        });
        if (!catLabels[cat.id]) catLabels[cat.id] = { label: makeLabel(cat.name, 'cat'), pos: new THREE.Vector3() };
        catLabels[cat.id].pos.set(x0 + ((Math.min(COLS, members.length) - 1) * STEP) / 2, y - 0.22, 0);
      });
      y -= lineH[li] + 0.35;
    });
  }

  // 처음 떠 있는 자리: 정돈 영역보다 넓은 공간에 고루 흩어 둡니다.
  let seeded = false;
  const bounds = new THREE.Vector3(1, 1, 1.4);
  function seed() {
    seeded = true;
    tiles.forEach((t) => {
      t.pos.set((R() - 0.5) * 2 * bounds.x, (R() - 0.5) * 2 * bounds.y, (R() - 0.5) * 2 * bounds.z);
      t.vel.set(R() - 0.5, R() - 0.5, (R() - 0.5) * 0.4).multiplyScalar(0.35);
      t.q.setFromEuler(new THREE.Euler(R() * 6, R() * 6, R() * 6));
      t.spin.set(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(1.2);
      t.trail.forEach((p) => p.copy(t.pos));
    });
  }

  // ---------- 화면 글 ----------
  const tip = makeTip();
  let tipFor = -1;
  const bar = document.querySelector('.top .bar');
  const panel = document.querySelector('#pieces .panel');
  let fitTop = 0;
  let fitBottom = 0;

  // ---------- 상태 ----------
  const tmp = new THREE.Vector3();
  const tmp2 = new THREE.Vector3();
  const dq = new THREE.Quaternion();
  const ident = new THREE.Quaternion();
  const inv = new THREE.Matrix4();
  const camLocal = new THREE.Quaternion();
  const localRay = new THREE.Ray();
  const prevRay = new THREE.Ray();
  const raycaster = new THREE.Raycaster();
  let mouseAt = -10;
  let hasPrev = false;
  const sweepV = new THREE.Vector3(); // 커서가 장면 속에서 움직인 속도
  let hover = -1;
  let picked = -1;
  let align = 0;
  let nextLaunch = 0; // 한꺼번에 넘어가도 하나씩 차례로 날아가게
  const shock = { x: 0.5, y: 0.5, t: 1 }; // (예전 충격파 효과 자리: 쓰지 않음)

  function hit(ray) {
    if (!group.visible) return -1;
    raycaster.ray.copy(ray);
    const h = raycaster.intersectObjects(
      tiles.map((t) => t.body),
      false
    )[0];
    return h ? h.object.userData.index : -1;
  }
  function open(i) {
    window.open(tiles[i].s.url, '_blank', 'noopener');
  }
  function fillTip(i) {
    if (tipFor === i) return;
    tipFor = i;
    const t = tiles[i];
    tip.style.setProperty('--hue', t.cat.hue);
    tip.querySelector('em').textContent = t.cat.name;
    tip.querySelector('b').textContent = t.s.name;
    tip.querySelector('p').textContent = t.s.desc;
    tip.querySelector('small').textContent = touch ? '한 번 더 누르면 열립니다 ↗' : '누르면 새 탭에서 열립니다 ↗';
  }
  // 손가락으로 누른 곳 둘레를 톡 밀어냅니다.
  function poke(ray, power) {
    localRay.copy(ray).applyMatrix4(inv);
    tiles.forEach((t) => {
      if (t.on) return;
      localRay.closestPointToPoint(t.pos, tmp);
      tmp2.subVectors(t.pos, tmp);
      const d = tmp2.length();
      if (d < 1.6 && d > 1e-4) {
        t.vel.addScaledVector(tmp2.normalize(), (1 - d / 1.6) * power);
        t.spin.x += (R() - 0.5) * power * 3;
        t.spin.y += (R() - 0.5) * power * 3;
      }
    });
  }

  // 날아가는 경로: 염력에 들리듯 살짝 뒤로 끌렸다가, 부드럽게 휘어 제자리로 빨려 들어갑니다.
  function launchTo(t, toSlot) {
    const from = t.pos.clone();
    const to = toSlot ? t.slot.clone() : null;
    const side = new THREE.Vector3(R() - 0.5, R() - 0.5, 0).normalize().multiplyScalar(0.9 + R() * 0.8);
    t.fly = {
      t: 0,
      dur: 1.35 + R() * 0.4, // 천천히, 끌려가듯
      from,
      c1: from.clone().add(t.vel.clone().multiplyScalar(0.25)).add(new THREE.Vector3(0, 0, 0.9)).add(side),
      c2: to ? to.clone().add(new THREE.Vector3(side.x * 0.4, side.y * 0.4, 1.2)) : null,
      to,
      q0: t.q.clone(),
    };
  }
  const bez = (a, b, c, d, u, out) => {
    const v = 1 - u;
    return out
      .copy(a)
      .multiplyScalar(v * v * v)
      .addScaledVector(b, 3 * v * v * u)
      .addScaledVector(c, 3 * v * u * u)
      .addScaledVector(d, u * u * u);
  };

  const api = {
    id: 'pieces',
    group,
    shock,
    // 정돈 여부는 스크롤 위치가 아니라 main.js가 정합니다: 정돈이 시작되면 스크롤을 붙잡아 두고,
    // 배지가 모두 제자리에 앉은 뒤에야 다시 풀어 줍니다.
    hold: false,
    rush: false, // 메뉴로 건너뛰는 중이면 서둘러 앉힙니다.
    settled() {
      return tiles.every((x) => x.on && !x.fly);
    },
    tiles, // 개발 중 검수용
    camera: { pos: [0, 0, 12], target: [0, 0, 0], center: true, offY: 0, offYP: 0, fitW: 7.6, fitWP: 7.2, fitH: 7.6 },
    hoverable(screen, project, ray) {
      if (!group.visible) return false;
      // 커서가 장면 속에서 얼마나 빨리 움직였는지(배지를 쳐 내는 힘)
      localRay.copy(ray).applyMatrix4(inv);
      if (hasPrev) {
        tmp.copy(localRay.origin).addScaledVector(localRay.direction, 12);
        tmp2.copy(prevRay.origin).addScaledVector(prevRay.direction, 12);
        sweepV.add(tmp.sub(tmp2));
      }
      prevRay.copy(localRay);
      hasPrev = true;
      mouseAt = performance.now();
      hover = hit(ray);
      return hover >= 0;
    },
    pointerTap(screen, project, ray) {
      const i = hit(ray);
      if (i < 0) {
        picked = -1;
        if (group.visible && touch) poke(ray, 2.2);
        return false;
      }
      if (!touch || picked === i) open(i);
      picked = i;
      return true;
    },
    pointerDown() {
      return false;
    },
    pointerMove() {},
    pointerUp() {},
    update({ t, dt, camera, shift, viewH, width, height, portrait }) {
      const sh = shift.pieces;
      group.visible = Math.abs(sh) < 1.05;
      if (!group.visible) {
        tip.classList.remove('on');
        hover = picked = -1;
        hasPrev = false;
        for (const k in catLabels) catLabels[k].label.alpha = 0;
        return;
      }
      layout(portrait);

      // 머리말 아래와 글 위 사이의 빈 공간에 정돈된 배지가 들어가도록 크기와 높이를 맞춥니다.
      const top = bar.getBoundingClientRect().bottom + 16;
      const panelTop = panel.getBoundingClientRect().top - sh * height - 16;
      fitTop += (top - fitTop) * (fitTop ? damp(8, dt) : 1);
      fitBottom += (panelTop - fitBottom) * (fitBottom ? damp(8, dt) : 1);
      const wpp = viewH / height;
      const avail = Math.max(120, fitBottom - fitTop);
      const s = Math.min(1.25, (avail * wpp) / (box.h + 0.3), ((width - 24) * wpp) / (box.w + 0.4));
      const yc = (fitTop + fitBottom) / 2;
      group.scale.setScalar(s);
      group.position.y = (height / 2 - yc) * wpp - sh * viewH;
      group.updateMatrixWorld();
      inv.copy(group.matrixWorld).invert();
      // 떠다니는 공간: 화면 폭 전체, 글 위쪽까지
      bounds.set((width * wpp) / s / 2 - 0.5, (avail * wpp) / s / 2 + 0.2, 1.4);
      if (!seeded) seed();
      camLocal.copy(camera.quaternion);

      // 스크롤이 내려가는 만큼 배지가 하나씩 정돈 자리로 끌려갑니다(범주 순서대로, 조금씩 엇갈려).
      align = api.hold ? 1 : 0;
      const hurry = api.rush ? 2.2 : 1;
      const n = tiles.length;

      // 커서 쓸기 힘(마우스가 최근에 움직였을 때만)
      const live = !touch && performance.now() - mouseAt < 300;
      const sweep = Math.min(sweepV.length() / Math.max(dt, 1e-3), 40);
      if (live && sweep > 0.3) sweepV.normalize();

      tiles.forEach((tile, i) => {
        const order = (CATEGORIES.findIndex((c) => c.id === tile.cat.id) * 8 + (i % 8)) / (CATEGORIES.length * 8);
        const want = align > 0.02 + order * 0.85;
        if (want !== tile.on && t >= nextLaunch) {
          nextLaunch = t + (reduced ? 0 : hurry > 1 ? 0.012 : 0.05);
          tile.on = want;
          if (reduced) {
            tile.fly = null;
            if (want) tile.pos.copy(tile.slot);
          } else launchTo(tile, want);
        }

        if (tile.fly) {
          // ---- 염력 이동 ----
          const f = tile.fly;
          f.t += (dt / f.dur) * hurry;
          const u = easeIO(f.t);
          if (f.to) {
            bez(f.from, f.c1, f.c2, f.to, u, tmp);
            tile.vel.subVectors(tmp, tile.pos).divideScalar(Math.max(dt, 1e-3));
            tile.pos.copy(tmp);
            tile.q.copy(f.q0).slerp(ident, easeIO(f.t * 1.15));
          } else {
            // 풀려날 때: 들려 있던 힘이 빠지며 바깥으로 흩어집니다.
            tile.vel.add(tmp.set(R() - 0.5, R() - 0.5, (R() - 0.5) * 0.5).multiplyScalar(dt * 6));
            tile.pos.addScaledVector(tile.vel, dt);
            f.t = 1;
          }
          if (f.t >= 1) {
            if (f.to) {
              tile.pos.copy(f.to);
              tile.vel.set(0, 0, 0);
              tile.wob = 1;
            } else {
              tile.vel.add(tmp.set(R() - 0.5, R() - 0.5, (R() - 0.5) * 0.4).multiplyScalar(1.6));
              tile.spin.set(R() - 0.5, R() - 0.5, R() - 0.5).multiplyScalar(2.4);
            }
            tile.fly = null;
          }
        } else if (tile.on) {
          // ---- 정돈된 자리: 도착할 때 살짝 출렁이고, 그 뒤엔 숨 쉬듯 미세하게만 ----
          tile.wob = Math.max(0, tile.wob - dt * 2.2);
          tile.pos.copy(tile.slot);
          tile.pos.z += Math.sin(tile.wob * 9) * tile.wob * 0.12 + (reduced ? 0 : Math.sin(t * 0.8 + tile.seed) * 0.03);
          tile.q.slerp(ident, damp(10, dt));
          tile.vel.set(0, 0, 0);
        } else {
          // ---- 무중력 ----
          // 아주 느린 흐름(멈추지 않게)과 공간 가장자리의 부드러운 벽
          const w = tile.seed;
          tile.vel.x += Math.sin(t * 0.21 + w) * 0.05 * dt;
          tile.vel.y += Math.cos(t * 0.17 + w * 1.3) * 0.05 * dt;
          for (const ax of ['x', 'y', 'z']) {
            const lim = bounds[ax];
            const o = Math.abs(tile.pos[ax]) - lim;
            if (o > 0) tile.vel[ax] -= Math.sign(tile.pos[ax]) * o * 3 * dt;
          }
          // 커서에 쓸리면 밀려나고 돕니다.
          // 천천히 올려 두면(가리키기) 멈추고, 빠르게 휘저으면 가리키던 배지도 튕겨 나갑니다.
          const swipe = live && sweep > 4;
          if (live && sweep > 0.3 && (i !== hover || swipe)) {
            localRay.closestPointToPoint(tile.pos, tmp);
            tmp2.subVectors(tile.pos, tmp);
            const d = tmp2.length();
            if (d < 1.6) {
              const k = (1 - d / 1.6) ** 1.5 * Math.min(sweep, 25) * dt;
              tile.vel.addScaledVector(sweepV, k * 2.4).addScaledVector(tmp2.normalize(), k * 1.2);
              tile.spin.x += -sweepV.y * k * 7;
              tile.spin.y += sweepV.x * k * 7;
              tile.spin.z += (R() - 0.5) * k * 6;
            }
          }
          // 너무 빠르지 않게, 아주 약한 저항
          const sp = tile.vel.length();
          if (sp > 6) tile.vel.multiplyScalar(6 / sp);
          tile.vel.multiplyScalar(1 - dt * (sp > 0.6 ? 0.9 : 0.04));
          tile.spin.multiplyScalar(1 - dt * (tile.spin.length() > 1.5 ? 0.8 : 0.02));
          // 손댄 배지는 멈춰서 정면을 봅니다(설명을 읽을 수 있게).
          if ((i === hover && !swipe) || i === picked) {
            tile.vel.multiplyScalar(1 - damp(8, dt));
            tile.spin.multiplyScalar(1 - damp(8, dt));
            tile.q.slerp(ident, damp(6, dt));
          }
          tile.pos.addScaledVector(tile.vel, dt);
          dq.setFromEuler(new THREE.Euler(tile.spin.x * dt, tile.spin.y * dt, tile.spin.z * dt));
          tile.q.multiply(dq).normalize();
        }

        // 서로 겹치지 않게 살짝 밀어냅니다(떠다닐 때만).
        if (!tile.on && !tile.fly) {
          for (let j = i + 1; j < n; j++) {
            const o = tiles[j];
            if (o.on || o.fly) continue;
            tmp.subVectors(tile.pos, o.pos);
            const d = tmp.length();
            if (d < B * 2.1 && d > 1e-4) {
              tmp.multiplyScalar(((B * 2.1 - d) / d) * 2.5 * dt);
              tile.vel.add(tmp);
              o.vel.sub(tmp);
            }
          }
        }

        tile.speed = tile.fly ? tile.vel.length() : 0;
        tile.hot += ((i === hover || i === picked ? 1 : 0) - tile.hot) * damp(12, dt);
        tile.holder.position.copy(tile.pos);
        // 정면은 카메라 쪽(그룹 기준으로 회전)
        tile.holder.quaternion.copy(tile.q);
        tile.holder.scale.setScalar(1 + tile.hot * 0.2);
        tile.face.material.color.copy(tile.hue).multiplyScalar(0.8 + tile.hot * 0.08);

        // 잔상 기록: 날아가는 동안만 새 자리가 쌓이고, 아니면 꼬리가 몸 쪽으로 줄어듭니다.
        const tr = tile.trail;
        const tt = tile.trailT;
        for (let j = TRAIL - 1; j > 0; j--) {
          tr[j].copy(tr[j - 1]);
          tt[j] = tt[j - 1];
        }
        tr[0].copy(tile.pos);
        tt[0] = t;
        if (!tile.fly) for (let j = 1; j < TRAIL; j++) tr[j].lerp(tile.pos, damp(14, dt));
        tile.trailOn += ((tile.fly ? 1 : 0) - tile.trailOn) * damp(tile.fly ? 10 : 3, dt);
      });
      sweepV.set(0, 0, 0);

      // 잔상 띠를 채웁니다(서둘러 날 때는 꼬리를 짧게 해 어지럽지 않게).
      const span = SPAN / hurry;
      tiles.forEach((tile, k) => {
        const tr = tile.trail;
        const tt = tile.trailT;
        const on = tile.trailOn;
        let last = 0;
        let px = 0;
        let py = 0;
        for (let j = 0; j < TRAIL; j++) {
          // SPAN보다 오래된 점은 마지막 남은 점에 겹쳐 둡니다(보이지 않음).
          const age = t - tt[j];
          if (age <= span) last = j;
          const a = tr[last];
          const b = tr[Math.min(TRAIL - 1, j + 1)];
          const c = tr[Math.max(0, j - 1)];
          tmp.subVectors(c, b);
          tmp.set(-tmp.y, tmp.x, 0);
          let len = tmp.length();
          const fall = age <= span ? 1 - age / span : 0;
          const wdt = B * 0.5 * (0.35 + 0.65 * fall);
          // 이웃 점이 거의 겹치면 방향이 매 프레임 제멋대로 튀어 띠가 뒤집히며 깜빡입니다.
          // 그때는 앞 마디의 방향을 그대로 쓰고, 방향이 반대로 뒤집히지 않게 맞춥니다.
          if (len < B * 0.02) {
            tmp.set(px, py, 0);
            len = Math.hypot(px, py);
          } else if (tmp.x * px + tmp.y * py < 0) tmp.negate();
          if (len > 1e-6) {
            tmp.multiplyScalar(1 / len);
            px = tmp.x;
            py = tmp.y;
            tmp.multiplyScalar(wdt);
          } else tmp.set(0, 0, 0);
          const v = (k * TRAIL + j) * 2;
          tPos[v * 3] = a.x + tmp.x;
          tPos[v * 3 + 1] = a.y + tmp.y;
          tPos[v * 3 + 2] = a.z - 0.05;
          tPos[v * 3 + 3] = a.x - tmp.x;
          tPos[v * 3 + 4] = a.y - tmp.y;
          tPos[v * 3 + 5] = a.z - 0.05;
          const al = on * fall * fall * 0.55;
          for (const vv of [v, v + 1]) {
            tCol[vv * 4] = tile.hue.r;
            tCol[vv * 4 + 1] = tile.hue.g;
            tCol[vv * 4 + 2] = tile.hue.b;
            tCol[vv * 4 + 3] = al;
          }
        }
      });
      trailGeo.attributes.position.needsUpdate = true;
      trailGeo.attributes.color.needsUpdate = true;

      // 범주 이름: 정돈된 만큼만 보입니다.
      for (const k in catLabels) {
        const cl = catLabels[k];
        const members = tiles.filter((x) => x.cat.id === k);
        const settled = members.filter((x) => x.on && !x.fly).length / members.length;
        cl.label.pos.copy(cl.pos);
        group.localToWorld(cl.label.pos);
        cl.label.alpha = settled * clamp(1 - Math.abs(sh) * 2.5);
      }

      // 설명 카드
      const shown = hover >= 0 ? hover : picked;
      if (shown >= 0 && Math.abs(sh) < 0.4) {
        fillTip(shown);
        const tile = tiles[shown];
        tmp.copy(tile.holder.position);
        group.localToWorld(tmp);
        tmp.project(camera);
        const x = (tmp.x + 1) * 0.5 * width;
        const y = (1 - tmp.y) * 0.5 * height;
        const gap = 30;
        const w = tip.offsetWidth;
        const h = tip.offsetHeight;
        let tx = x < width / 2 ? x + gap : x - gap - w;
        let ty = y - h / 2;
        if (tx < 8 || tx + w > width - 8) {
          tx = clamp(x - w / 2, 8, width - 8 - w);
          ty = y > height * 0.4 ? y - gap - h : y + gap;
        }
        const minY = bar.getBoundingClientRect().bottom + 10;
        ty = clamp(ty, minY, height - h - 8);
        tip.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
        tip.classList.add('on');
      } else tip.classList.remove('on');
    },
  };
  return api;
}
