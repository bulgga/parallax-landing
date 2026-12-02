import * as THREE from 'three';

export const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smooth = (t) => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
// a~b 구간에서 0→1로 부드럽게 오르는 값
export const ramp = (v, a, b) => smooth((v - a) / (b - a));
// 프레임 속도와 무관한 감쇠 보간 계수
export const damp = (rate, dt) => 1 - Math.exp(-rate * dt);

export function rng(seed = 1) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const COLORS = {
  ink: new THREE.Color('#e9ecf2'),
  dim: new THREE.Color('#7d8597'),
  gold: new THREE.Color('#ffc86b'),
  coral: new THREE.Color('#ff6f61'),
};

let glowTex = null;
export function glowTexture() {
  if (glowTex) return glowTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.12, 'rgba(255,255,255,0.85)');
  grd.addColorStop(0.3, 'rgba(255,255,255,0.28)');
  grd.addColorStop(0.6, 'rgba(255,255,255,0.06)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  glowTex = new THREE.CanvasTexture(c);
  glowTex.colorSpace = THREE.SRGBColorSpace;
  return glowTex;
}

export function glowSprite(color = '#ffffff', scale = 1, opacity = 1) {
  const m = new THREE.SpriteMaterial({
    map: glowTexture(),
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const s = new THREE.Sprite(m);
  s.scale.setScalar(scale);
  return s;
}

export function ring(inner, outer, color = '#ffffff', opacity = 1, segments = 96) {
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  return new THREE.Mesh(new THREE.RingGeometry(inner, outer, segments), m);
}

// 두 점을 잇는 얇은 원기둥. setBeam으로 갱신합니다.
const UP = new THREE.Vector3(0, 1, 0);
const tmp = new THREE.Vector3();
export function beam(radius = 0.02, color = '#ffffff', opacity = 1) {
  const geo = new THREE.CylinderGeometry(radius, radius, 1, 6, 1, true);
  geo.translate(0, 0.5, 0);
  const m = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  return new THREE.Mesh(geo, m);
}
export function setBeam(mesh, from, to, fraction = 1) {
  tmp.subVectors(to, from);
  const len = tmp.length();
  mesh.position.copy(from);
  if (len > 1e-5) mesh.quaternion.setFromUnitVectors(UP, tmp.divideScalar(len));
  mesh.scale.set(1, Math.max(1e-4, len * fraction), 1);
}

// 동적으로 갱신하는 선분 묶음
export function segments(max, color = '#ffffff', opacity = 1) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(max * 6), 3));
  geo.setDrawRange(0, 0);
  const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false });
  const lines = new THREE.LineSegments(geo, m);
  lines.frustumCulled = false;
  return lines;
}
export function writeSegments(lines, pairs) {
  const arr = lines.geometry.attributes.position.array;
  let i = 0;
  for (const [a, b] of pairs) {
    arr[i++] = a.x; arr[i++] = a.y; arr[i++] = a.z;
    arr[i++] = b.x; arr[i++] = b.y; arr[i++] = b.z;
  }
  lines.geometry.setDrawRange(0, pairs.length * 2);
  lines.geometry.attributes.position.needsUpdate = true;
}

// 3D 위치를 따라다니는 HTML 이름표
export const LABELS = [];
export function makeLabel(text, className = '') {
  const el = document.createElement('div');
  el.className = 'label ' + className;
  el.textContent = text;
  document.getElementById('labels').appendChild(el);
  const label = { el, pos: new THREE.Vector3(), alpha: 0, shown: -1 };
  LABELS.push(label);
  return label;
}

export function setOpacity(obj, o) {
  obj.traverse((n) => {
    if (n.material) {
      if (n.userData.baseOpacity === undefined) n.userData.baseOpacity = n.material.opacity;
      n.material.opacity = n.userData.baseOpacity * o;
    }
  });
  obj.visible = o > 0.003;
}
