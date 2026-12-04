import * as THREE from 'three';
import { rng } from './util.js';

// 관측소의 밤하늘: 깊이가 다른 세 겹의 별.
// 별은 실제 3D 깊이에 놓여 있어서, 시점(포인터·기울기)이 움직이면 가까운 별일수록 많이 움직입니다(연주시차).
// 스크롤할 때도 겹마다 다른 속도로 흘러, 페이지 전체가 하나의 시차 관측이 됩니다.
const LAYERS = [
  // 개수, 깊이(z) 범위, 퍼진 너비·높이, 크기(px), 밝기, 스크롤 흐름 정도
  { n: 1400, z: [-70, -45], w: 150, h: 110, size: [0.9, 1.9], lum: [0.25, 0.75], flow: 0.6 },
  { n: 520, z: [-30, -16], w: 70, h: 52, size: [1.1, 2.4], lum: [0.35, 0.95], flow: 1.6 },
  { n: 90, z: [-9, -4.5], w: 30, h: 24, size: [1.6, 3.2], lum: [0.5, 1.0], flow: 3.4 },
];

export function createStars({ reduced = false } = {}) {
  const group = new THREE.Group();
  const R = rng(7);
  const layers = LAYERS.map((L) => {
    const pos = new Float32Array(L.n * 3);
    const att = new Float32Array(L.n * 4); // 크기, 밝기, 반짝임 위상, 색온도
    for (let i = 0; i < L.n; i++) {
      pos[i * 3] = (R() - 0.5) * L.w;
      pos[i * 3 + 1] = (R() - 0.5) * L.h;
      pos[i * 3 + 2] = L.z[0] + R() * (L.z[1] - L.z[0]);
      // 밝은 별은 드물게
      const b = R() ** 2.6;
      att[i * 4] = L.size[0] + (L.size[1] - L.size[0]) * b;
      att[i * 4 + 1] = L.lum[0] + (L.lum[1] - L.lum[0]) * b;
      att[i * 4 + 2] = R() * 6.283;
      att[i * 4 + 3] = R() * 2 - 1;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aStar', new THREE.BufferAttribute(att, 4));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uOff: { value: 0 },
        uH: { value: L.h },
        uPR: { value: 1 },
        uFade: { value: 0 },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aStar;
        uniform float uTime;
        uniform float uOff;
        uniform float uH;
        uniform float uPR;
        varying float vLum;
        varying float vTemp;
        void main() {
          vec3 p = position;
          // 스크롤만큼 위로 흐르고, 끝에 닿으면 반대쪽에서 다시 나옵니다.
          p.y = mod(p.y + uOff + uH * 0.5, uH) - uH * 0.5;
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          float tw = 0.92 + 0.08 * sin(uTime * (0.6 + fract(aStar.z) * 1.8) + aStar.z * 7.0);
          // 1.6px보다 작은 점은 스크롤 때 픽셀 사이를 오가며 깜빡이므로, 크기를 키우고 밝기를 그만큼 낮춥니다.
          float px = aStar.x * uPR;
          float sz = max(px, 1.6);
          vLum = min(aStar.y * tw * (px * px) / (sz * sz), 0.8);
          vTemp = aStar.w;
          gl_PointSize = sz;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uFade;
        varying float vLum;
        varying float vTemp;
        void main() {
          vec2 d = gl_PointCoord - 0.5;
          float r = length(d) * 2.0;
          float a = smoothstep(1.0, 0.0, r);
          a *= a;
          // 거의 흰빛, 아주 살짝 따뜻하거나 차가운 별
          vec3 c = vec3(1.0) + vec3(0.06, 0.02, -0.04) * vTemp;
          gl_FragColor = vec4(c * vLum * a * uFade, 1.0);
        }
      `,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -90;
    group.add(pts);
    return { pts, mat, L };
  });

  // ---------- 별똥별 ----------
  // 가끔 하나가 화면 위쪽 가장자리에서 떨어져, 화면 아래 가운데(글이 있는 쪽)를 향해 사라집니다.
  // 화면 좌표로 길을 정하고, 카메라 앞 일정 거리의 평면에 얇은 빛줄기로 그립니다.
  const metGeo = new THREE.BufferGeometry();
  const metPos = new Float32Array(12);
  metGeo.setAttribute('position', new THREE.BufferAttribute(metPos, 3));
  metGeo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 0, 1, 1, 0, 1, 1]), 2));
  metGeo.setIndex([0, 2, 1, 2, 3, 1]);
  const metMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: { uA: { value: 0 } },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `
      uniform float uA; varying vec2 vUv;
      void main(){
        // x: 0 꼬리 → 1 머리, y: 줄기 단면
        float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
        float tail = pow(vUv.x, 2.6);
        float head = smoothstep(0.9, 1.0, vUv.x);
        float a = (tail * pow(across, 2.0) + head * pow(across, 6.0) * 0.6) * uA;
        gl_FragColor = vec4(vec3(0.95, 0.96, 1.0) * a * 1.3, 1.0);
      }`,
  });
  const meteor = new THREE.Mesh(metGeo, metMat);
  meteor.frustumCulled = false;
  meteor.renderOrder = -80;
  meteor.visible = false;
  group.add(meteor);
  const MR = rng(91);
  const met = { t: -1, dur: 1, from: new THREE.Vector2(), to: new THREE.Vector2(), next: 5 };
  const h0 = new THREE.Vector3();
  const t0 = new THREE.Vector3();
  const side = new THREE.Vector3();
  const view = new THREE.Vector3();
  const toWorld = (camera, x, y, out) => {
    out.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    return out.multiplyScalar(22).add(camera.position);
  };
  function launch() {
    const s = MR() < 0.5 ? -1 : 1;
    // 위쪽 가장자리 근처에서 시작해 아래 가운데 쪽으로 비스듬히
    met.from.set(s * (0.35 + MR() * 0.5), 0.85 + MR() * 0.2);
    met.to.set(s * (0.02 + MR() * 0.12), -0.2 - MR() * 0.15);
    met.dur = 1.05 + MR() * 0.35;
    met.t = 0;
  }

  return {
    group,
    update({ t, dt = 0.016, scroll, pr, fade, camera }) {
      for (const { mat, L } of layers) {
        mat.uniforms.uTime.value = t;
        mat.uniforms.uOff.value = scroll * L.flow;
        mat.uniforms.uPR.value = pr;
        mat.uniforms.uFade.value = fade;
      }
      if (reduced || !camera || fade < 0.99) {
        meteor.visible = false;
        return;
      }
      if (met.t < 0) {
        met.next -= dt;
        if (met.next <= 0) {
          launch();
          met.next = 7 + MR() * 7;
        }
        meteor.visible = false;
        return;
      }
      met.t += dt / met.dur;
      if (met.t >= 1) {
        met.t = -1;
        meteor.visible = false;
        return;
      }
      // 빠르게 들어와 천천히 사위는 움직임
      const k = 1 - (1 - met.t) ** 2.2;
      const kt = Math.max(0, k - 0.16 - 0.1 * Math.sin(Math.PI * met.t));
      const hx = met.from.x + (met.to.x - met.from.x) * k;
      const hy = met.from.y + (met.to.y - met.from.y) * k;
      const tx = met.from.x + (met.to.x - met.from.x) * kt;
      const ty = met.from.y + (met.to.y - met.from.y) * kt;
      toWorld(camera, hx, hy, h0);
      toWorld(camera, tx, ty, t0);
      view.subVectors(h0, camera.position).normalize();
      side.subVectors(h0, t0).cross(view).normalize();
      const wHead = 0.07;
      const wTail = 0.01;
      metPos.set([
        t0.x + side.x * wTail, t0.y + side.y * wTail, t0.z + side.z * wTail,
        t0.x - side.x * wTail, t0.y - side.y * wTail, t0.z - side.z * wTail,
        h0.x + side.x * wHead, h0.y + side.y * wHead, h0.z + side.z * wHead,
        h0.x - side.x * wHead, h0.y - side.y * wHead, h0.z - side.z * wHead,
      ]);
      metGeo.attributes.position.needsUpdate = true;
      metMat.uniforms.uA.value = Math.min(1, met.t / 0.08) * (1 - met.t) ** 1.3 * 0.95;
      meteor.visible = true;
    },
  };
}
