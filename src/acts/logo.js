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

// 마크는 판의 6할 남짓만 차지하게 둡니다(공식 아이콘처럼 둘레에 여백).
const S = 1.15;
const A = new THREE.Vector2(0, S);
const C = [new THREE.Vector2(-1.04 * S, -S), new THREE.Vector2(1.04 * S, -S)];
const APEX_R = 0.29 * S;
const RING_R = 0.19 * S; // 고리 선의 중심 반지름
const LINE_W = 0.08 * S; // 시선 굵기의 절반(공식 마크처럼 고리 선과 비슷한 굵기)
// 완성형 고리: 인트로에서 빛으로 그린 고리와 같은 자리, 같은 크기로 굳습니다.
const RING_TUBE = VARIANT === 2 ? 0.08 * S : 0.076 * S; // 고리 단면 반지름(공식 마크처럼 시선 막대와 비슷한 굵기)
const RING_Z = VARIANT === 2 ? 0.11 : 0.04; // 시선 막대 두께의 가운데
// 꼭짓점은 판에서 앞으로 떠 있습니다. 시점을 옮기면 꼭짓점과 고리가 서로 어긋나 보여, 로고가 스스로 시차를 보여 줍니다.
const APEX_LIFT = VARIANT === 3 ? 0 : 0.42;
// 높이(y)에 따른 앞으로 뜬 정도: 고리 높이에서 0, 꼭짓점 높이에서 APEX_LIFT
const liftAt = (y) => APEX_LIFT * Math.min(1, Math.max(0, (y - C[0].y) / (A.y - C[0].y)));
// 1번 시선 막대의 둥근 모서리 크기. 모양은 그만큼 가늘게 잡아 겉 굵기는 그대로 둡니다.
const BAR_BEVEL = 0.042;

const SWEEP = { t0: 0.5, dur: 1.75 };
const SOLID0 = 2.5;
const SOLID1 = 3.2;
const INTRO_END = 3.9;
const RING_PART = 0.38;

// 첫 장면과 마지막 장면은 원본 앱 아이콘을 그대로 씁니다(재해석한 3D 아이콘은 ?logo=3d로만 봅니다).
const FLAT = new URLSearchParams(location.search).get('logo') !== '3d';
// 원본 아이콘 모드도 같은 인트로를 씁니다: 어둠 속에서 빛이 선을 그리고, 그 자리에서 아이콘 판이 굳습니다.
const FLAT_END = INTRO_END;
// 원본 아이콘을 장면에 놓는 크기: 꼭짓점과 두 고리가 3D 마크와 같은 자리에 오도록 맞춘 값
const ICON = 5.3;
const ICON_CY = A.y - (0.5 - 0.274) * ICON;
// 빛으로 그리는 획이 아이콘의 고리와 정확히 겹치도록, 원본 모드에서는 고리 자리를 아이콘에서 잽니다.
if (FLAT) {
  C[0].set((0.268 - 0.5) * ICON, ICON_CY - (0.706 - 0.5) * ICON);
  C[1].set((0.732 - 0.5) * ICON, ICON_CY - (0.706 - 0.5) * ICON);
}

// 아이콘 판의 3D 몸체: 앞면은 원본 아이콘과 같은 둥근 사각형, 둘레는 둥글게 깎인 금속 테로 뒤로 말려 들어갑니다.
function iconSlab() {
  const h = ICON / 2;
  const r = 0.2 * ICON;
  // 곡선 이음새에서 테가 꺾이지 않도록, 둘레를 같은 간격의 점으로 직접 만듭니다(겹치는 점 없음).
  const pts = [];
  const N = 40;
  const corners = [[h - r, h - r, 0], [-h + r, h - r, Math.PI / 2], [-h + r, -h + r, Math.PI], [h - r, -h + r, Math.PI * 1.5]];
  for (const [cx, cy, a0] of corners) {
    for (let i = 0; i <= N; i++) {
      const a = a0 + (i / N) * (Math.PI / 2);
      pts.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
  }
  const s = new THREE.Shape(pts);
  const depth = 0.3;
  const bt = 0.17;
  const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: true, bevelThickness: bt, bevelSize: 0.17, bevelSegments: 10 });
  geo.translate(0, 0, -depth - bt); // 앞면이 z=0에 옵니다.
  return geo;
}

