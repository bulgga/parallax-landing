import * as THREE from 'three';
import { Line2 } from 'three/addons/lines/Line2.js';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { LineGeometry } from 'three/addons/lines/LineGeometry.js';
import { glowSprite, damp, clamp, lerp, ramp } from '../util.js';

// Parallax 마크: 꼭짓점의 빛 하나와 아래 두 고리를 잇는 Λ.
// 어둠 속에서 로고의 선만 빛으로 그려진 뒤, 고른 완성형(VARIANT)으로 굳습니다.
//   1: 어두운 유리 앱 아이콘 위에 은빛 마크가 도드라진 형태
//   2: 두께 있는 은빛 엠블럼
//   3: 빛의 선으로 남는 형태
const VARIANT = (() => {
  const v = new URLSearchParams(location.search).get('logo');
  return v === '2' || v === '3' ? Number(v) : 1;
})();

// 시선(선분) 재질 시안: metal(은빛 금속, 기본), glass(구슬과 같은 유리관), neon(유리관 속 빛 심지)
const LINE = (() => {
  const v = new URLSearchParams(location.search).get('line');
  return v === 'glass' || v === 'neon' ? v : 'metal';
})();

const S = 1.3;
const A = new THREE.Vector2(0, S);
const C = [new THREE.Vector2(-1.04 * S, -S), new THREE.Vector2(1.04 * S, -S)];
const APEX_R = 0.29 * S;
const RING_R = 0.178 * S; // 고리 선의 중심 반지름
const RING_W = 0.055 * S; // 고리 선 굵기의 절반
const LINE_W = 0.062 * S; // 시선 굵기의 절반

const SWEEP = { t0: 0.5, dur: 1.75 };
const SOLID0 = 2.5;
const SOLID1 = 3.2;
const INTRO_END = 3.9;
const RING_PART = 0.38;

const easeIO = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
const easeOut = (k) => 1 - Math.pow(1 - k, 3);

// 미리 버퍼를 잡아 두고 내용만 바꾸는 굵은 빛 선
function ribbon(max, width) {
  const geo = new LineGeometry();
  geo.setPositions(new Float32Array(max * 3));
  geo.setColors(new Float32Array(max * 3));
  const mat = new LineMaterial({
    linewidth: width,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
  });
  const line = new Line2(geo, mat);
  line.frustumCulled = false;
  line.renderOrder = 10;
  const pos = geo.attributes.instanceStart.data;
  const col = geo.attributes.instanceColorStart.data;
  return {
    line,
    set(pts, lum, color) {
      const n = Math.min(pts.length, max);
      for (let i = 0; i < n - 1; i++) {
        const a = pts[i];
        const b = pts[i + 1];
        pos.array.set([a.x, a.y, a.z, b.x, b.y, b.z], i * 6);
        const la = lum[i];
        const lb = lum[i + 1];
        col.array.set([color.r * la, color.g * la, color.b * la, color.r * lb, color.g * lb, color.b * lb], i * 6);
      }
      geo.instanceCount = Math.max(0, n - 1);
      pos.needsUpdate = true;
      col.needsUpdate = true;
      line.visible = n > 1;
    },
    hide() {
      line.visible = false;
    },
  };
}

// 고리 중심에서 꼭짓점 쪽 단위 방향
function dirTo(i) {
  return new THREE.Vector2().subVectors(A, C[i]).normalize();
}

// 마크의 2D 모양: 시선 두 개. 원 세 개(꼭짓점, 아래 둘)는 모두 같은 빛나는 유리구슬이 맡습니다.
function markShapes() {
  const shapes = [];
  for (let i = 0; i < 2; i++) {
    const u = dirTo(i);
    const n = new THREE.Vector2(-u.y, u.x).multiplyScalar(LINE_W);
    const s = C[i].clone().addScaledVector(u, APEX_R * 0.6);
    const e = A.clone().addScaledVector(u, -APEX_R * 0.6);
    shapes.push(new THREE.Shape([s.clone().add(n), e.clone().add(n), e.clone().sub(n), s.clone().sub(n)]));
  }
  return shapes;
}

function roundedRect(w, h, r) {
  const s = new THREE.Shape();
  const x = -w / 2;
  const y = -h / 2;
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}

