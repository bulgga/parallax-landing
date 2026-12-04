import * as THREE from 'three';

// 우주 대신 어두운 촬영 스튜디오 배경: 벽과 바닥이 이음매 없이 이어진 배경지에
// 위쪽 조명이 부드럽게 맺힙니다. 점이나 입자는 별처럼 보이므로 쓰지 않습니다.
// 구간마다 uTint 색을 바꿔 분위기를 바꿉니다.
export function createBackdrop() {
  const mat = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uRes: { value: new THREE.Vector2(1, 1) },
      uPR: { value: 1 },
      uReveal: { value: 0 },
      uTint: { value: new THREE.Color('#9aa8c8') },
      uLight: { value: new THREE.Vector2(0.5, 0.68) },
      uSpot: { value: 1 },
    },
    vertexShader: /* glsl */ `
      void main() {
        gl_Position = vec4(position.xy, 0.9999, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec2 uRes;
      uniform float uPR;
      uniform float uReveal;
      uniform vec3 uTint;
      uniform vec2 uLight;
      uniform float uSpot;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      void main() {
        vec2 p = gl_FragCoord.xy / uRes;
        float aspect = uRes.x / uRes.y;
        // 이음매 없는 촬영 배경지: 벽은 위로 갈수록 어둡고, 바닥과 만나는 곳은 부드럽게 밝습니다.
        float horizon = 0.34;
        float wallK = smoothstep(horizon - 0.12, horizon + 0.12, p.y);
        vec3 wallTop = vec3(0.050, 0.054, 0.066);
        vec3 wallLow = vec3(0.105, 0.110, 0.128);
        vec3 wall = mix(wallLow, wallTop, smoothstep(horizon, 1.0, p.y));
        vec3 floorC = mix(vec3(0.045, 0.047, 0.056), vec3(0.098, 0.102, 0.118), smoothstep(0.0, horizon, p.y));
        vec3 col = mix(floorC, wall, wallK);
        // 위에서 떨어지는 넓고 부드러운 조명이 배경지에 맺힌 자국
        vec2 d = (p - uLight) * vec2(aspect * 0.8, 1.0);
        float spot = exp(-dot(d, d) * 2.2);
        col += uTint * spot * 0.075 * uSpot;
        // 바닥에 고인 빛
        vec2 fd = (p - vec2(0.5, horizon - 0.06)) * vec2(aspect * 0.55, 2.4);
        col += uTint * exp(-dot(fd, fd) * 1.6) * 0.05;
        // 가장자리를 살짝 눌러 시선을 가운데로
        col *= mix(0.62, 1.0, smoothstep(1.25, 0.3, length((p - vec2(0.5, 0.5)) * vec2(aspect * 0.7, 1.0))));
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
  return { mesh, uniforms: mat.uniforms };
}