// 원본 앱 아이콘을 고해상도로 다시 그립니다(검은 판, 은빛 막대, 흰 테 고리, 흰 빛이 도는 꼭짓점).
function iconTexture() {
  const N = 2048;
  const c = document.createElement('canvas');
  c.width = c.height = N;
  const g = c.getContext('2d');
  const u = (v) => v * N;
  // 판
  const r = u(0.2);
  g.beginPath();
  g.roundRect(0, 0, N, N, r);
  const bg = g.createLinearGradient(0, 0, 0, N);
  bg.addColorStop(0, '#202020');
  bg.addColorStop(1, '#121212');
  g.fillStyle = bg;
  g.fill();
  g.save();
  g.clip();
  // 꼭짓점 둘레의 흰 빛
  const ax = u(0.5);
  const ay = u(0.274);
  const halo = g.createRadialGradient(ax, ay, 0, ax, ay, u(0.2));
  halo.addColorStop(0, 'rgba(255,255,255,0.42)');
  halo.addColorStop(0.35, 'rgba(255,255,255,0.15)');
  halo.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, N, N);
  // 은빛 막대
  const rings = [[u(0.268), u(0.706)], [u(0.732), u(0.706)]];
  const ringOuter = u(0.05);
  const ringW = u(0.019);
  g.lineCap = 'butt';
  g.lineWidth = u(0.031);
  for (const [x, y] of rings) {
    const dx = ax - x;
    const dy = ay - y;
    const d = Math.hypot(dx, dy);
    const sx = x + (dx / d) * (ringOuter - ringW * 0.5);
    const sy = y + (dy / d) * (ringOuter - ringW * 0.5);
    const lg = g.createLinearGradient(sx, sy, ax, ay);
    lg.addColorStop(0, '#a4a4a9');
    lg.addColorStop(0.6, '#c9c9cd');
    lg.addColorStop(1, '#dedee1');
    g.strokeStyle = lg;
    g.beginPath();
    g.moveTo(sx, sy);
    g.lineTo(ax, ay);
    g.stroke();
  }
  // 흰 테 고리(속은 판 색 그대로 비어 있음)
  for (const [x, y] of rings) {
    g.beginPath();
    g.arc(x, y, ringOuter - ringW / 2, 0, Math.PI * 2);
    g.fillStyle = '#171717';
    g.fill();
    g.lineWidth = ringW;
    g.strokeStyle = '#ececee';
    g.stroke();
  }
  // 꼭짓점 구슬: 무광 은회색
  const ar = u(0.066);
  const sp = g.createRadialGradient(ax - ar * 0.35, ay - ar * 0.4, ar * 0.05, ax, ay, ar);
  sp.addColorStop(0, '#f1f1f3');
  sp.addColorStop(0.55, '#cfcfd2');
  sp.addColorStop(1, '#a3a3a8');
  g.fillStyle = sp;
  g.beginPath();
  g.arc(ax, ay, ar, 0, Math.PI * 2);
  g.fill();
  g.restore();
  // 판 가장자리의 아주 가는 밝은 테
  g.beginPath();
  g.roundRect(u(0.002), u(0.002), N - u(0.004), N - u(0.004), r);
  g.lineWidth = u(0.003);
  g.strokeStyle = 'rgba(255,255,255,0.16)';
  g.stroke();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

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

