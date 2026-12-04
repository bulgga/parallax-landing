import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowSprite } from '../util.js';

// 대표 서비스 네 개를 '가운데 큰 창 하나'로 보여 줍니다.
// 창 안에서는 각 서비스의 공식 시연 영상이 돕니다. 오래 지켜보지 않아도 되도록
// 타자를 치는 앞부분은 건너뛰고, 결과가 나오기 시작하는 지점부터 짧게 되풀이합니다.

export const FEATURED = ['chat', 'zero', 'iris', 'browser'];
const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';
const PPU = 210; // 1 단위 길이당 캔버스 픽셀

// ---------- 서비스별 영상 ----------
// clip: [시작 초, 끝 초] — 이 구간만 되풀이합니다.
const SVC = [
  { addr: 'parallax.kr', video: '/media/chat', clip: [3.2, 31] },
  { addr: 'p0.parallax.kr', video: '/media/zero', clip: [2.0, 12] },
  { addr: 'iris.parallax.kr', video: '/media/iris', clip: [1.0, 12] },
  { addr: 'browser.parallax.kr', video: '/media/browser', clip: [1.0, 9.9] },
];

const rr = (g, x, y, w, h, r) => {
  g.beginPath();
  g.roundRect(x, y, w, h, r);
};
const txt = (g, s, x, y, size, weight, color, align = 'left') => {
  g.font = `${weight} ${size}px ${FONT}`;
  g.fillStyle = color;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillText(s, x, y);
};

// ---------- 캔버스 판 ----------
function panel(w, h, draw, order = 1) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * PPU);
  c.height = Math.round(h * PPU);
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = order;
  let last = null;
  return {
    mesh,
    set(state) {
      last = state;
      g.clearRect(0, 0, c.width, c.height);
      draw(g, c.width, c.height, state);
      tex.needsUpdate = true;
    },
    redraw() {
      if (last) this.set(last);
    },
  };
}

// 주소 막대: 왼쪽에 창 단추 세 개(빨강·노랑·초록), 가운데에 주소 칸.
function drawTopbar(g, W, H, s) {
  const cy = H / 2;
  const d = H * 0.2; // 단추 반지름
  const gap = d * 3.3;
  const x0 = H * 0.42;
  ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => {
    g.beginPath();
    g.arc(x0 + i * gap, cy, d, 0, Math.PI * 2);
    g.fillStyle = c;
    g.globalAlpha = 0.9;
    g.fill();
    g.globalAlpha = 1;
    g.lineWidth = Math.max(1, d * 0.12);
    g.strokeStyle = 'rgba(0,0,0,0.25)';
    g.stroke();
  });
  // 주소 칸
  const pw = Math.min(W * 0.46, W - 2 * (x0 + gap * 3));
  const ph = H * 0.62;
  rr(g, W / 2 - pw / 2, cy - ph / 2, pw, ph, ph / 2);
  g.fillStyle = 'rgba(255,255,255,0.07)';
  g.fill();
  g.lineWidth = Math.max(1, H * 0.015);
  g.strokeStyle = 'rgba(255,255,255,0.06)';
  g.stroke();
  // 자물쇠 + 주소
  g.font = `600 ${H * 0.3}px ${FONT}`;
  const tw = g.measureText(s.addr).width;
  const lk = H * 0.13;
  const lx = W / 2 - tw / 2 - lk * 1.6;
  g.fillStyle = 'rgba(225,227,232,0.55)';
  rr(g, lx - lk, cy - lk * 0.2, lk * 2, lk * 1.5, lk * 0.25);
  g.fill();
  g.beginPath();
  g.arc(lx, cy - lk * 0.2, lk * 0.62, Math.PI, 0);
  g.lineWidth = lk * 0.32;
  g.strokeStyle = 'rgba(225,227,232,0.55)';
  g.stroke();
  txt(g, s.addr, W / 2 + lk * 0.9, cy, H * 0.3, 600, 'rgba(232,234,239,0.78)', 'center');
}

