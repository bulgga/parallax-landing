import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { glowSprite, beam, setBeam, clamp, lerp, damp, rng } from '../util.js';

// 대표 서비스 세 개를 '한 창의 변신'으로 보여 줍니다.
// 묻기(Chat): 여러 AI가 답하고 서로 확인해 틀린 답을 바로잡습니다.
// 만들기(Zero): 확인된 답이 그대로 요청이 되어 같은 창에 사이트가 조립됩니다.
// 내보내기(Cloud): 그 사이트가 공개되어 방문자가 들어오고, 문제가 생기면 한 번에 되돌립니다.

export const FEATURED = ['chat', 'zero', 'cloud'];
const HUES = ['#8fb7ff', '#ff9fc6', '#7fe8c0'];
const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';
const PPU = 210; // 1 단위 길이당 캔버스 픽셀

const easeOut = (t) => 1 - (1 - clamp(t)) ** 3;
const easeIO = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
const back = (t, s = 1.5) => {
  t = clamp(t) - 1;
  return 1 + (s + 1) * t * t * t + s * t * t;
};

// ---------- 질문과 사이트 내용 ----------
const QS = [
  {
    q: '에베레스트산의 높이는 몇 m일까?',
    answers: [
      { ans: '8,849m', note: '2020년 재측량 기준' },
      { ans: '8,849m', note: '네팔·중국 공동 발표' },
      { ans: '8,848m', fix: '8,849m', note: '예전 측량값이라 고침' },
    ],
    wrong: 2,
    verdict: '8,849m',
    site: { name: '정상 기록', title: '에베레스트 8,849m', sub: '세상에서 가장 높은 곳의 기록', stats: [['8,849m', '높이'], ['1953', '첫 등정'], ['2020', '재측량']], scene: 'mountain' },
  },
  {
    q: '햇빛이 지구에 닿기까지 얼마나 걸릴까?',
    answers: [
      { ans: '약 8분 20초', note: '거리 ÷ 빛의 속도' },
      { ans: '약 3분', fix: '약 8분 20초', note: '거리를 잘못 넣어 고침' },
      { ans: '약 8분 19초', note: '약 499초' },
    ],
    wrong: 1,
    verdict: '약 8분 20초',
    site: { name: '빛의 여행', title: '빛의 8분 20초', sub: '태양에서 지구까지 1억 5천만 km', stats: [['1.5억 km', '거리'], ['30만 km/s', '빛의 속도'], ['499초', '걸리는 시간']], scene: 'sun' },
  },
  {
    q: '남한에서 가장 높은 산은 어디일까?',
    answers: [
      { ans: '한라산', note: '1,947m · 제주' },
      { ans: '한라산', note: '1,947m' },
      { ans: '지리산', fix: '한라산', note: '본토 기준과 헷갈려 고침' },
    ],
    wrong: 2,
    verdict: '한라산 1,947m',
    site: { name: '제주 산행', title: '한라산 1,947m', sub: '남한에서 가장 높은 봉우리', stats: [['1,947m', '높이'], ['백록담', '정상 호수'], ['제주', '한가운데']], scene: 'mountain' },
  },
];
const THEMES = [
  { bg: '#0f1422', card: '#18203a', ink: '#e8ecf5', muted: '#8f9ab3', accent: '#8fb7ff', accent2: '#5b6cf0', sky: ['#24305e', '#5b6cf0'] },
  { bg: '#1a0f1c', card: '#2a1830', ink: '#f6e9f2', muted: '#b394ad', accent: '#ff7fb6', accent2: '#ffb36b', sky: ['#ff7fb6', '#ffb36b'] },
  { bg: '#16120c', card: '#241d14', ink: '#f5ecdf', muted: '#b4a58e', accent: '#ffc86b', accent2: '#ff8a5c', sky: ['#4a2a1a', '#ffb36b'] },
];

// ---------- 캔버스 판 ----------
const panels = [];
function panel(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * PPU);
  c.height = Math.round(h * PPU);
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  mesh.renderOrder = opts.order || 1;
  let last = null;
  const p = {
    mesh,
    set(state) {
      last = state;
      g.clearRect(0, 0, c.width, c.height);
      draw(g, c.width, c.height, PPU, state);
      tex.needsUpdate = true;
    },
    redraw() {
      p.set(last);
    },
  };
  panels.push(p);
  return p;
}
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
const fitText = (g, s, maxW, size, weight) => {
  let sz = size;
  g.font = `${weight} ${sz}px ${FONT}`;
  while (g.measureText(s).width > maxW && sz > 8) {
    sz -= 1;
    g.font = `${weight} ${sz}px ${FONT}`;
  }
  return sz;
};