// 마크의 2D 모양: 시선 두 개. 공식 마크처럼 꼭짓점은 빛나는 유리구슬, 아래 둘은 속이 빈 금속 고리입니다.
// 고리 둘은 바라보는 두 자리(시선), 꼭짓점은 두 시선이 만나는 하나의 점(진실)입니다.
function markShapes() {
  const shapes = [];
  for (let i = 0; i < 2; i++) {
    const u = dirTo(i);
    const n = new THREE.Vector2(-u.y, u.x).multiplyScalar(VARIANT === 1 ? LINE_W - BAR_BEVEL : LINE_W);
    // 막대 끝은 고리 단면의 가운데에서 끝나 고리 속에 묻힙니다.
    const s = C[i].clone().addScaledVector(u, RING_R);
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

// 시선 막대와 고리의 은빛 금속
function metalMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    color: VARIANT === 1 ? '#f4f6fa' : '#d9dde6',
    metalness: 1,
    // 1번: 꼭짓점 구슬 테두리처럼 매끈하게 반짝이는 은빛(반투명한 빛 막 없이)
    roughness: VARIANT === 1 ? 0.26 : 0.3,
    clearcoat: 1,
    clearcoatRoughness: VARIANT === 1 ? 0.12 : 0.18,
    envMapIntensity: VARIANT === 1 ? 3 : 1.3,
  });
  m.userData.env = m.envMapIntensity;
  m.userData.color = m.color.clone();
  return m;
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
      // 1번: 모서리를 크게 깎아 단면이 둥근 막대가 되게 합니다(길이 방향으로 반사 줄이 맺힘).
      depth: VARIANT === 1 ? 0.05 : 0.22,
      bevelEnabled: true,
      bevelThickness: VARIANT === 1 ? 0.05 : 0.06,
      bevelSize: VARIANT === 1 ? BAR_BEVEL : 0.032,
      bevelSegments: VARIANT === 1 ? 8 : 5,
      curveSegments: 56,
    });
    // 꼭짓점 쪽으로 갈수록 앞으로 기울입니다.
    const pos = geo.attributes.position;
    for (let k = 0; k < pos.count; k++) pos.setZ(k, pos.getZ(k) + liftAt(pos.getY(k)));
    geo.computeVertexNormals();
    mark = new THREE.Mesh(geo, metalMaterial());
    group.add(mark);
  }

  // 아래 두 고리: 시선 막대와 같은 은빛 금속. 끝맺음에서 하나씩 켜지도록 재질을 따로 둡니다.
  // 3번(빛만 남는 로고)은 빛으로 그린 고리가 그대로 남으므로 자리 표시만 둡니다.
  const ringGeo = VARIANT === 3 ? null : new THREE.TorusGeometry(RING_R, RING_TUBE, 40, 120);
  const rings = C.map((p) => {
    const mat = ringGeo ? metalMaterial() : null;
    // 둥근 고리는 납작한 막대보다 주변 빛을 많이 받아 번져 보이므로 반사를 조금 낮춥니다.
    if (mat) mat.userData.env *= 0.45;
    const mesh = ringGeo ? new THREE.Mesh(ringGeo, mat) : new THREE.Object3D();
    mesh.position.set(p.x, p.y, ringGeo ? RING_Z : 0);
    // 고리 앞의 작은 따뜻한 빛: 금속 고리에 반짝임을, 판 위에 은은한 빛 웅덩이를 남깁니다.
    const light = new THREE.PointLight('#ffffff', 0, 2.6, 2);
    light.position.set(p.x, p.y - 0.05, 0.8);
    // 끝맺음에서 빛 구슬이 고리 속으로 들어가는 순간만 잠깐 번지는 빛
    const halo = glowSprite('#ffffff', 1, 0);
    halo.position.set(p.x, p.y, RING_Z + 0.1);
    group.add(mesh, light, halo);
    return { mesh, mat, light, halo };
  });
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
      // 공식 아이콘의 검정 판(푸른 기 없이)
      color: '#141416',
      metalness: 0.3,
      roughness: 0.45,
      clearcoat: 1,
      clearcoatRoughness: 0.32,
      envMapIntensity: 0,
      sheen: 0.4,
      sheenColor: new THREE.Color('#a0a0a4'),
      sheenRoughness: 0.5,
      // 처음부터 투명 모드로 두고 불투명도만 올립니다(모드를 바꾸면 그리기 순서가 바뀌어 깜빡임).
      transparent: true,
      opacity: 0,
    });
    tileMat.userData.color = tileMat.color.clone();
    // 판의 옆면과 둥근 모서리는 짙은 흑연빛 금속 테로 감쌉니다. 앞면의 무광 유리와 질감이 갈려 판이 더 단단해 보입니다.
    rimMat = new THREE.MeshPhysicalMaterial({
      // 너무 어두우면 판 둘레가 검은 선(스티커 테두리)처럼 보여, 빛을 받는 밝은 흑연빛으로 둡니다.
      color: '#8a8a8e',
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
  const coreMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff') });
  // 꼭짓점 구슬: 공식 마크처럼 은회색으로 매끈한 구슬. 둘레의 흰 빛(후광)이 판 위로 번집니다.
  const apexMat = new THREE.MeshPhysicalMaterial({
    color: '#e4e4e7',
    metalness: 0.55,
    roughness: 0.3,
    clearcoat: 1,
    clearcoatRoughness: 0.15,
    envMapIntensity: 1.5,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.12,
  });
  const sphereGeo = new THREE.SphereGeometry(1, 48, 32);
  // 꼭짓점 하나만 빛나는 구슬: 속이 빛으로 찬 유리구슬과 그 둘레의 후광.
  const bead = (() => {
    // 3번(빛만 남는 로고)은 유리 껍질 없이 빛 덩어리입니다.
    const mesh = new THREE.Mesh(sphereGeo, VARIANT === 3 ? coreMat : apexMat);
    // 마지막 화면에서 따로 켜고 끌 수 있게 속 빛 재질을 따로 둡니다.
    const inner = new THREE.Mesh(sphereGeo, coreMat.clone());
    inner.scale.setScalar(0.5);
    mesh.add(inner);
    mesh.position.set(A.x, A.y, VARIANT === 3 ? 0 : 0.2 + APEX_LIFT);
    const halo = glowSprite('#ffffff', 1, 0);
    const core = glowSprite('#ffffff', 1, 0);
    halo.position.copy(mesh.position);
    core.position.copy(mesh.position);
    // 바로 앞의 작은 빛이 유리 테두리를 또렷하게 비춥니다.
    const light = new THREE.PointLight('#ffffff', 0, 3.2, 2);
    // 빛은 구슬 조금 위 앞에 둡니다(아래에 두면 두 막대가 만나는 곳에 주황 얼룩이 맺힘).
    light.position.set(A.x, A.y + 0.12, 0.95 + APEX_LIFT);
    group.add(mesh, halo, core, light);
    return { mesh, halo, core, light, inner };
  })();
  // 마지막 화면의 켜짐 정도(0~1): 0은 꼭짓점 구슬, 1·2는 아래 두 고리.
  // 고른 카드에서 빛 구슬이 날아와 닿으면 1이 됩니다.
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
      const from = new THREE.Vector3(C[i].x + u.x * RING_R, C[i].y + u.y * RING_R, RING_Z);
      const to = new THREE.Vector3(A.x - u.x * APEX_R * 0.92, A.y - u.y * APEX_R * 0.92, 0.2 + liftAt(A.y - u.y * APEX_R * 0.92));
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
  // 꼭짓점 구슬이 실제 빛이 되어 판과 금속 선을 비춥니다(판 위에 따뜻한 빛 웅덩이, 선에 반짝임).
  // 빛을 켜고 끄면 셰이더가 다시 만들어지므로 늘 두고 세기만 바꿉니다.
  // 판 뒤의 은은한 역광: 어두운 배경에서 판의 윤곽이 떠오르게 합니다.
  // 판 뒤 역광도 푸른빛 대신 중성 흰빛(공식 아이콘의 흰 조명)
  const backlight = glowSprite('#808086', 11, 0);
  backlight.position.set(0, 0.3, -1.6);
  backlight.renderOrder = -50;
  group.add(backlight);
  scene.add(group);

  // 원본 아이콘 판
  const iconMat = new THREE.MeshBasicMaterial({ map: FLAT ? iconTexture() : null, transparent: true, opacity: 0, toneMapped: false, depthWrite: false });
  const icon = new THREE.Mesh(new THREE.PlaneGeometry(ICON, ICON), iconMat);
  icon.position.set(0, ICON_CY, 0);
  icon.visible = FLAT;
  group.add(icon);
  // 아이콘이 드러나는 방식: 은빛 막대·고리(밝은 부분)는 빛 선이 식는 자리에서 먼저, 검은 판은 꼭짓점 별빛이 닿는 만큼 퍼지며 드러납니다.
  const reveal = { uMark: { value: FLAT ? 0 : 1 }, uPlate: { value: FLAT ? 0 : 1 }, uApex: { value: new THREE.Vector2(0.5, 1 - 0.274) } };
  iconMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, reveal);
    sh.fragmentShader = sh.fragmentShader
      .replace('void main() {', 'uniform float uMark; uniform float uPlate; uniform vec2 uApex; void main() {')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float lum = dot(sampledDiffuseColor.rgb, vec3(0.3, 0.55, 0.15));
          float markA = smoothstep(0.18, 0.4, lum) * uMark;
          float d = distance(vMapUv, uApex);
          float R = uPlate * 1.25;
          float plateA = 1.0 - smoothstep(R - 0.3, R, d);
          // 아직 다 드러나지 않은 판은 별빛에서 멀수록 어둡게(별이 판을 비추는 느낌)
          float lit = mix(0.35 + 0.9 * exp(-d * 3.2), 1.0, uPlate * uPlate);
          diffuseColor.rgb *= mix(1.0, lit, 1.0 - markA);
          diffuseColor.a *= max(markA, plateA);
        }`
      );
  };
  // 아이콘의 두께: 짙은 판과 빛을 받는 흑연빛 금속 테
  let slab = null;
  let slabFace = null;
  let slabRim = null;
  let flare = null;
  if (FLAT) {
    // 테는 매끈한 금속이되 너무 거울 같지 않게 둡니다(가는 반사가 화소 단위로 깜빡이면 지직거려 보임).
    const off = { polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 };
    slabFace = new THREE.MeshStandardMaterial({ color: '#151515', metalness: 0.2, roughness: 0.6, envMapIntensity: 0.3, transparent: true, opacity: 0, ...off });
    slabRim = new THREE.MeshStandardMaterial({ color: '#a2a2a8', metalness: 1, roughness: 0.34, envMapIntensity: 1.1, transparent: true, opacity: 0, ...off });
    slab = new THREE.Mesh(iconSlab(), [slabFace, slabRim]);
    slab.position.set(0, ICON_CY, -0.002);
    group.add(slab);
    icon.position.z = 0.012;
    icon.renderOrder = 2;
    // 꼭짓점의 별빛: 밝은 심과 가로로 긴 빛줄기, 세로·사선의 짧은 회절 빛살
    flare = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        depthTest: false,
        toneMapped: false,
        blending: THREE.AdditiveBlending,
        uniforms: { uI: { value: 0 }, uRot: { value: 0 }, uSpike: { value: 1 } },
        vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
        fragmentShader: `
          uniform float uI; uniform float uRot; uniform float uSpike; varying vec2 vUv;
          float streak(vec2 p, float ang, float len, float thin){
            float c = cos(ang), s = sin(ang);
            vec2 q = vec2(c * p.x + s * p.y, -s * p.x + c * p.y);
            return exp(-abs(q.y) * thin) * exp(-abs(q.x) * len);
          }
          void main(){
            vec2 p = (vUv - 0.5) * 2.0;
            float r = length(p);
            float core = exp(-r * r * 400.0) * 0.9 + exp(-r * r * 60.0) * 0.16 + exp(-r * 6.0) * 0.08;
            float sp = streak(p, uRot, 2.2, 140.0) * 0.9
                     + streak(p, uRot + 1.5708, 4.5, 160.0) * 0.55
                     + streak(p, uRot + 0.785, 9.0, 220.0) * 0.22
                     + streak(p, uRot - 0.785, 9.0, 220.0) * 0.22;
            float a = (core + sp * uSpike) * uI * smoothstep(1.0, 0.7, r);
            gl_FragColor = vec4(vec3(1.0, 0.99, 0.97) * a, 1.0);
          }`,
      })
    );
    flare.position.set(A.x, A.y, 0.06);
    flare.renderOrder = 12;
    group.add(flare);

  }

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
  // 빛으로 그리는 획도 금빛 대신 흰빛(공식 마크의 흰 조명)
  const warm = new THREE.Color(1.45, 1.42, 1.36);
  const WARM0 = warm.clone();
  const SILVER = new THREE.Color(0.78, 0.78, 0.8);
  const smoothstep01 = (a, b, v) => {
    const x = clamp((v - a) / (b - a));
    return x * x * (3 - 2 * x);
  };

  // 한 획: 고리를 한 바퀴 돈 뒤 꼭짓점으로 올라갑니다.
  const zLine = FLAT ? 0.03 : VARIANT === 1 ? 0.16 : VARIANT === 2 ? 0.3 : 0;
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
      const y = lerp(c.y + u.y * RING_R, A.y - u.y * APEX_R, f);
      out.set(lerp(c.x + u.x * RING_R, A.x - u.x * APEX_R, f), y, zLine + liftAt(y));
    }
    return out;
  }

  // ---- 빛 선: 어둠 속에서 두 고리를 돌아 꼭짓점으로 올라가는 획 ----
  function drawLines(it, solid, keep, fadeRing) {
    const drawK = clamp((it - SWEEP.t0) / SWEEP.dur);
    const lineLum = lerp(1, keep, solid);
    // 길이가 0에 가까운 선은 네모난 점으로 보이므로, 선이 조금 자란 뒤에 서서히 밝힙니다.
    const born = easeIO(clamp((it - SWEEP.t0 - 0.14) / 0.3));
    for (let i = 0; i < 2; i++) {
      if (drawK > 0 && born > 0 && lineLum > 0.003) {
        const tauEnd = easeIO(drawK);
        for (let j = 0; j < drawN; j++) stroke(i, (j / (drawN - 1)) * tauEnd, drawPts[j]);
        // 1·2번은 굳으면서 빛으로 그린 고리가 금속 고리에 자리를 내줍니다. 3번은 빛 고리가 그대로 남습니다.
        for (let j = 0; j < drawN; j++) {
          const tau = (j / (drawN - 1)) * tauEnd;
          drawLum[j] = lineLum * born * (tau < RING_PART && fadeRing ? 1 - solid : 1);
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
  }

  // ---------- 인트로 상태 ----------
  // 첫 빛이 너무 늦게 나오면 화면이 멈춘 것처럼 보이므로 어둠은 짧게 둡니다.
  let introT = reduced ? (FLAT ? FLAT_END : INTRO_END) : FLAT ? -0.15 : -0.25;
  let skipping = false;
  const intro = {
    active: introT < (FLAT ? FLAT_END : INTRO_END),
    afterimage: 0,
    reveal: introT >= (FLAT ? FLAT_END : INTRO_END) ? 1 : 0,
    ui: introT >= (FLAT ? FLAT_END : INTRO_END),
    push: 0,
    glint: 0,
  };
  let sway = 0;
  let swayX = 0;
  const tmpScale = new THREE.Vector3();

  // 원본 아이콘 모드: 3D 마크는 숨기고(끝맺음이 쓰는 자리 정보만 남김) 아이콘 판 하나만 보여 줍니다.
  if (FLAT) {
    if (mark) mark.visible = false;
    if (tile) tile.visible = false;
    rings.forEach((r) => {
      r.mesh.visible = false;
      r.light.intensity = 0;
      r.halo.material.opacity = 0;
    });
    bead.mesh.visible = false;
    bead.mesh.scale.setScalar(APEX_R);
    bead.light.intensity = 0;
    bead.halo.material.opacity = 0;
    bead.core.material.opacity = 0;
    bead.mesh.position.z = 0.03;
    // 원본 아이콘 모드에서는 점 조명을 쓰지 않습니다(모든 금속 재질의 계산이 가벼워집니다).
    rings.forEach((r) => group.remove(r.light));
    group.remove(bead.light);
    bead.halo.visible = bead.core.visible = false;
    bead.halo.position.z = bead.core.position.z = 0.05;
    tubes.forEach((tb) => (tb.tube.visible = false));
    backlight.position.y = ICON_CY;
  }
  function flatUpdate({ dt, pointer, shift, viewH }) {
    if (introT < FLAT_END) {
      introT += dt * (skipping ? 1.6 : 1);
      intro.active = introT < FLAT_END;
    }
    const it = introT;
    intro.afterimage = it < SOLID0 ? 0.9 : lerp(0.9, 0, clamp((it - SOLID0) / 0.4));
    intro.reveal = ramp(it, 2.7, 3.9);
    intro.ui = it > 3.35;
    intro.push = (1 - easeIO(clamp(it / FLAT_END))) * 1.8;
    intro.glint = 0;
    const atEnd = !intro.active && Math.abs(shift.hero) > Math.abs(shift.cta);
    const sh = intro.active ? 0 : atEnd ? shift.cta : shift.hero;
    group.visible = intro.active || Math.abs(sh) < 1.05;
    group.position.y = -sh * viewH;
    if (!group.visible) return;
    group.scale.setScalar(1);

    // 빛 선이 다 그려지면, 그 빛이 같은 자리에서 식어 은빛 막대와 고리가 됩니다.
    const arrive = SWEEP.t0 + SWEEP.dur;
    const markK = easeIO(clamp((it - arrive - 0.05) / 0.8));
    // 검은 판은 꼭짓점 별빛이 닿는 만큼 퍼지며 드러나고, 두께와 금속 테는 가장 마지막에 빛을 받습니다.
    const plateK = easeIO(clamp((it - arrive - 0.25) / 1.45));
    const rimK = easeIO(clamp((it - arrive - 1.0) / 0.9));
    sway += ((reduced ? 0 : pointer.x * 0.22) - sway) * damp(3, dt);
    swayX += ((reduced ? 0 : -pointer.y * 0.14) - swayX) * damp(3, dt);
    group.rotation.set(swayX, sway, 0);

    // 끝맺음: 고른 카드의 빛이 닿기 전에는 아이콘이 어둡게 가라앉아 있다가, 닿을수록 밝아집니다.
    const lit = atEnd ? endLit[0] * 0.5 + endLit[1] * 0.25 + endLit[2] * 0.25 : 1;
    reveal.uMark.value = markK;
    reveal.uPlate.value = plateK;
    iconMat.opacity = markK > 0.001 ? 1 : 0;
    iconMat.color.setScalar(0.38 + 0.62 * lit);
    slabFace.opacity = rimK;
    slabRim.opacity = rimK * rimK;
    slabFace.depthWrite = slabRim.depthWrite = rimK > 0.98;
    slab.visible = rimK > 0.001;
    slabRim.envMapIntensity = 1.1 * rimK * (0.55 + 0.45 * lit);
    backlight.material.opacity = 0.2 * rimK;

    // 꼭짓점: 두 시선이 만나는 자리에 별 하나가 조용히 켜져 그대로 남습니다.
    const ember = easeIO(clamp((it - arrive + 0.15) / 0.6));
    const apexLit = atEnd ? endLit[0] : 1;
    flare.material.uniforms.uI.value = ember * apexLit;
    flare.scale.setScalar(2.4);
    flare.material.uniforms.uRot.value = sway * 0.35;
    flare.material.uniforms.uSpike.value = 0.7;

    // 식는 빛: 흰빛에서 은빛으로 바래며 아이콘의 막대·고리에 자리를 넘깁니다.
    warm.copy(WARM0).lerp(SILVER, markK);
    drawLines(it, smoothstep01(0.35, 1, markK), 0, true);
  }

  return {
    group,
    intro,
    variant: VARIANT,
    fitH: FLAT ? 9.6 : VARIANT === 1 ? 8.4 : 6.2,
    fitWP: VARIANT === 1 ? 8.6 : 6.2,
    endLit,
    // 점 i(0: 꼭짓점 구슬, 1·2: 아래 고리)의 장면 속 위치와 반지름
    beadWorld(i, out) {
      const m = i === 0 ? bead.mesh : rings[i - 1].mesh;
      m.getWorldPosition(out);
      return m.getWorldScale(tmpScale).x * (i === 0 ? 1 : RING_R);
    },
    restart() {
      introT = -0.6;
      skipping = false;
      intro.active = true;
    },
    finish() {
      introT = FLAT ? FLAT_END : INTRO_END;
      intro.active = false;
    },
    skip() {
      if (introT > 0.8 && introT < SOLID0 - 0.1) {
        introT = SOLID0 - 0.1;
        skipping = true;
      }
    },
    update(ctx) {
      if (FLAT) return flatUpdate(ctx);
      const { w, t, dt, pointer, shift, viewH } = ctx; // eslint-disable-line no-unused-vars
      if (introT < INTRO_END) {
        introT += dt * (skipping ? 1.6 : 1);
        intro.active = introT < INTRO_END;
      }
      const it = introT;
      const solid = easeOut(clamp((it - SOLID0) / (SOLID1 - SOLID0)));
      intro.afterimage = it < SOLID0 ? 0.9 : lerp(0.9, 0, clamp((it - SOLID0) / 0.4));
      intro.reveal = ramp(it, 2.7, 3.9);
      // 로고가 자리를 잡은 뒤에 글이 떠서, 두 움직임이 시선을 나눠 갖지 않게 합니다.
      intro.ui = it > 3.35;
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
      {
        const lit = atEnd ? endLit[0] : 1;
        const em = ember * lit;
        bead.mesh.scale.setScalar(Math.max(1e-4, ar));
        bead.mesh.visible = it > SOLID0 - 0.3;
        bead.halo.scale.setScalar(APEX_R * (5 + flash * 2.5));
        bead.halo.material.opacity = 0.2 * em * vis;
        apexMat.emissiveIntensity = 0.04 + 0.1 * lit;
        bead.light.intensity = (2.2 + flash * 8) * em * vis;
        bead.core.scale.setScalar(APEX_R * (2.2 + flash * 2));
        bead.core.material.opacity = Math.min(1, 0.4 * em + flash * 0.5) * vis * (1 - 0.7 * solid);
      }
      // 아래 두 고리: 빛으로 그린 고리가 사라지는 만큼 같은 자리에서 금속 고리가 솟아오릅니다(시선 막대와 같은 박자).
      const lowEmber = ramp(it, SOLID0 - 0.4, SOLID0 + 0.2);
      const ringK = easeIO(clamp((it - SOLID0 + 0.05) / 0.75));
      rings.forEach((r, j) => {
        const lit = atEnd ? endLit[j + 1] : 1;
        if (r.mat) {
          // 끝맺음에서 아직 빛이 닿지 않은 고리는 어둡게 가라앉아 있습니다.
          const glow = 0.3 + 0.7 * lit;
          r.mesh.visible = ringK > 0.001;
          r.mesh.scale.set(1, 1, Math.max(0.001, solid));
          r.mat.envMapIntensity = r.mat.userData.env * ringK * glow;
          r.mat.color.copy(r.mat.userData.color).multiplyScalar(ringK * glow);
        }
        // 빛나는 점은 꼭짓점 하나뿐입니다. 고리에는 반짝임만 맺히고 구멍은 어둡게 비어 보이도록 약하게 둡니다.
        r.light.intensity = 0.08 * lowEmber * lit * vis;
        // 빛 구슬이 고리 속으로 들어가는 동안만 잠깐 번집니다.
        const pop = atEnd ? Math.sin(Math.PI * lit) : 0;
        r.halo.scale.setScalar(RING_R * 7);
        r.halo.material.opacity = 0.28 * pop * vis;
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
      coreMat.color.setRGB(1, 0.99, 0.96).multiplyScalar((VARIANT === 3 ? 1.35 : 0.85) + flash * 2 + (1 - solid) * 1.5);
      bead.inner.material.color.copy(coreMat.color).multiplyScalar(0.12 + 0.88 * (atEnd ? endLit[0] : 1));
      backlight.material.opacity = 0.3 * solid * vis;

      drawLines(it, solid, VARIANT === 3 ? 0.85 : 0, VARIANT !== 3);
    },
  };
}
