import * as THREE from 'three';

// 관측소의 밤하늘 바탕: 거의 검정에 옅은 은하수 띠.
// 별 자체는 stars.js가 실제 깊이에 그립니다. 구간마다 uTint 색을 바꿔 분위기를 바꿉니다.
// 은하수 띠의 무늬(잡음 계산)는 무거우므로 화면 크기가 바뀔 때 1/4 해상도로 한 번만 구워 두고,
// 매 프레임에는 구운 그림에 색과 밝기만 곱합니다.
const NOISE = /* glsl */ `
  float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise(p);
      p *= 2.03;
      a *= 0.5;
    }
    return v;
  }
`;

export function createBackdrop() {
  // ---- 굽기: 띠의 밝기만 적어 둡니다 ----
  const band = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
  const bakeMat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: { uAspect: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
    `,
    fragmentShader: /* glsl */ `
      uniform float uAspect;
      varying vec2 vUv;
      ${NOISE}
      void main() {
        vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
        float along = q.x * 0.55 + q.y * 0.84;
        float across = q.x * 0.84 - q.y * 0.55;
        float b = exp(-across * across * 7.0);
        float dust = fbm(vec2(along * 3.0, across * 6.0) + 3.7);
        float lanes = smoothstep(0.45, 0.75, fbm(vec2(along * 6.0, across * 14.0) + 11.0));
        gl_FragColor = vec4(b * (0.018 + 0.03 * dust) * (1.0 - 0.6 * lanes), 0.0, 0.0, 1.0);
      }
    `,
  });
  const bakeScene = new THREE.Scene();
  const bakeQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), bakeMat);
  bakeQuad.frustumCulled = false;
  bakeScene.add(bakeQuad);
  const bakeCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  // ---- 화면: 구운 띠 + 바탕색 + 가장자리 어둡게 ----
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tBand: { value: band.texture },
      uRes: { value: new THREE.Vector2(1, 1) },
      uPR: { value: 1 },
      uReveal: { value: 0 },
      uTint: { value: new THREE.Color('#a8a8ae') },
      uScroll: { value: 0 },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tBand;
      uniform vec2 uRes;
      uniform float uReveal;
      uniform vec3 uTint;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 p = gl_FragCoord.xy / uRes;
        vec2 q = (p - 0.5) * vec2(uRes.x / uRes.y, 1.0);
        vec3 col = vec3(0.016, 0.016, 0.018) + uTint * texture2D(tBand, p).r;
        // 가장자리를 살짝 눌러 시선을 가운데로
        col *= mix(0.7, 1.0, smoothstep(1.2, 0.2, length(q * vec2(0.7, 1.0))));
        // 띠 무늬가 생기지 않도록 아주 작은 노이즈
        col += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
        col *= uReveal;
        gl_FragColor = vec4(pow(max(col, 0.0), vec3(2.2)), 1.0);
      }
    `,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -100;

  function bake(renderer, w, h) {
    band.setSize(Math.max(4, Math.round(w / 4)), Math.max(4, Math.round(h / 4)));
    bakeMat.uniforms.uAspect.value = w / Math.max(1, h);
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(band);
    renderer.render(bakeScene, bakeCam);
    renderer.setRenderTarget(prev);
  }
  return { mesh, uniforms: mat.uniforms, bake };
}
