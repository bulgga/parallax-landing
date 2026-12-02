import * as THREE from 'three';
import { rng } from './util.js';

// 깊이가 제각각인 별밭. 카메라가 옆으로 움직이면 가까운 별일수록 크게 밀려나 시차가 보입니다.
export function createStarfield(count) {
  const r = rng(7);
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const size = new Float32Array(count);
  const phase = new Float32Array(count);
  const warm = new THREE.Color('#ffd9a0');
  const cool = new THREE.Color('#bcd2ff');
  const white = new THREE.Color('#ffffff');
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    pos[i * 3] = (r() - 0.5) * 110;
    pos[i * 3 + 1] = (r() - 0.5) * 76;
    pos[i * 3 + 2] = -90 + r() * 100;
    const k = r();
    c.copy(white).lerp(k < 0.5 ? cool : warm, r() * 0.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    const big = r();
    size[i] = big > 0.985 ? 4 + r() * 3 : 0.8 + r() * 1.8;
    phase[i] = r() * Math.PI * 2;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aPhase', new THREE.BufferAttribute(phase, 1));

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    vertexColors: true,
    uniforms: {
      uTime: { value: 0 },
      uTravel: { value: 0 },
      uPR: { value: 1 },
      uDim: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      uniform float uTravel;
      uniform float uPR;
      attribute float aSize;
      attribute float aPhase;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        vec3 p = position;
        p.z = mod(p.z + uTravel + 90.0, 100.0) - 90.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float d = -mv.z;
        float tw = 0.7 + 0.3 * sin(uTime * 1.7 + aPhase);
        gl_PointSize = min(aSize * uPR * (46.0 / max(d, 0.1)), 26.0 * uPR);
        vAlpha = tw * smoothstep(0.6, 5.0, d) * (1.0 - smoothstep(70.0, 110.0, d));
        vColor = color;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uDim;
      varying float vAlpha;
      varying vec3 vColor;
      void main() {
        float r = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, r);
        a = a * a;
        gl_FragColor = vec4(vColor, a * vAlpha * uDim);
      }
    `,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  return points;
}