// ---------- 그리는 함수들 ----------
function drawTopbar(g, W, H, u, s) {
  const r = H / 2;
  ['#ff6f61', '#ffc86b', '#7fe8c0'].forEach((c, i) => {
    g.beginPath();
    g.arc(r + i * r * 1.1, r, r * 0.28, 0, Math.PI * 2);
    g.fillStyle = c;
    g.fill();
  });
  const pw = W * 0.5;
  rr(g, (W - pw) / 2, H * 0.12, pw, H * 0.76, H * 0.38);
  g.fillStyle = 'rgba(255,255,255,0.06)';
  g.fill();
  txt(g, s.addr, W / 2, H / 2, H * 0.36, 600, '#c9cfdc', 'center');
  if (s.status) {
    const sw = H * 4.2;
    rr(g, W - sw - H * 0.2, H * 0.14, sw, H * 0.72, H * 0.36);
    g.fillStyle = s.statusColor + '26';
    g.fill();
    g.beginPath();
    g.arc(W - sw - H * 0.2 + H * 0.42, H / 2, H * 0.12, 0, Math.PI * 2);
    g.fillStyle = s.statusColor;
    g.fill();
    txt(g, s.status, W - sw - H * 0.2 + H * 0.68, H / 2, H * 0.32, 700, s.statusColor);
  }
}
function drawBubble(g, W, H, u, s) {
  const text = s.text.slice(0, s.n);
  g.font = `600 ${H * 0.4}px ${FONT}`;
  const tw = Math.max(H * 0.6, g.measureText(s.text).width);
  const bw = Math.min(W, tw + H * 0.9);
  rr(g, W - bw, 0, bw, H, H * 0.36);
  g.fillStyle = '#2a3554';
  g.fill();
  txt(g, text, W - bw + H * 0.45, H / 2, H * 0.4, 600, '#e6e9f0');
}
function drawCard(g, W, H, u, s) {
  const pad = H * 0.11;
  rr(g, 2, 2, W - 4, H - 4, H * 0.12);
  g.fillStyle = 'rgba(19,23,33,0.96)';
  g.fill();
  const border = { idle: 'rgba(255,255,255,0.12)', check: '#ff6f61', fixed: '#7fe8c0', agree: s.color }[s.state];
  g.lineWidth = s.state === 'idle' ? 2 : 4;
  g.strokeStyle = border;
  g.stroke();
  g.beginPath();
  g.arc(pad + H * 0.05, pad + H * 0.07, H * 0.045, 0, Math.PI * 2);
  g.fillStyle = s.color;
  g.fill();
  txt(g, s.ai, pad + H * 0.14, pad + H * 0.07, H * 0.11, 700, s.color);
  const badge = { agree: ['일치', '#7fe8c0'], check: ['답이 다름', '#ff6f61'], fixed: ['바로잡음', '#7fe8c0'] }[s.state];
  if (badge) {
    g.font = `700 ${H * 0.095}px ${FONT}`;
    const bw = g.measureText(badge[0]).width + H * 0.16;
    rr(g, W - pad - bw, pad, bw, H * 0.15, H * 0.075);
    g.fillStyle = badge[1] + '2e';
    g.fill();
    txt(g, badge[0], W - pad - bw / 2, pad + H * 0.075, H * 0.095, 700, badge[1], 'center');
  }
  const big = H * 0.21;
  if (s.state === 'fixed') {
    txt(g, s.ans, pad, H * 0.47, H * 0.12, 600, '#7d8597');
    g.font = `600 ${H * 0.12}px ${FONT}`;
    const w = g.measureText(s.ans).width;
    g.fillRect(pad, H * 0.47, w, 2);
    const sz = fitText(g, s.fix, W - pad * 2, big, 800);
    txt(g, s.fix, pad, H * 0.64, sz, 800, '#e8ecf5');
  } else {
    const sz = fitText(g, s.ans, W - pad * 2, big, 800);
    txt(g, s.ans, pad, H * 0.55, sz, 800, s.state === 'check' ? '#ffb1a8' : '#e8ecf5');
  }
  const note = s.state === 'check' ? '다른 AI들과 답이 달라 다시 확인' : s.note;
  txt(g, note, pad, H - pad - H * 0.05, H * 0.095, 500, s.state === 'check' ? '#ff9d93' : '#8b93a7');
}
function drawVerdict(g, W, H, u, s) {
  rr(g, 2, 2, W - 4, H - 4, H * 0.3);
  const grd = g.createLinearGradient(0, 0, W, 0);
  grd.addColorStop(0, 'rgba(255,200,107,0.22)');
  grd.addColorStop(1, 'rgba(255,200,107,0.06)');
  g.fillStyle = grd;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255,200,107,0.75)';
  g.stroke();
  txt(g, '확인된 답', H * 0.45, H / 2, H * 0.24, 700, '#ffc86b');
  txt(g, s.verdict, H * 2.3, H / 2, H * 0.4, 800, '#f5e6c8');
  txt(g, 'AI 셋 중 둘이 일치 · 하나는 바로잡음', W - H * 0.45, H / 2, H * 0.22, 600, '#c8b48f', 'right');
}
function drawPrompt(g, W, H, u, s) {
  rr(g, 2, 2, W - 4, H - 4, H / 2 - 2);
  g.fillStyle = 'rgba(16,19,27,0.96)';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = HUES[1] + 'aa';
  g.stroke();
  const t = s.text.slice(0, s.n);
  txt(g, t, H * 0.55, H / 2, H * 0.34, 600, '#e6e9f0');
  if (s.n < s.text.length) {
    g.font = `600 ${H * 0.34}px ${FONT}`;
    g.fillStyle = HUES[1];
    g.fillRect(H * 0.55 + g.measureText(t).width + 3, H * 0.28, 3, H * 0.44);
  }
  g.beginPath();
  g.arc(W - H / 2, H / 2, H * 0.32, 0, Math.PI * 2);
  g.fillStyle = HUES[1];
  g.fill();
  g.strokeStyle = '#1a0f1c';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(W - H / 2, H * 0.66);
  g.lineTo(W - H / 2, H * 0.36);
  g.moveTo(W - H / 2 - H * 0.12, H * 0.48);
  g.lineTo(W - H / 2, H * 0.36);
  g.lineTo(W - H / 2 + H * 0.12, H * 0.48);
  g.stroke();
}
function drawSiteBg(g, W, H, u, s) {
  const T = s.theme;
  rr(g, 0, 0, W, H, u * 0.08);
  g.fillStyle = T.bg;
  g.fill();
  const grd = g.createRadialGradient(W * 0.75, H * 0.2, 0, W * 0.75, H * 0.2, W * 0.6);
  grd.addColorStop(0, T.accent + '22');
  grd.addColorStop(1, T.accent + '00');
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
}
function drawNav(g, W, H, u, s) {
  const T = s.theme;
  g.beginPath();
  g.arc(H * 0.35, H / 2, H * 0.2, 0, Math.PI * 2);
  g.fillStyle = T.accent;
  g.fill();
  txt(g, s.site.name, H * 0.7, H / 2, H * 0.42, 800, T.ink);
  ['사진', '기록', '소개'].forEach((m, i) => txt(g, m, W - H * 0.3 - i * H * 1.6, H / 2, H * 0.36, 600, T.muted, 'right'));
}
function drawTitle(g, W, H, u, s) {
  const sz = fitText(g, s.site.title, W, H * 0.78, 800);
  txt(g, s.site.title, 0, H / 2, sz, 800, s.theme.ink);
}
function drawSub(g, W, H, u, s) {
  txt(g, s.site.sub, 0, H / 2, H * 0.56, 500, s.theme.muted);
}
function drawBtn(g, W, H, u, s) {
  rr(g, 0, 0, W, H, H / 2);
  g.fillStyle = s.theme.accent;
  g.fill();
  txt(g, '자세히 보기 →', W / 2, H / 2, H * 0.42, 700, '#111', 'center');
}
function drawImage(g, W, H, u, s) {
  const T = s.theme;
  rr(g, 0, 0, W, H, H * 0.08);
  g.save();
  g.clip();
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, T.sky[0]);
  grd.addColorStop(1, T.sky[1]);
  g.fillStyle = grd;
  g.fillRect(0, 0, W, H);
  if (s.site.scene === 'sun') {
    g.fillStyle = '#ffe9b8';
    g.beginPath();
    g.arc(W * 0.28, H * 0.5, H * 0.24, 0, Math.PI * 2);
    g.fill();
    g.setLineDash([H * 0.04, H * 0.04]);
    g.strokeStyle = 'rgba(255,255,255,0.7)';
    g.lineWidth = 3;
    g.beginPath();
    g.moveTo(W * 0.42, H * 0.5);
    g.lineTo(W * 0.8, H * 0.5);
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = '#7fb6ff';
    g.beginPath();
    g.arc(W * 0.84, H * 0.5, H * 0.06, 0, Math.PI * 2);
    g.fill();
  } else {
    g.fillStyle = '#ffe9b8';
    g.beginPath();
    g.arc(W * 0.72, H * 0.3, H * 0.12, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(10,12,20,0.55)';
    g.beginPath();
    g.moveTo(0, H);
    g.lineTo(W * 0.3, H * 0.45);
    g.lineTo(W * 0.48, H * 0.68);
    g.lineTo(W * 0.62, H * 0.38);
    g.lineTo(W, H);
    g.fill();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.beginPath();
    g.moveTo(W * 0.62, H * 0.38);
    g.lineTo(W * 0.56, H * 0.5);
    g.lineTo(W * 0.6, H * 0.48);
    g.lineTo(W * 0.64, H * 0.52);
    g.lineTo(W * 0.67, H * 0.47);
    g.fill();
  }
  g.restore();
}
function drawStat(g, W, H, u, s) {
  const T = s.theme;
  rr(g, 0, 0, W, H, H * 0.18);
  g.fillStyle = T.card;
  g.fill();
  const sz = fitText(g, s.stat[0], W - H * 0.5, H * 0.36, 800);
  txt(g, s.stat[0], H * 0.25, H * 0.4, sz, 800, T.accent);
  txt(g, s.stat[1], H * 0.25, H * 0.75, H * 0.2, 600, T.muted);
}
function drawPill(g, W, H, u, s) {
  rr(g, 2, 2, W - 4, H - 4, H / 2 - 2);
  g.fillStyle = s.bad ? 'rgba(255,111,97,0.18)' : s.on ? 'rgba(127,232,192,0.18)' : 'rgba(255,255,255,0.05)';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = s.bad ? '#ff6f61' : s.on ? '#7fe8c0' : 'rgba(255,255,255,0.14)';
  g.stroke();
  txt(g, s.label, W / 2, H / 2, H * 0.4, 700, s.bad ? '#ffb1a8' : s.on ? '#c9f5e4' : '#8b93a7', 'center');
}