export function createLogo({ scene, reduced }) {
  const group = new THREE.Group();

  // ---------- 완성형 ----------
  let tile = null;
  let tileMat = null;
  let rimMat = null;
  let mark = null;
  if (VARIANT === 1 || VARIANT === 2) {
    const geo = new THREE.ExtrudeGeometry(markShapes(), {
      depth: VARIANT === 1 ? 0.1 : 0.22,
      bevelEnabled: true,
      bevelThickness: VARIANT === 1 ? 0.035 : 0.06,
      bevelSize: VARIANT === 1 ? 0.022 : 0.032,
      bevelSegments: 5,
      curveSegments: 56,
    });
    const metal = new THREE.MeshPhysicalMaterial({
      color: VARIANT === 1 ? '#f4f6fa' : '#d9dde6',
      metalness: 1,
      // 1번: 꼭짓점 구슬 테두리처럼 매끈하게 반짝이는 은빛(반투명한 빛 막 없이)
      roughness: VARIANT === 1 ? 0.26 : 0.3,
      clearcoat: 1,
      clearcoatRoughness: VARIANT === 1 ? 0.12 : 0.18,
      envMapIntensity: VARIANT === 1 ? 3 : 1.3,
    });
    metal.userData.env = metal.envMapIntensity;
    metal.userData.color = metal.color.clone();
    mark = new THREE.Mesh(geo, metal);
    group.add(mark);
  }
  if (VARIANT === 1) {
    // 어두운 유리 앱 아이콘
    const size = 4.7;
    const geo = new THREE.ExtrudeGeometry(roundedRect(size, size, 1.15), {
      depth: 0.24,
      bevelEnabled: true,
      // 모서리를 크고 둥글게 깎아, 테두리 반사가 가는 선(계단 현상)이 아니라 넓고 부드러운 빛으로 맺히게 합니다.
      bevelThickness: 0.2,
      bevelSize: 0.18,
      bevelSegments: 16,
      curveSegments: 64,
    });
    geo.translate(0, 0, -0.24 - 0.2);
    tileMat = new THREE.MeshPhysicalMaterial({
      color: '#1c1f29',
      metalness: 0.3,
      roughness: 0.45,
      clearcoat: 1,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0,
      sheen: 0.4,
      sheenColor: new THREE.Color('#8f9bb8'),
      sheenRoughness: 0.5,
      // 처음부터 투명 모드로 두고 불투명도만 올립니다(모드를 바꾸면 그리기 순서가 바뀌어 깜빡임).
      transparent: true,
      opacity: 0,
    });
    tileMat.userData.color = tileMat.color.clone();
    // 판의 옆면과 둥근 모서리는 짙은 흑연빛 금속 테로 감쌉니다. 앞면의 무광 유리와 질감이 갈려 판이 더 단단해 보입니다.
    rimMat = new THREE.MeshPhysicalMaterial({
      color: '#454a56',
      metalness: 1,
      roughness: 0.3,
      clearcoat: 1,
      clearcoatRoughness: 0.22,
      envMapIntensity: 0,
      transparent: true,
      opacity: 0,
    });
    tile = new THREE.Mesh(geo, [tileMat, rimMat]);
    tile.position.y = 0.04;
    group.add(tile);
  }

  // 꼭짓점: 유리구슬 안의 빛나는 심
  const glass = new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    metalness: 0,
    roughness: 0.04,
    transmission: 1,
    thickness: 0.7,
    ior: 1.5,
    iridescence: 0.35,
    iridescenceIOR: 1.3,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    envMapIntensity: 1.4,
  });
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff2da') });
  const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
  // 원 세 개는 모두 같은 크기, 같은 모양: 속이 빛으로 찬 유리구슬과 그 둘레의 후광.
  const beads = [A, C[0], C[1]].map((p) => {
    // 3번(빛만 남는 로고)은 유리 껍질 없이 세 원 모두 빛 덩어리입니다.
    const mesh = new THREE.Mesh(sphereGeo, VARIANT === 3 ? coreMat : glass);
    // 마지막 화면에서 구슬마다 따로 켜고 끌 수 있게 속 빛 재질을 하나씩 둡니다.
    const inner = new THREE.Mesh(sphereGeo, coreMat.clone());
    inner.scale.setScalar(0.5);
    mesh.add(inner);
    mesh.position.set(p.x, p.y, VARIANT === 3 ? 0 : 0.2);
    const halo = glowSprite('#ffc86b', 1, 0);
    const core = glowSprite('#fff7e6', 1, 0);
    halo.position.copy(mesh.position);
    core.position.copy(mesh.position);
    // 세 구슬 모두 꼭짓점과 똑같이, 바로 앞의 작은 빛이 유리 테두리를 또렷하게 비춥니다.
    const light = new THREE.PointLight('#ffd3a0', 0, 3.2, 2);
    light.position.set(p.x, p.y - 0.1, 0.95);
    group.add(mesh, halo, core, light);
    return { mesh, halo, core, light, inner };
  });
  // 마지막 화면의 구슬 켜짐 정도(0~1). 고른 카드에서 빛 구슬이 날아와 닿으면 1이 됩니다.
  const endLit = [1, 1, 1];

  // 시선을 구슬과 같은 유리로 만드는 시안: 구슬 사이를 잇는 유리관(neon은 속에 가는 빛 심지)
  const tubes = [];
  if (VARIANT === 1 && LINE !== 'metal') {
    if (mark) mark.visible = false;
    const tubeGeo = new THREE.CylinderGeometry(1, 1, 1, 40, 1, false);
    tubeGeo.translate(0, 0.5, 0);
    const wireMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a8').multiplyScalar(1.05) });
    for (let i = 0; i < 2; i++) {
      const u = dirTo(i);
      const from = new THREE.Vector3(C[i].x + u.x * APEX_R * 0.92, C[i].y + u.y * APEX_R * 0.92, 0.2);
      const to = new THREE.Vector3(A.x - u.x * APEX_R * 0.92, A.y - u.y * APEX_R * 0.92, 0.2);
      const len = from.distanceTo(to);
      const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
      const tube = new THREE.Mesh(tubeGeo, glass);
      tube.position.copy(from);
      tube.quaternion.copy(q);
      tube.userData.len = len;
      group.add(tube);
      let wire = null;
      if (LINE === 'neon') {
        wire = new THREE.Mesh(tubeGeo, wireMat);
        wire.position.copy(from);
        wire.quaternion.copy(q);
        group.add(wire);
      }
      tubes.push({ tube, wire, len });
    }
  }
  const apex = beads[0].mesh;
  // 꼭짓점 구슬이 실제 빛이 되어 판과 금속 선을 비춥니다(판 위에 따뜻한 빛 웅덩이, 선에 반짝임).
  // 빛을 켜고 끄면 셰이더가 다시 만들어지므로 늘 두고 세기만 바꿉니다.
  // 판 뒤의 은은한 역광: 어두운 배경에서 판의 윤곽이 떠오르게 합니다.
  const backlight = glowSprite('#5d6f9c', 11, 0);
  backlight.position.set(0, 0.3, -1.6);
  backlight.renderOrder = -50;
  group.add(backlight);
  scene.add(group);

  // ---------- 빛 선 ----------
  const trailN = 44;
  const drawN = 110;
  const trails = [0, 1].map(() => ribbon(trailN, 2.6));
  const drawn = [0, 1].map(() => ribbon(drawN, VARIANT === 3 ? 2.6 : 2.4));
  const heads = [0, 1].map(() => glowSprite('#ffffff', 0.3, 0));
  [...trails, ...drawn].forEach((r) => group.add(r.line));
  heads.forEach((h) => {
    h.renderOrder = 11;
    h.material.depthTest = false;
    group.add(h);
  });
  const trailPts = Array.from({ length: trailN }, () => new THREE.Vector3());
  const trailLum = new Float32Array(trailN);
  const drawPts = Array.from({ length: drawN }, () => new THREE.Vector3());
  const drawLum = new Float32Array(drawN);
  const white = new THREE.Color(1.6, 1.5, 1.35);
  const warm = new THREE.Color(1.5, 1.15, 0.7);

  // 한 획: 고리를 한 바퀴 돈 뒤 꼭짓점으로 올라갑니다.
  const zLine = VARIANT === 1 ? 0.16 : VARIANT === 2 ? 0.3 : 0;
  function stroke(i, tau, out) {
    const s = i === 0 ? -1 : 1;
    const c = C[i];
    const u = dirTo(i);
    if (tau < RING_PART) {
      const exit = Math.atan2(u.y, u.x);
      const th = exit - s * Math.PI * 2 * (1 - tau / RING_PART);
      out.set(c.x + Math.cos(th) * RING_R, c.y + Math.sin(th) * RING_R, zLine);
    } else {
      const f = (tau - RING_PART) / (1 - RING_PART);
      out.set(
        lerp(c.x + u.x * RING_R, A.x - u.x * APEX_R, f),
        lerp(c.y + u.y * RING_R, A.y - u.y * APEX_R, f),
        zLine
      );
    }
    return out;
  }

  // ---------- 인트로 상태 ----------
  let introT = reduced ? INTRO_END : -0.6;
  let skipping = false;
  const intro = {
    active: introT < INTRO_END,
    afterimage: 0,
    reveal: introT >= INTRO_END ? 1 : 0,
    ui: introT >= INTRO_END,
    push: 0,
    glint: 0,
  };
  let sway = 0;
  let swayX = 0;
  const tmpScale = new THREE.Vector3();

  return {
    group,
    intro,
    variant: VARIANT,
    fitH: VARIANT === 1 ? 8.4 : 6.2,
    fitWP: VARIANT === 1 ? 8.6 : 6.2,
    endLit,
    // 구슬 i의 장면 속 위치와 반지름
    beadWorld(i, out) {
      const m = beads[i].mesh;
      m.getWorldPosition(out);
      return m.getWorldScale(tmpScale).x;
    },
    restart() {
      introT = -0.6;
      skipping = false;
      intro.active = true;
    },
    finish() {
      introT = INTRO_END;
      intro.active = false;
    },
    skip() {
      if (introT > 0.8 && introT < SOLID0 - 0.1) {
        introT = SOLID0 - 0.1;
        skipping = true;
      }
    },
    update({ w, t, dt, pointer, shift, viewH }) {
      if (introT < INTRO_END) {
        introT += dt * (skipping ? 1.6 : 1);
        intro.active = introT < INTRO_END;
      }
      const it = introT;
      const solid = easeOut(clamp((it - SOLID0) / (SOLID1 - SOLID0)));
      intro.afterimage = it < SOLID0 ? 0.9 : lerp(0.9, 0, clamp((it - SOLID0) / 0.4));
      intro.reveal = ramp(it, 2.7, 3.9);
      intro.ui = it > 3.0;
      intro.push = (1 - easeIO(clamp(it / INTRO_END))) * 2.2;
      intro.glint = 1 - easeIO(clamp((it - SOLID0 + 0.1) / 1.3));

      // 첫 화면(또는 마지막 화면)의 글과 함께 위아래로 움직여, 다른 구간과 겹치지 않습니다.
      const atEnd = !intro.active && Math.abs(shift.hero) > Math.abs(shift.cta);
      const sh = intro.active ? 0 : atEnd ? shift.cta : shift.hero;
      const vis = intro.active || Math.abs(sh) < 1.05 ? 1 : 0;
      group.visible = vis > 0.01;
      group.position.y = -sh * viewH;
      if (!group.visible) return;
      group.scale.setScalar(lerp(0.7, 1, vis));

      // 천천히 흔들리고 포인터를 따라 기웁니다.
      // 저절로 흔들리지 않습니다(흔들리면 유리 구슬 반사와 조명이 같이 변해 빛이 깜빡이는 것처럼 보임).
      // 포인터를 따라서만 살짝 기웁니다.
      const swayTarget = reduced ? 0 : pointer.x * 0.16 * solid;
      sway += (swayTarget - sway) * damp(3, dt);
      swayX += ((reduced ? 0 : -pointer.y * 0.1) * solid - swayX) * damp(3, dt);
      group.rotation.set(swayX, sway, 0);

      // 완성형이 빛에서 솟아오릅니다.
      if (mark) {
        // 깊이만 늘리면 앞면이 한 번에 나타나므로 반사와 색도 함께 서서히 올립니다.
        const m = mark.material;
        const k = easeIO(clamp((it - SOLID0 + 0.05) / 0.75));
        mark.scale.set(1, 1, Math.max(0.001, solid));
        m.envMapIntensity = m.userData.env * k;
        m.color.copy(m.userData.color).multiplyScalar(k);
        mark.visible = k > 0.001 && !tubes.length;
      }
      if (tile) {
        const k = easeIO(clamp((it - SOLID0 + 0.1) / 1.3));
        // 가장자리 반사광까지 한꺼번에 서서히 드러나도록 불투명도로 올립니다.
        tileMat.envMapIntensity = 1.1 * k;
        tileMat.sheen = 0.4 * k;
        tileMat.color.copy(tileMat.userData.color).multiplyScalar(0.4 + 0.6 * k);
        tileMat.opacity = k * k;
        tileMat.depthWrite = k > 0.98;
        rimMat.envMapIntensity = 1.5 * k;
        rimMat.opacity = k * k;
        rimMat.depthWrite = k > 0.98;
        tile.visible = k > 0.001;
        tile.scale.setScalar(0.94 + 0.06 * k);
      }

      // 꼭짓점: 두 시선이 만나는 순간 처음으로 켜집니다.
      const arrive = SWEEP.t0 + SWEEP.dur;
      const e = it - arrive;
      const flash = e > 0 ? Math.exp(-e * 5) : 0;
      const ember = ramp(it, arrive - 0.12, arrive + 0.1);
      const ar = APEX_R * (VARIANT === 3 ? 0.8 : 1) * (0.3 + 0.7 * easeOut(clamp((it - SOLID0 + 0.3) / 0.6)));
      // 아래 두 구슬은 로고가 굳을 때 함께 켜집니다. 완성 뒤에는 세 구슬이 똑같이 빛납니다.
      const lowEmber = ramp(it, SOLID0 - 0.4, SOLID0 + 0.2);
      beads.forEach((b, i) => {
        const lit = atEnd ? endLit[i] : 1;
        const em = (i === 0 ? ember : lowEmber) * lit;
        const fl = i === 0 ? flash : 0;
        b.mesh.scale.setScalar(Math.max(1e-4, ar));
        b.mesh.visible = it > SOLID0 - 0.3;
        b.halo.scale.setScalar(APEX_R * (5 + fl * 2.5));
        b.halo.material.opacity = 0.17 * em * vis;
        b.light.intensity = (2.2 + fl * 8) * em * vis;
        b.core.scale.setScalar(APEX_R * (2.2 + fl * 2));
        b.core.material.opacity = Math.min(1, 0.4 * em + fl * 0.5) * vis * (1 - 0.7 * solid);
      });
      const tubeK = easeOut(clamp((it - SOLID0 + 0.1) / 0.7));
      for (const tb of tubes) {
        const r = Math.max(1e-4, LINE_W * 0.95 * tubeK);
        tb.tube.scale.set(r, tb.len, r);
        tb.tube.visible = tubeK > 0.001;
        if (tb.wire) {
          tb.wire.scale.set(r * 0.3, tb.len, r * 0.3);
          tb.wire.visible = tb.tube.visible;
        }
      }
      coreMat.color.setRGB(1, 0.95, 0.86).multiplyScalar((VARIANT === 3 ? 1.35 : 0.85) + flash * 2 + (1 - solid) * 1.5);
      beads.forEach((b, i) => {
        const lit = atEnd ? endLit[i] : 1;
        b.inner.material.color.copy(coreMat.color).multiplyScalar(0.12 + 0.88 * lit);
      });
      backlight.material.opacity = 0.3 * solid * vis;

      // ---- 빛 선 ----
      const drawK = clamp((it - SWEEP.t0) / SWEEP.dur);
      const keep = VARIANT === 3 ? 0.85 : 0; // 1번은 굳은 뒤 은빛 선만 남습니다.
      const lineLum = lerp(1, keep, solid);
      // 길이가 0에 가까운 선은 네모난 점으로 보이므로, 선이 조금 자란 뒤에 서서히 밝힙니다.
      const born = easeIO(clamp((it - SWEEP.t0 - 0.14) / 0.3));
      for (let i = 0; i < 2; i++) {
        if (drawK > 0 && born > 0 && lineLum > 0.003) {
          const tauEnd = easeIO(drawK);
          for (let j = 0; j < drawN; j++) stroke(i, (j / (drawN - 1)) * tauEnd, drawPts[j]);
          // 굳은 뒤에는 고리를 도는 부분은 꺼지고 두 시선만 남습니다(구슬 위에 빛 고리가 덧그려지지 않게).
          for (let j = 0; j < drawN; j++) {
            const tau = (j / (drawN - 1)) * tauEnd;
            drawLum[j] = lineLum * born * (tau < RING_PART ? 1 - solid : 1);
          }
          drawn[i].set(drawPts, drawLum, warm);
        } else drawn[i].hide();

        const running = it >= SWEEP.t0 && it < SWEEP.t0 + SWEEP.dur + 0.12;
        if (running) {
          const tau = easeIO(drawK);
          const tail = Math.max(0, (it - SWEEP.t0 - SWEEP.dur) / 0.12);
          for (let j = 0; j < trailN; j++) {
            stroke(i, clamp(tau - j * 0.006), trailPts[j]);
            const fall = 1 - j / (trailN - 1);
            trailLum[j] = fall * fall * (1 - tail) * (tau - j * 0.006 < 0 ? 0 : 1) * born;
          }
          if (born > 0) trails[i].set(trailPts, trailLum, white);
          else trails[i].hide();
          heads[i].visible = true;
          heads[i].position.copy(trailPts[0]);
          // 어둠 속에서 빛점이 갑자기 켜지지 않도록 처음 잠깐 서서히 밝힙니다.
          const birth = easeIO(clamp((it - SWEEP.t0) / 0.22));
          heads[i].material.opacity = (1 - tail) * 0.7 * birth;
          heads[i].scale.setScalar(0.22 + 0.1 * Math.sin(drawK * Math.PI));
        } else {
          trails[i].hide();
          heads[i].visible = false;
        }
      }
    },
  };
}
