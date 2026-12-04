import * as THREE from 'three';
import { rng } from '../util.js';

// 카드팩 개봉 연출 도구: 팩 위에서 반짝이는 별빛, 팩이 부서지는 가루, 축포처럼 터지는 꽃가루.

// ---------- 반짝임: 가는 네 갈래 빛살(뿌연 덩어리가 아니라 또렷한 별) ----------
let glintTex = null;
function glintTexture() {
  if (glintTex) return glintTex;
  const n = 256;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const g = c.getContext('2d');
  const h = n / 2;
  const ray = (len, w, ang, a) => {
    g.save();
    g.translate(h, h);
    g.rotate(ang);
    const gr = g.createLinearGradient(-len, 0, len, 0);
    gr.addColorStop(0, 'rgba(255,255,255,0)');
    gr.addColorStop(0.5, `rgba(255,255,255,${a})`);
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(-len, 0);
    g.quadraticCurveTo(0, -w * 0.2, 0, -w);
    g.quadraticCurveTo(0, -w * 0.2, len, 0);
    g.quadraticCurveTo(0, w * 0.2, 0, w);
    g.quadraticCurveTo(0, w * 0.2, -len, 0);
    g.fill();
    g.restore();
  };
  ray(h, 5, 0, 1);
  ray(h, 5, Math.PI / 2, 1);
  ray(h * 0.45, 3, Math.PI / 4, 0.55);
  ray(h * 0.45, 3, -Math.PI / 4, 0.55);
  const core = g.createRadialGradient(h, h, 0, h, h, 10);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = core;
  g.fillRect(h - 10, h - 10, 20, 20);
  glintTex = new THREE.CanvasTexture(c);
  glintTex.colorSpace = THREE.SRGBColorSpace;
  return glintTex;
}

// 팩 위 몇 군데(밝은 무늬 위주)에서 별빛이 저마다 다른 때에 잠깐 반짝입니다.
export function createGlints(parent, spots, { count = 5, size = 0.34 } = {}) {
  const r = rng(7);
  const list = Array.from({ length: count }, () => {
    const m = new THREE.SpriteMaterial({ map: glintTexture(), transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending });
    const s = new THREE.Sprite(m);
    s.renderOrder = 10;
    parent.add(s);
    return { s, t: 9, dur: 0.6, next: r() * 2, size: 1 };
  });
  return {
    update(t, dt, on) {
      for (const g of list) {
        g.t += dt;
        if (g.t > g.dur && t > g.next && on > 0.5) {
          const p = spots[Math.floor(r() * spots.length)];
          g.s.position.set(p.x + (r() - 0.5) * (p.jx || 0), p.y + (r() - 0.5) * (p.jy || 0), p.z);
          g.t = 0;
          g.dur = 0.45 + r() * 0.35;
          g.size = size * (0.55 + r() * 0.7);
          g.s.material.rotation = (r() - 0.5) * 0.5;
          g.next = t + g.dur + 0.4 + r() * 1.6;
        }
        const k = Math.min(1, g.t / g.dur);
        const v = g.t < g.dur ? Math.sin(Math.PI * k) ** 2 : 0;
        g.s.material.opacity = v * on;
        g.s.scale.setScalar(g.size * (0.4 + 0.6 * v));
      }
    },
    hide() {
      for (const g of list) {
        g.t = 9;
        g.s.material.opacity = 0;
      }
    },
  };
}