export function createFlow({ scene, reduced }) {
  const root = new THREE.Group();
  root.visible = false;
  scene.add(root);
  const win = new THREE.Group(); // 창 전체(기울이기용)
  root.add(win);
  const WW = 5.2;
  const WH = 3.4;

  // 창틀과 화면
  const frame = new THREE.Mesh(
    new RoundedBoxGeometry(WW, WH, 0.14, 4, 0.16),
    new THREE.MeshPhysicalMaterial({ color: '#0e1117', metalness: 0.35, roughness: 0.36, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 1 })
  );
  win.add(frame);
  const edge = glowSprite('#8fb7ff', 9, 0);
  edge.position.z = -0.6;
  edge.renderOrder = -40;
  win.add(edge);

  const top = panel(WW - 0.3, 0.3, drawTopbar);
  top.mesh.position.set(0, WH / 2 - 0.24, 0.08);
  win.add(top.mesh);

  // 묻기
  const bubble = panel(3.4, 0.4, drawBubble, { order: 2 });
  const cards = [0, 1, 2].map(() => panel(1.52, 1.12, drawCard, { order: 3 }));
  const verdict = panel(4.7, 0.5, drawVerdict, { order: 4 });
  const verdictGlow = glowSprite('#ffc86b', 3, 0);
  const checkBeams = [0, 1].map(() => beam(0.012, new THREE.Color('#ff9d93').multiplyScalar(1.4), 0));
  win.add(bubble.mesh, ...cards.map((c) => c.mesh), verdict.mesh, verdictGlow, ...checkBeams);
  const cardX = [-1.65, 0, 1.65];
  const cardZ = [0.32, 0.44, 0.36];

  // 만들기
  const siteBg = panel(WW - 0.26, WH - 0.62, drawSiteBg, { order: 1 });
  siteBg.mesh.position.set(0, -0.2, 0.08);
  const prompt = panel(4.7, 0.42, drawPrompt, { order: 6 });
  const site = {
    nav: panel(4.6, 0.24, drawNav, { order: 2 }),
    title: panel(2.3, 0.46, drawTitle, { order: 2 }),
    sub: panel(2.3, 0.2, drawSub, { order: 2 }),
    btn: panel(0.95, 0.28, drawBtn, { order: 2 }),
    img: panel(1.85, 1.15, drawImage, { order: 2 }),
    s0: panel(1.45, 0.52, drawStat, { order: 2 }),
    s1: panel(1.45, 0.52, drawStat, { order: 2 }),
    s2: panel(1.45, 0.52, drawStat, { order: 2 }),
  };
  const siteTo = {
    nav: [0, 1.02, 0.12],
    title: [-1.05, 0.5, 0.16],
    sub: [-1.05, 0.14, 0.14],
    btn: [-1.72, -0.22, 0.18],
    img: [1.28, 0.3, 0.2],
    s0: [-1.6, -0.88, 0.16],
    s1: [0, -0.88, 0.2],
    s2: [1.6, -0.88, 0.17],
  };
  const R = rng(31);
  const siteKeys = Object.keys(site);
  const siteFrom = {};
  for (const k of siteKeys) {
    const [x, y, z] = siteTo[k];
    const d = new THREE.Vector2(R() - 0.5, R() - 0.5).normalize();
    siteFrom[k] = { pos: [x + d.x * 3, y + d.y * 2.2, z + 1.5 + R() * 1.5], rot: [(R() - 0.5) * 2, (R() - 0.5) * 2, (R() - 0.5) * 1.6] };
  }
  win.add(siteBg.mesh, prompt.mesh, ...siteKeys.map((k) => site[k].mesh));
  const siteGlow = glowSprite(HUES[1], 7, 0);
  siteGlow.position.z = -0.4;
  siteGlow.renderOrder = -39;
  win.add(siteGlow);

  // 내보내기
  const pills = ['v1', 'v2', 'v3 새 버전'].map(() => panel(1.15, 0.34, drawPill, { order: 2 }));
  pills.forEach((p, i) => {
    p.mesh.position.set(-1.35 + i * 1.35, -WH / 2 - 0.5, 0.1);
    root.add(p.mesh);
  });
  const rail = beam(0.008, new THREE.Color('#7fe8c0').multiplyScalar(0.6), 0);
  root.add(rail);
  const marker = glowSprite('#7fe8c0', 0.9, 0);
  root.add(marker);
  const packet = glowSprite('#c9fff0', 0.7, 0);
  root.add(packet);
  const visitors = Array.from({ length: 22 }, (_, i) => {
    const s = glowSprite(i % 3 === 0 ? '#ffc86b' : '#c9fff0', 0.22, 0);
    const a = R() * Math.PI * 2;
    s.userData = { from: new THREE.Vector3(Math.cos(a) * 3.8, Math.sin(a) * 2.6, 0.6 + R() * 1.2), ph: R(), speed: 0.35 + R() * 0.25 };
    root.add(s);
    return s;
  });

  // ---------- 상태 ----------
  let qi = 0;
  let theme = 0;
  let step = -1;
  let a = 0; // 지금 단계가 시작된 뒤 흐른 시간
  let rollT = -1; // 되돌리기 연출 시간(-1이면 없음)
  let version = 2; // 지금 공개된 버전(0~2)
  let visits = 0;
  let lastVisits = -1;
  let typedQ = -1;
  let typedP = -1;
  const fade = { chat: 0, site: 0, prompt: 0, ship: 0 };
  const q = QS[0];

  function cardState(i, set, phase) {
    const A = set.answers[i];
    const st = i === set.wrong ? (phase >= 2 ? 'fixed' : phase >= 1 ? 'check' : 'idle') : phase >= 1 ? 'agree' : 'idle';
    return { ai: `AI ${i + 1}`, color: HUES[i], ans: A.ans, fix: A.fix, note: A.note, state: st };
  }
  let cardPhase = [-1, -1, -1];
  function drawChat(force) {
    const set = QS[qi];
    const phase = a < 2.2 ? 0 : a < 3.0 ? 1 : 2;
    cards.forEach((c, i) => {
      if (force || cardPhase[i] !== phase) {
        cardPhase[i] = phase;
        c.set(cardState(i, set, phase));
      }
    });
    if (force) verdict.set({ verdict: set.verdict });
  }
  function drawSite() {
    const set = QS[qi];
    const st = { theme: THEMES[theme], site: set.site };
    siteBg.set(st);
    site.nav.set(st);
    site.title.set(st);
    site.sub.set(st);
    site.btn.set(st);
    site.img.set(st);
    set.site.stats.forEach((stat, i) => site['s' + i].set({ ...st, stat }));
    siteGlow.material.color.set(THEMES[theme].accent);
  }
  let pillKey = '';
  function drawPills() {
    const bad = rollT >= 0 && rollT < 2.6;
    const key = `${version}|${bad}`;
    if (key === pillKey) return;
    pillKey = key;
    ['v1', 'v2', 'v3 새 버전'].forEach((label, i) => pills[i].set({ label: i === 2 && bad ? 'v3 오류' : label, on: i === version, bad: i === 2 && bad }));
  }
  let topKey = '';
  function drawTop() {
    let s;
    if (step <= 0) s = { addr: 'parallax.kr · 새 대화' };
    else if (step === 1) s = { addr: 'p0.parallax.kr · 사이트 만들기', status: a < 2.4 ? '만드는 중' : '완성', statusColor: a < 2.4 ? '#ff9fc6' : '#7fe8c0' };
    else {
      const live = a > 1.1;
      const rolled = rollT >= 0 && rollT < 2.6;
      s = {
        addr: `${QS[qi].site.name.replace(' ', '-')} · 공개 주소`,
        status: rolled ? (rollT < 0.9 ? '오류 발견' : 'v2로 되돌림') : rollT >= 0 ? 'v3 고쳐서 다시 공개' : live ? `공개됨 · 방문 ${visits}` : '배포 중…',
        statusColor: rolled ? (rollT < 0.9 ? '#ff6f61' : '#ffc86b') : live ? '#7fe8c0' : '#ffc86b',
      };
    }
    const key = JSON.stringify(s);
    if (key === topKey) return;
    topKey = key;
    top.set(s);
  }

  // 글꼴이 늦게 오면 한 번 더 그립니다.
  const allText = QS.map((s) => [s.q, s.verdict, s.site.title, s.site.sub, s.site.name, ...s.answers.map((x) => x.ans + (x.fix || '') + x.note), ...s.site.stats.flat()].join(''))
    .join('') + '확인된답AI셋중둘이일치하나는바로잡음다른들과답이달라다시확인바로잡음일치소개기록사진자세히보기새버전오류공개주소배포중됨방문만드는완성로되돌림대화사이트만들기를소개하는만들어줘0123456789';
  if (document.fonts) {
    document.fonts.load(`600 20px "Pretendard Variable"`, allText).then(() => {
      topKey = '';
      pillKey = '';
      cardPhase = [-1, -1, -1];
      typedQ = typedP = -1;
      if (step >= 0) {
        drawChat(true);
        drawSite();
      }
    });
  }
  drawChat(true);
  drawSite();
  drawPills();

  const tmpA = new THREE.Vector3();
  const tmpB = new THREE.Vector3();
  const qa = new THREE.Quaternion();
  const qb = new THREE.Quaternion();
  const eu = new THREE.Euler();

  function setOpacity(p, o) {
    p.mesh.material.opacity = o;
    p.mesh.visible = o > 0.003;
  }

  return {
    id: 'flow',
    group: root,
    camera: { pos: [0, 0.3, 11], target: [0, -0.15, 0], offX: -0.21, offY: 0.02, offYP: 0.21, fitW: 5.7, fitWP: 5.6, fitH: 5.4 },
    nextQuestion() {
      qi = (qi + 1) % QS.length;
      if (step === 0) a = 0;
      cardPhase = [-1, -1, -1];
      typedQ = typedP = -1;
      drawChat(true);
      drawSite();
      topKey = '';
    },
    setTheme(i) {
      theme = i;
      drawSite();
      themeKick = 1;
    },
    rollback() {
      if (step !== 2 || a < 1.2 || (rollT >= 0 && rollT < 2.6)) return;
      rollT = 0;
      pillKey = '';
    },
    get state() {
      return { step, qi, theme };
    },
    // 배경 조명 색을 지금 단계의 색 쪽으로 물들입니다.
    tint(target, W, baseHex = '#9aa8c8') {
      target.set(baseHex);
      const w = W.flow;
      if (w > 0 && step >= 0) target.lerp(tintC.set(HUES[step]), w * 0.55);
    },
    update({ w, p, t, dt, pointer, shift, viewH }) {
      const sh = shift.flow;
      root.visible = Math.abs(sh) < 1.05;
      if (!root.visible) {
        step = -1;
        return;
      }
      root.position.y = -sh * viewH;
      // 스크롤 위치로 단계를 고릅니다(글의 단계와 같은 기준).
      const ns = Math.min(2, Math.floor(clamp(p.flow) * 3 * 0.999));
      if (ns !== step) {
        if (ns === 0 && step !== 0) {
          cardPhase = [-1, -1, -1];
          drawChat(true);
        }
        if (ns === 2) {
          visits = 0;
          rollT = -1;
          version = 2;
          pillKey = '';
        }
        step = ns;
        a = 0;
        typedP = -1;
        topKey = '';
      }
      if (Math.abs(sh) < 0.3) a += reduced ? dt * 3 : dt;
      const set = QS[qi];

      // 창 전체: 살짝 비스듬히, 포인터를 따라 기울어 층마다 깊이가 다르게 보입니다.
      win.rotation.set(-0.04 - pointer.y * 0.07, -0.16 + pointer.x * 0.16 + sh * 0.5, 0);
      win.position.y = Math.sin(t * 0.6) * 0.03;
      edge.material.color.set(HUES[Math.max(0, step)]);
      edge.material.opacity = 0.22;

      // ---- 단계별 보이기 ----
      fade.chat += ((step === 0 ? 1 : 0) - fade.chat) * damp(7, dt);
      fade.site += ((step >= 1 ? 1 : 0) - fade.site) * damp(7, dt);
      fade.prompt += ((step === 1 ? 1 : 0) - fade.prompt) * damp(7, dt);
      fade.ship += ((step === 2 ? 1 : 0) - fade.ship) * damp(7, dt);
      drawTop();
      setOpacity(top, 1);

      // ---- 묻기 ----
      if (step === 0) drawChat(false);
      const n = Math.floor(clamp((a - 0.2) / 0.9) * set.q.length);
      if (step === 0 && n !== typedQ) {
        typedQ = n;
        bubble.set({ text: set.q, n });
      }
      const fc = fade.chat;
      bubble.mesh.position.set(0.55, 0.98 + (1 - fc) * 0.3, 0.24);
      setOpacity(bubble, fc * clamp(a / 0.25 + (step === 0 ? 0 : 1)));
      cards.forEach((c, i) => {
        const k = step === 0 ? easeOut((a - 1.15 - i * 0.18) / 0.5) : 1;
        c.mesh.position.set(cardX[i], 0.02 - (1 - k) * 0.35, cardZ[i] * k + (1 - fc) * 0.5);
        c.mesh.scale.setScalar(lerp(0.85, 1, k) * lerp(0.9, 1, fc));
        setOpacity(c, fc * k);
      });
      // 다른 AI 둘이 틀린 답을 확인하는 빛줄기
      const wrong = set.wrong;
      const agree = [0, 1, 2].filter((i) => i !== wrong);
      const beamK = step === 0 ? clamp((a - 2.2) / 0.5) : 0;
      const beamOut = step === 0 ? 1 - clamp((a - 3.0) / 0.4) : 0;
      checkBeams.forEach((b, j) => {
        const from = cards[agree[j]].mesh.position;
        const to = cards[wrong].mesh.position;
        tmpA.set(from.x + (to.x > from.x ? 0.7 : -0.7), from.y + 0.1, from.z + 0.02);
        tmpB.set(to.x + (to.x > from.x ? -0.7 : 0.7), to.y + 0.1, to.z + 0.02);
        setBeam(b, tmpA, tmpB, Math.max(1e-3, easeOut(beamK)));
        b.material.opacity = 0.9 * beamK * beamOut * fc;
        b.visible = b.material.opacity > 0.01;
      });
      const vk = step === 0 ? easeOut((a - 3.4) / 0.5) : 0;
      verdict.mesh.position.set(0, -1.2 - (1 - vk) * 0.3, 0.5);
      setOpacity(verdict, Math.max(vk * fc, 0));
      verdictGlow.position.set(0, -1.2, 0.3);
      const vf = step === 0 && a > 3.4 ? Math.exp(-(a - 3.4) * 2.5) : 0;
      verdictGlow.material.opacity = (0.15 * vk + vf * 0.5) * fc;

      // ---- 만들기 ----
      const fs = fade.site;
      setOpacity(siteBg, fs * (step === 1 ? clamp((a - 0.9) / 0.4) : 1));
      const promptText = `‘${set.verdict}’ 소개 사이트를 만들어 줘`;
      const pn = step === 1 ? Math.floor(clamp((a - 0.1) / 0.9) * promptText.length) : promptText.length;
      if (step === 1 && pn !== typedP) {
        typedP = pn;
        prompt.set({ text: promptText, n: pn });
      }
      prompt.mesh.position.set(0, -1.42 + (1 - fade.prompt) * -0.2, 0.55);
      setOpacity(prompt, fade.prompt * (step === 1 ? clamp(a / 0.2) : 1));
      siteKeys.forEach((key, i) => {
        const m = site[key].mesh;
        const k = step === 1 ? clamp((a - 1.1 - i * 0.11) / 0.7) : step === 2 ? 1 : 0;
        const e = back(k, 1.3);
        const to = siteTo[key];
        const fr = siteFrom[key];
        m.position.set(lerp(fr.pos[0], to[0], e), lerp(fr.pos[1], to[1], e), lerp(fr.pos[2], to[2], e));
        eu.set(fr.rot[0], fr.rot[1], fr.rot[2]);
        qa.setFromEuler(eu);
        m.quaternion.copy(qa).slerp(qb.identity(), easeOut(k));
        const kick = themeKick * Math.sin(i * 1.7 + t * 30) * 0.02;
        m.position.y += kick;
        // 문제 생긴 v3: 화면 조각이 어긋나고 붉어졌다가, 되돌리면 제자리로 돌아옵니다.
        const broken = rollT >= 0 && rollT < 0.9 ? Math.sin((rollT / 0.9) * Math.PI) : 0;
        if (broken > 0) {
          m.position.x += (fr.pos[0] - to[0]) * 0.06 * broken;
          m.position.y += (fr.pos[1] - to[1]) * 0.06 * broken;
          m.rotation.z += fr.rot[2] * 0.12 * broken;
        }
        m.material.color.setRGB(1, 1 - broken * 0.45, 1 - broken * 0.5);
        setOpacity(site[key], fs * clamp(k * 3));
      });
      themeKick = Math.max(0, themeKick - dt * 3);
      const done = step === 1 ? 1.1 + siteKeys.length * 0.11 + 0.6 : 0;
      const sf = step === 1 && a > done ? Math.exp(-(a - done) * 2) : 0;
      siteGlow.material.opacity = fs * (0.1 + sf * 0.45);

      // ---- 내보내기 ----
      const fsh = fade.ship;
      if (rollT >= 0) {
        rollT += dt;
        if (rollT > 0.9) version = 1;
        if (rollT > 4) {
          rollT = -1;
          version = 2;
          pillKey = '';
        }
      }
      drawPills();
      pills.forEach((pl, i) => {
        const k = step === 2 ? easeOut((a - 0.05 - i * 0.08) / 0.4) : 0;
        pl.mesh.position.y = -WH / 2 - 0.5 - (1 - k) * 0.25;
        setOpacity(pl, fsh * k);
      });
      tmpA.set(-1.35 + 0.58, -WH / 2 - 0.5, 0.09);
      tmpB.set(1.35 - 0.58, -WH / 2 - 0.5, 0.09);
      setBeam(rail, tmpA, tmpB, 1);
      rail.material.opacity = 0.5 * fsh;
      rail.visible = fsh > 0.01;
      // 지금 공개된 버전 표시
      const mx = -1.35 + version * 1.35;
      marker.position.x += (mx - marker.position.x) * damp(8, dt);
      marker.position.set(marker.position.x, -WH / 2 - 0.5, 0.2);
      marker.material.opacity = fsh * 0.5 * clamp((a - 0.4) / 0.3);
      // 새 버전이 창으로 올라가 공개됩니다.
      const up = step === 2 ? clamp((a - 0.35) / 0.7) : 0;
      packet.position.set(lerp(1.35, 0.2, easeIO(up)), lerp(-WH / 2 - 0.5, -0.4, easeIO(up)), 0.6);
      packet.material.opacity = fsh * (up > 0 && up < 1 ? 1 : 0);
      const flash = step === 2 && a > 1.05 ? Math.exp(-(a - 1.05) * 3) : 0;
      edge.material.opacity = 0.22 + flash * 0.6 * fsh;
      if (step === 2) edge.material.color.set(rollT >= 0 && rollT < 0.9 ? '#ff6f61' : HUES[2]);
      // 방문자가 사방에서 들어옵니다.
      const live = step === 2 && a > 1.1;
      visitors.forEach((v) => {
        const { from, ph, speed } = v.userData;
        const life = (t * speed + ph) % 1;
        const e = easeIO(life);
        v.position.set(lerp(from.x, (from.x > 0 ? 0.4 : -0.4) * 0.5, e), lerp(from.y, 0, e), lerp(from.z, 0.4, e));
        v.material.opacity = live ? Math.sin(life * Math.PI) * 0.85 * fsh : 0;
        if (live && life < v.userData.last) visits++;
        v.userData.last = life;
      });
      if (step === 2 && visits !== lastVisits && a > 1.1) lastVisits = visits;
      // 되돌리는 순간 사이트가 잠깐 붉게 흔들립니다.
      const shake = rollT >= 0 && rollT < 0.9 ? Math.sin(rollT * 60) * 0.025 * (1 - rollT / 0.9) : 0;
      win.position.x = shake;
    },
  };
}
const tintC = new THREE.Color();
let themeKick = 0;