// 시연 화면: 모서리를 둥글게 깎고 가장자리를 부드럽게 다듬는 재질.
// 이 판은 후처리 뒤에 계단 현상 보정 없이 덧그려지므로, 가장자리를 판 안쪽에서 직접 흐리게 처리해야
// 창이 기울었을 때 테두리가 톱니처럼 깨지지 않습니다.
const PAD = 0.03; // 판을 이만큼 넓혀 두고 그 안에서 가장자리를 만듭니다.
function screenMaterial(map, w, h, radius) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
    uniforms: {
      map: { value: map },
      uHalf: { value: new THREE.Vector2(w / 2, h / 2) }, // 보이는 화면의 반 크기
      uPad: { value: PAD },
      uR: { value: new THREE.Vector4(0, 0, radius, radius) }, // 위왼쪽·위오른쪽·아래오른쪽·아래왼쪽
      opacity: { value: 1 },
    },
    vertexShader: /* glsl */ `
      uniform vec2 uHalf; uniform float uPad;
      varying vec2 vP;
      void main() {
        vP = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform vec2 uHalf; uniform vec4 uR; uniform float opacity;
      varying vec2 vP;
      float box(vec2 p, vec2 b, float r) {
        vec2 q = abs(p) - b + r;
        return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
      }
      void main() {
        float r = vP.y > 0.0 ? (vP.x < 0.0 ? uR.x : uR.y) : (vP.x > 0.0 ? uR.z : uR.w);
        float d = box(vP, uHalf, r);
        float aa = max(fwidth(d), 1e-5);
        float a = 1.0 - smoothstep(-aa, aa * 0.5, d);
        if (a <= 0.0) discard;
        vec2 uv = clamp(vP / (2.0 * uHalf) + 0.5, 0.0, 1.0);
        vec4 c = texture2D(map, uv);
        gl_FragColor = vec4(c.rgb, c.a * a * opacity);
        #include <colorspace_fragment>
      }`,
  });
}

// 시연 영상 판만 따로 그리는 층: 후처리(색 보정·빛 번짐)를 거치면 흰 화면이 회색으로 가라앉으므로,
// 후처리가 끝난 화면 위에 원래 색 그대로 한 번 더 그립니다(main.js).
export const SCREEN_LAYER = 1;