// ---------- 가루: 팩 그림을 점으로 옮겨 놓고, 한 번에 사방으로 흩날립니다 ----------
// 움직임은 꼭짓점 셰이더에서 시간만으로 계산합니다(점 수천 개를 매 프레임 옮기지 않게).
const DUST_N = 9000;
export function createDust(parent) {
  const geo = new THREE.BufferGeometry();
  const p0 = new Float32Array(DUST_N * 3);
  const v0 = new Float32Array(DUST_N * 3);
  const col = new Float32Array(DUST_N * 3);
  const info = new Float32Array(DUST_N * 4); // 늦게 출발하는 시간, 수명, 크기, 반짝임 위상
  geo.setAttribute('position', new THREE.BufferAttribute(p0, 3));
  geo.setAttribute('aVel', new THREE.BufferAttribute(v0, 3));
  geo.setAttribute('aCol', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aInfo', new THREE.BufferAttribute(info, 4));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uT: { value: 0 }, uOp: { value: 1 }, uVH: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec3 aVel; attribute vec3 aCol; attribute vec4 aInfo;
      uniform float uT; uniform float uVH;
      varying vec3 vCol; varying float vA;
      void main() {
        float t = max(0.0, uT - aInfo.x);
        float k = 2.4;
        vec3 p = position + aVel * (1.0 - exp(-k * t)) / k;
        p.y -= 0.6 * t * t;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float life = aInfo.y;
        float fade = 1.0 - smoothstep(life * 0.45, life, t);
        // 날아가는 동안 반짝입니다(밝은 알갱이일수록 크게).
        float tw = 0.65 + 0.35 * sin(uT * 26.0 + aInfo.w * 6.283);
        vA = fade * mix(1.0, tw, step(0.001, t));
        vCol = aCol;
        gl_PointSize = max(1.5, aInfo.z * projectionMatrix[1][1] * uVH * 0.5 / -mv.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uOp; varying vec3 vCol; varying float vA;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = 1.0 - smoothstep(0.28, 0.5, d);
        gl_FragColor = vec4(vCol * a * vA * uOp, 1.0);
      }`,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  points.renderOrder = 6;
  parent.add(points);
  let t = 9;
  let pixels = null;
  let pw = 0;
  let ph = 0;
  const v = new THREE.Vector3();
  const c = new THREE.Color();
  const FOIL = ['#f7c6e0', '#b8ecf8', '#d8c8fa', '#f6e2b0'].map((h) => new THREE.Color(h));
  return {
    // obj: 팩(가루가 생길 판), toLocal: 팩 좌표 → parent 좌표 행렬, w·h: 팩 크기, img: 팩 그림, surf(x, y): 겉면 높이
    // center: 터지는 가운데(parent 좌표), tearY: 뜯은 선 높이(팩 좌표)
    fire({ toLocal, w, h, img, surf, center, tearY }) {
      const r = rng((Date.now() % 9973) + 1);
      if (img && !pixels) {
        pw = img.width;
        ph = img.height;
        const g = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
        g.canvas.width = pw;
        g.canvas.height = ph;
        g.drawImage(img, 0, 0);
        pixels = g.getImageData(0, 0, pw, ph).data;
      }
      for (let i = 0; i < DUST_N; i++) {
        const u = r();
        const vv = r();
        const x = (u - 0.5) * w;
        const y = (0.5 - vv) * h;
        v.set(x, y, surf(x, y) + 0.01).applyMatrix4(toLocal);
        p0[i * 3] = v.x;
        p0[i * 3 + 1] = v.y;
        p0[i * 3 + 2] = v.z;
        // 색: 팩 그림에서 뽑되, 어두운 바탕도 은가루로 보이게 밝힙니다.
        if (pixels) {
          const px = Math.min(pw - 1, Math.floor(u * pw));
          const py = Math.min(ph - 1, Math.floor(vv * ph));
          const o = (py * pw + px) * 4;
          c.setRGB(pixels[o] / 255, pixels[o + 1] / 255, pixels[o + 2] / 255, THREE.SRGBColorSpace);
        } else c.setRGB(0.1, 0.1, 0.1);
        const lum = (c.r + c.g + c.b) / 3;
        const roll = r();
        let size = 0.016 + r() * 0.014;
        if (roll < 0.08) {
          c.setRGB(1, 1, 1); // 밝게 반짝이는 알갱이
          size *= 1.9;
        } else if (roll < 0.22) {
          c.copy(FOIL[Math.floor(r() * FOIL.length)]).multiplyScalar(0.8); // 은박에서 갈라진 빛
        } else {
          const s = 0.28 + r() * 0.22;
          c.setRGB(c.r * 0.9 + s, c.g * 0.9 + s, c.b * 0.9 + s * 1.04);
          if (lum > 0.5) size *= 1.3;
        }
        col[i * 3] = c.r;
        col[i * 3 + 1] = c.g;
        col[i * 3 + 2] = c.b;
        // 가운데에서 바깥으로, 보는 사람 쪽으로도 튀어나옵니다.
        const dx = v.x - center.x;
        const dy = v.y - center.y;
        const d = Math.hypot(dx, dy) || 1;
        const sp = 2.2 + 8 * r() ** 2;
        const a = (r() - 0.5) * 0.9;
        const ca = Math.cos(a);
        const sa = Math.sin(a);
        const nx = dx / d;
        const ny = dy / d;
        v0[i * 3] = (nx * ca - ny * sa) * sp + (r() - 0.5) * 1.2;
        v0[i * 3 + 1] = (nx * sa + ny * ca) * sp * 0.9 + 1.2 + (r() - 0.5) * 1.2;
        v0[i * 3 + 2] = (r() - 0.25) * 5;
        // 뜯은 선에서 아래로 물결치듯 차례로 부서집니다.
        info[i * 4] = Math.max(0, (tearY - y) / h) * 0.16 + r() * 0.03;
        info[i * 4 + 1] = 1.1 + r() * 1.3;
        info[i * 4 + 2] = size;
        info[i * 4 + 3] = r();
      }
      for (const k of ['position', 'aVel', 'aCol', 'aInfo']) geo.attributes[k].needsUpdate = true;
      t = 0;
      points.visible = true;
    },
    update(dt, op, viewportH) {
      if (!points.visible) return;
      t += dt;
      mat.uniforms.uT.value = t;
      mat.uniforms.uOp.value = op;
      mat.uniforms.uVH.value = viewportH;
      if (t > 2.8) points.visible = false;
    },
    reset() {
      t = 9;
      points.visible = false;
    },
  };
}

// ---------- 꽃가루: 축포처럼 위로 팡 터져 팔랑이며 떨어지는 은박 조각 ----------
const CONF_N = 170;
export function createConfetti(parent) {
  const geo = new THREE.PlaneGeometry(0.075, 0.14);
  const mat = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, transparent: true, depthWrite: false, toneMapped: false });
  const mesh = new THREE.InstancedMesh(geo, mat, CONF_N);
  mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.visible = false;
  mesh.renderOrder = 7;
  parent.add(mesh);
  const PAL = ['#f2f3f6', '#ffffff', '#cfd2da', '#f4dfa6', '#f7bfdc', '#b5e9f7', '#d3c3fb'].map((h) => new THREE.Color(h));
  const parts = Array.from({ length: CONF_N }, () => ({
    p: new THREE.Vector3(), v: new THREE.Vector3(), e: new THREE.Euler(), w: new THREE.Vector3(),
    base: new THREE.Color(), life: 0, age: 0, ph: 0, s: 1,
  }));
  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const c = new THREE.Color();
  let alive = false;
  for (let i = 0; i < CONF_N; i++) mesh.setColorAt(i, c.setRGB(0, 0, 0));
  return {
    fire(at, power = 1) {
      const r = rng((Date.now() % 7919) + 3);
      parts.forEach((o) => {
        o.p.copy(at).add(sc.set((r() - 0.5) * 0.5, (r() - 0.5) * 0.3, (r() - 0.5) * 0.2));
        // 위쪽 반원으로 크게, 옆과 앞으로도 조금씩
        const a = Math.PI * (0.06 + 0.88 * r());
        const sp = (5 + r() * 8) * power;
        o.v.set(Math.cos(a) * sp, Math.sin(a) * sp * 1.05 + 1.5, (r() - 0.3) * 4);
        o.e.set(r() * 6.3, r() * 6.3, r() * 6.3);
        o.w.set((r() - 0.5) * 18, (r() - 0.5) * 18, (r() - 0.5) * 10);
        o.base.copy(PAL[Math.floor(r() * PAL.length)]);
        o.life = 2.2 + r() * 1.3;
        o.age = 0;
        o.ph = r() * 6.3;
        o.s = 0.7 + r() * 0.6;
      });
      alive = true;
      mesh.visible = true;
    },
    update(dt, op) {
      if (!alive) return;
      let any = false;
      parts.forEach((o, i) => {
        o.age += dt;
        const left = o.life - o.age;
        if (left <= 0) {
          m4.makeScale(0, 0, 0);
          mesh.setMatrixAt(i, m4);
          return;
        }
        any = true;
        // 공기 저항이 커서 금방 느려지고, 그 뒤엔 팔랑이며 천천히 떨어집니다.
        o.v.multiplyScalar(Math.exp(-2.1 * dt));
        o.v.y -= 4.2 * dt;
        o.v.y = Math.max(o.v.y, -1.6);
        o.p.addScaledVector(o.v, dt);
        o.p.x += Math.sin(o.age * 5 + o.ph) * 0.5 * dt;
        o.e.x += o.w.x * dt;
        o.e.y += o.w.y * dt;
        o.e.z += o.w.z * dt;
        q.setFromEuler(o.e);
        const k = Math.min(1, left / 0.5) * o.s;
        m4.compose(o.p, q, sc.set(k, k, k));
        mesh.setMatrixAt(i, m4);
        // 뒤집힐 때마다 빛을 받아 번쩍입니다.
        const face = Math.abs(Math.cos(o.e.x) * Math.cos(o.e.y));
        mesh.setColorAt(i, c.copy(o.base).multiplyScalar((0.25 + 0.75 * face ** 3) * op));
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.instanceColor.needsUpdate = true;
      if (!any) {
        alive = false;
        mesh.visible = false;
      }
    },
    reset() {
      alive = false;
      mesh.visible = false;
    },
  };
}
