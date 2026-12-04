import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowSprite, clamp, damp } from '../util.js';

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

function drawTopbar(g, W, H, s) {
  const r = H / 2;
  for (let i = 0; i < 3; i++) {
    g.beginPath();
    g.arc(r + i * r * 1.1, r, r * 0.22, 0, Math.PI * 2);
    g.fillStyle = 'rgba(255,255,255,0.16)';
    g.fill();
  }
  txt(g, s.addr, W / 2, H / 2, H * 0.34, 600, 'rgba(225,227,232,0.62)', 'center');
}

const DIM = 0.84; // 영상 밝기(빛 번짐 기준 0.9 아래)

export function createFlow({ scene, reduced }) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  const win = new THREE.Group(); // 창(기울이기용)
  root.add(win);
  // 화면은 시연 영상과 같은 16:9, 창은 위 주소 막대만큼 더 높습니다.
  const WW = 5.6;
  const SW = WW - 0.2;
  const SH = SW * (9 / 16);
  const BAR = 0.44;
  const WH = SH + BAR + 0.1;

  // 창틀
  const frame = new THREE.Mesh(
    new RoundedBoxGeometry(WW, WH, 0.14, 4, 0.16),
    new THREE.MeshPhysicalMaterial({ color: '#101012', metalness: 0.35, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1 })
  );
  win.add(frame);
  const edge = glowSprite('#d9dbe2', 9, 0);
  edge.position.z = -0.6;
  edge.renderOrder = -40;
  win.add(edge);

  const top = panel(WW - 0.3, 0.28, drawTopbar, 2);
  top.mesh.position.set(0, WH / 2 - 0.05 - BAR / 2, 0.08);
  win.add(top.mesh);

  // 화면: 서비스마다 영상 한 판. 지금 단계의 판만 보이고 재생됩니다.
  const screens = SVC.map((svc) => {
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
    // 밝은 화면이 빛 번짐 기준(0.9)을 넘지 않도록 조금 낮춰 그립니다.
    const mat = new THREE.MeshBasicMaterial({ map: posterTex, color: new THREE.Color(DIM, DIM, DIM), transparent: true, opacity: 0, depthWrite: false });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(SW, SH), mat);
    mesh.position.set(0, -WH / 2 + 0.1 + SH / 2, 0.075);
    mesh.renderOrder = 1;
    win.add(mesh);
    const s = { v, tex, posterTex, mat, mesh, loaded: false, live: false, fade: 0 };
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
      mat.map = tex;
      mat.needsUpdate = true;
      s.live = true;
    });
    return s;
  });
  // 영상을 자르지 않고 화면 안에 통째로 넣습니다(비율이 다르면 위아래나 양옆이 조금 빕니다).
  function fitContain(mesh, w, h) {
    const want = SW / SH;
    const have = w / h;
    if (have > want) mesh.scale.set(1, want / have, 1);
    else mesh.scale.set(have / want, 1, 1);
  }

  // ---------- 상태 ----------
  let step = -1;
  let a = 0;
  const fade = [0, 0, 0, 0];
  let wanted = false; // 영상을 불러오기 시작했는지

  if (document.fonts) {
    document.fonts.load(`600 20px "Pretendard Variable"`, 'parallax.kr').then(() => {
      topKey = '';
      top.redraw();
    });
  }
  let topKey = '';
  function drawTop() {
    const i = Math.max(0, step);
    const key = `${i}`;
    if (key === topKey) return;
    topKey = key;
    top.set({ addr: SVC[i].addr });
  }

  function loadVideos() {
    if (wanted) return;
    wanted = true;
    screens.forEach((s, i) => {
      const src = SVC[i].video + '.mp4';
      s.v.src = src;
      s.v.preload = 'auto';
      s.loaded = true;
    });
  }

  function setOpacity(mesh, o) {
    mesh.material.opacity = o;
    mesh.visible = o > 0.003;
  }

  return {
    id: 'flow',
    group: root,
    // 창을 화면 위쪽 가운데에 크게 두고, 글은 그 아래에 둡니다.
    camera: { pos: [0, 0, 7.2], target: [0, 0, 0], center: true, offY: 0.12, offYP: 0.08, fitW: WW / 0.72, fitWP: WW * 1.16, fitH: WH * 1.62 },
    get state() {
      return { step };
    },
    tint(target, W, baseHex = '#a8a8ae') {
      target.set(baseHex);
      void W; // 배경은 중성 검정을 유지합니다.
    },
    update({ p, t, dt, pointer, shift, viewH }) {
      const sh = shift.flow;
      // 가까워지면 영상을 미리 불러 둡니다.
      if (Math.abs(sh) < 1.6) loadVideos();
      root.visible = Math.abs(sh) < 1.05;
      if (!root.visible) {
        if (step !== -1) screens.forEach((s) => s.v.pause());
        step = -1;
        return;
      }
      root.position.y = -sh * viewH;
      const ns = Math.min(SVC.length - 1, Math.floor(clamp(p.flow) * SVC.length * 0.999));
      if (ns !== step) {
        step = ns;
        a = 0;
        topKey = '';
        screens[step].rewind();
      }
      a += dt;
      drawTop();
      setOpacity(top.mesh, 1);

      // 창: 정면을 보되 포인터를 따라 아주 조금만 기웁니다(영상이 잘 읽히게).
      win.rotation.set(-pointer.y * 0.04, pointer.x * 0.06 + sh * 0.3, 0);
      win.position.y = reduced ? 0 : Math.sin(t * 0.6) * 0.03;
            edge.material.opacity = 0.08 + Math.exp(-a * 3) * 0.12;

      // 영상 판: 지금 단계만 보이고, 화면이 거의 제자리일 때만 재생합니다.
      const onScreen = Math.abs(sh) < 0.5;
      screens.forEach((s, i) => {
        fade[i] += ((i === step ? 1 : 0) - fade[i]) * damp(6, dt);
        setOpacity(s.mesh, fade[i]);
        const play = i === step && onScreen && !reduced;
        if (play && s.v.paused && s.loaded) s.v.play().catch(() => {});
        if (!play && !s.v.paused) s.v.pause();
      });
    },
  };
}