export function createFlow({ scene, reduced }) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  // 화면은 시연 영상과 같은 16:9, 창은 위 주소 막대만큼 더 높습니다.
  const WW = 5.6;
  const SW = WW - 0.2;
  const SH = SW * (9 / 16);
  const BAR = 0.44;
  const SR = 0.07; // 화면 아래 모서리 둥글기(창 모서리와 맞춤)
  const WH = SH + BAR + 0.1;
  const frameGeo = new RoundedBoxGeometry(WW, WH, 0.14, 4, 0.16);
  const frameMat = new THREE.MeshPhysicalMaterial({ color: '#101012', metalness: 0.35, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1 });

  // 서비스마다 창 하나. 창은 제 글(서비스 한 화면)과 함께 스크롤되어, 화면이 내려가면 다음 창이 아래에서 올라옵니다.
  const blocks = [...document.querySelectorAll('#flow .show-stage')];
  const wins = SVC.map((svc, i) => {
    const holder = new THREE.Group(); // 스크롤 위치
    const win = new THREE.Group(); // 기울이기
    holder.add(win);
    root.add(holder);
    win.add(new THREE.Mesh(frameGeo, frameMat));
    const edge = glowSprite('#d9dbe2', 9, 0.08);
    edge.position.z = -0.6;
    edge.renderOrder = -40;
    win.add(edge);
    // 주소 막대는 창 윗변과 화면 사이 한가운데에 둡니다.
    const top = panel(WW - 0.2, BAR - 0.08, drawTopbar, 2);
    top.mesh.position.set(0, WH / 2 - BAR / 2 + 0.01, 0.08);
    top.mesh.material.opacity = 1;
    top.set({ addr: svc.addr });
    win.add(top.mesh);

    const v = document.createElement('video');
    v.muted = true;
    v.loop = false; // 구간 되풀이는 아래에서 직접 합니다.
    v.playsInline = true;
    v.setAttribute('playsinline', '');
    v.preload = 'none';
    v.crossOrigin = 'anonymous';
    v.poster = svc.video + '.jpg';
    const tex = new THREE.VideoTexture(v);
    tex.colorSpace = THREE.SRGBColorSpace;
    // 첫 프레임 전에는 포스터 그림을 씁니다.
    const posterTex = new THREE.TextureLoader().load(svc.video + '.jpg', (t) => fitContain(mesh, t.image.width, t.image.height));
    posterTex.colorSpace = THREE.SRGBColorSpace;
    // 영상은 원래 밝기 그대로: 색 보정을 받지 않고, 후처리 뒤에 그리므로 깊이 검사도 쓰지 않습니다.
    const mat = screenMaterial(posterTex, SW, SH, SR);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SW + 2 * PAD, SH + 2 * PAD), mat);
    mesh.layers.set(SCREEN_LAYER);
    mesh.userData.top = WH / 2 - BAR;
    mesh.position.set(0, mesh.userData.top - SH / 2, 0.075);
    mesh.renderOrder = 1;
    win.add(mesh);
    const s = { holder, win, top, v, mat, mesh, block: blocks[i], loaded: false, sh: 9 };
    const [c0, c1] = svc.clip;
    s.rewind = () => {
      if (v.readyState >= 1) v.currentTime = c0;
    };
    v.addEventListener('loadedmetadata', s.rewind);
    v.addEventListener('timeupdate', () => {
      if (v.currentTime >= Math.min(c1, (v.duration || 1e9) - 0.05)) s.rewind();
    });
    v.addEventListener('ended', () => {
      s.rewind();
      v.play().catch(() => {});
    });
    v.addEventListener('loadeddata', () => {
      fitContain(mesh, v.videoWidth, v.videoHeight);
      mat.uniforms.map.value = tex;
    });
    return s;
  });
  // 영상을 자르지 않고 화면 안에 통째로 넣습니다(비율이 다르면 위아래나 양옆이 조금 빕니다).
  // 판 크기는 그대로 두고 보이는 화면의 크기만 줄여, 가장자리 다듬기가 늘 화면 둘레에 맞게 합니다.
  // 화면이 주소 막대에 붙어 있도록 윗변은 고정하고 아래쪽을 줄입니다.
  function fitContain(mesh, w, h) {
    const want = SW / SH;
    const have = w / h;
    const vw = have > want ? SW : SH * have;
    const vh = have > want ? SW / have : SH;
    const half = mesh.material.uniforms.uHalf.value.set(vw / 2, vh / 2);
    mesh.geometry.dispose();
    mesh.geometry = new THREE.PlaneGeometry(vw + 2 * PAD, vh + 2 * PAD);
    mesh.position.y = mesh.userData.top - half.y;
  }

  if (document.fonts) {
    document.fonts.load(`600 20px "Pretendard Variable"`, 'parallax.kr').then(() => wins.forEach((w) => w.top.redraw()));
  }

  let wanted = false; // 영상을 불러오기 시작했는지
  function loadVideos() {
    if (wanted) return;
    wanted = true;
    wins.forEach((s, i) => {
      s.v.src = SVC[i].video + '.mp4';
      s.v.preload = 'auto';
      s.loaded = true;
    });
  }

  return {
    id: 'flow',
    group: root,
    // 창을 화면 위쪽 가운데에 크게 두고, 글은 그 아래에 둡니다.
    camera: { pos: [0, 0, 7.2], target: [0, 0, 0], center: true, offY: 0.12, offYP: 0.08, fitW: WW / 0.72, fitWP: WW * 1.16, fitH: WH * 1.62 },
    tint(target, W, baseHex = '#a8a8ae') {
      target.set(baseHex);
      void W; // 배경은 중성 검정을 유지합니다.
    },
    update({ t, pointer, viewH, height, restViewH }) {
      const vh = height || innerHeight;
      // 카메라가 앞뒤 장면에 맞춰 움직이는 동안에도 창이 글과 같은 크기로 드나들게 합니다.
      const scale = restViewH && restViewH.flow ? viewH / restViewH.flow : 1;
      let any = false;
      for (const s of wins) {
        // 이 서비스 화면의 윗변이 화면 맨 위에서 얼마나 떨어져 있는지(화면 높이 단위)
        s.sh = s.block ? s.block.getBoundingClientRect().top / vh : 9;
        if (Math.abs(s.sh) < 1.6) loadVideos();
        const vis = Math.abs(s.sh) < 1.05;
        s.holder.visible = vis;
        if (vis) any = true;
        // 화면 한가운데에 거의 다 들어와 있을 때만 재생합니다(동시에 하나만).
        const play = vis && Math.abs(s.sh) < 0.5 && !reduced;
        if (play && s.v.paused && s.loaded) s.v.play().catch(() => {});
        if (!play && !s.v.paused) {
          s.v.pause();
          s.rewind();
        }
        if (!vis) continue;
        s.holder.position.y = -s.sh * viewH;
        s.holder.scale.setScalar(scale);
        // 창: 정면을 보되 포인터를 따라 아주 조금만 기울고, 아래에서 올라올 때는 윗변이 살짝 뒤로 누웠다가 제자리에서 펴집니다.
        s.win.rotation.set(-pointer.y * 0.04 - s.sh * 0.22, pointer.x * 0.06, 0);
        s.win.position.y = reduced ? 0 : Math.sin(t * 0.6 + s.sh) * 0.03;
      }
      root.visible = any;
    },
  };
}
