import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { SERVICES, CATEGORIES } from '../services.js';
import { drawIcon } from '../icons.js';
import { glowSprite, clamp, lerp, damp, rng } from '../util.js';

// 나머지 서비스들을 '시점을 바꾸면 맞춰지는 조각'으로 보여 줍니다.
// 조각마다 카메라와 로고 위 한 점을 잇는 직선 위, 서로 다른 깊이에 놓습니다.
// 그래서 제자리(정면)에서 보면 Parallax 로고로 맞춰지고, 시점이 돌면 흩어져 보입니다.

const easeIO = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
const touch = matchMedia('(hover: none)').matches;

const S = 2.45; // 로고 크기
const RR = 0.62; // 고리 반지름
const A = new THREE.Vector2(0, S);
const CL = new THREE.Vector2(-1.04 * S, -S);
const CR = new THREE.Vector2(1.04 * S, -S);
const LIFT = 0.25;
// 로고 전체의 크기(조각 반쪽과 꼭짓점 빛까지 포함)
const SHAPE_TOP = S + LIFT + 0.32;
const SHAPE_BOTTOM = -S - RR - 0.24 + LIFT;
const SHAPE_H = SHAPE_TOP - SHAPE_BOTTOM;
const SHAPE_CY = (SHAPE_TOP + SHAPE_BOTTOM) / 2;
const SHAPE_W = 2 * (1.04 * S + RR + 0.24);

// 로고(두 고리와 두 선, 꼭짓점) 위의 점들. 순서: 왼쪽 고리 → 왼쪽 선 → 꼭짓점 → 오른쪽 선 → 오른쪽 고리
function logoPoints() {
  const pts = [];
  const ring = (c, start) => {
    for (let k = 0; k < 7; k++) {
      const a = start + (k / 7) * Math.PI * 2;
      pts.push(new THREE.Vector2(c.x + Math.cos(a) * RR, c.y + Math.sin(a) * RR));
    }
  };
  const line = (from, to, flip) => {
    const dir = to.clone().sub(from).normalize();
    const p0 = from.clone().addScaledVector(dir, RR + 0.5);
    const p1 = to.clone().addScaledVector(dir, -0.55);
    const list = [];
    for (let k = 0; k < 10; k++) list.push(p0.clone().lerp(p1, k / 9));
    pts.push(...(flip ? list.reverse() : list));
  };
  ring(CL, Math.PI * 0.25);
  line(CL, A, false);
  pts.push(A.clone());
  line(CR, A, true);
  ring(CR, Math.PI * 0.75);
  return pts.map((p) => new THREE.Vector3(p.x, p.y + LIFT, 0));
}

// 조각이 다 맞춰졌을 때 뒤에 은은하게 그려지는 로고 윤곽
function logoTrace() {
  const segs = [];
  const circle = (c) => {
    for (let k = 0; k < 64; k++) {
      const a0 = (k / 64) * Math.PI * 2;
      const a1 = ((k + 1) / 64) * Math.PI * 2;
      segs.push(c.x + Math.cos(a0) * RR, c.y + Math.sin(a0) * RR + LIFT, 0, c.x + Math.cos(a1) * RR, c.y + Math.sin(a1) * RR + LIFT, 0);
    }
  };
  const bar = (from) => {
    const dir = A.clone().sub(from).normalize();
    const p0 = from.clone().addScaledVector(dir, RR);
    const p1 = A.clone().addScaledVector(dir, -0.3);
    segs.push(p0.x, p0.y + LIFT, 0, p1.x, p1.y + LIFT, 0);
  };
  circle(CL);
  circle(CR);
  bar(CL);
  bar(CR);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3));
  const mat = new THREE.LineBasicMaterial({
    color: new THREE.Color('#ffc86b'),
    blending: THREE.AdditiveBlending,
    depthTest: false,
    depthWrite: false,
  });
  const lines = new THREE.LineSegments(geo, mat);
  lines.renderOrder = -1; // 조각보다 먼저 그려 조각 뒤에 깔립니다.
  lines.frustumCulled = false;
  return lines;
}

function iconTexture(id) {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  g.strokeStyle = '#ffffff';
  drawIcon(g, id, 18, 18, 92, 1.8);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// 조각 옆에 뜨는 설명 카드(글자가 아이콘 위에 겹치지 않도록 로고 바깥쪽에 띄웁니다)
function makeTip() {
  const el = document.createElement('div');
  el.className = 'piece-tip';
  el.setAttribute('aria-hidden', 'true');
  el.innerHTML = '<em></em><b></b><p></p><small></small>';
  document.body.appendChild(el);
  return el;
}

export function createPieces({ scene, featured, reduced }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);
  const list = SERVICES.filter((s) => !featured.includes(s.id));
  const targets = logoPoints();
  const R = rng(19);
  const tileGeo = new RoundedBoxGeometry(0.4, 0.4, 0.07, 3, 0.08);
  const tileMat = new THREE.MeshPhysicalMaterial({
    color: '#171a23',
    metalness: 0.45,
    roughness: 0.32,
    clearcoat: 1,
    clearcoatRoughness: 0.12,
    envMapIntensity: 1.1,
  });
  const faceGeo = new THREE.PlaneGeometry(0.31, 0.31);
  const tiles = list.map((s, i) => {
    const cat = CATEGORIES.find((c) => c.id === s.cat);
    const holder = new THREE.Group();
    const box = new THREE.Mesh(tileGeo, tileMat);
    const hue = new THREE.Color(cat.hue);
    const face = new THREE.Mesh(
      faceGeo,
      new THREE.MeshBasicMaterial({ map: iconTexture(s.id), color: hue.clone(), transparent: true, depthWrite: false })
    );
    face.position.z = 0.04;
    holder.add(box, face);
    group.add(holder);
    box.userData.index = i;
    const L = targets[i] || new THREE.Vector3();
    return {
      s,
      cat,
      hue,
      holder,
      box,
      face,
      L,
      side: L.x < -0.3 ? 'left' : L.x > 0.3 ? 'right' : 'top',
      depth: lerp(-0.55, 0.32, R()), // 카메라 쪽으로 얼마나 당겨 놓을지(시선 거리의 비율)
      ph: R() * Math.PI * 2,
      hot: 0,
    };
  });
  const trace = logoTrace();
  group.add(trace);
  const apexGlow = glowSprite('#ffc86b', 2.2, 0);
  group.add(apexGlow);
  // 조각이 다 맞춰지면 첫 화면 로고처럼 세 점(두 고리의 가운데와 꼭짓점)에 빛 구슬이 켜집니다.
  const beadGeo = new THREE.SphereGeometry(0.15, 32, 24);
  const beads = [CL, CR, A].map((c, i) => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffd9a8'), transparent: true, opacity: 0 });
    const core = new THREE.Mesh(beadGeo, mat);
    const halo = glowSprite('#ffc86b', 1.6, 0);
    const pos = new THREE.Vector3(c.x, c.y + LIFT, i === 2 ? -0.35 : 0);
    core.position.copy(pos);
    halo.position.copy(pos);
    core.visible = i < 2;
    group.add(core, halo);
    return { core, halo, mat };
  });
  const tip = makeTip();
  let tipFor = -1;
  const bar = document.querySelector('.top .bar');
  const panel = document.querySelector('#pieces .panel');
  let fitTop = 0;
  let fitBottom = 0;

  const eye = new THREE.Vector3();
  const tmp = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const raycaster = new THREE.Raycaster();
  let hover = -1;
  let picked = -1;
  let align = 0;

  function hit(ray) {
    if (!group.visible || align < 0.85) return -1;
    raycaster.ray.copy(ray);
    const h = raycaster.intersectObjects(tiles.map((t) => t.box), false)[0];
    return h ? h.object.userData.index : -1;
  }
  function open(i) {
    window.open(tiles[i].s.url, '_blank', 'noopener');
  }
  function fillTip(i) {
    if (tipFor === i) return;
    tipFor = i;
    const t = tiles[i];
    tip.style.setProperty('--hue', t.cat.hue);
    tip.querySelector('em').textContent = t.cat.name;
    tip.querySelector('b').textContent = t.s.name;
    tip.querySelector('p').textContent = t.s.desc;
    tip.querySelector('small').textContent = touch ? '한 번 더 누르면 열립니다 ↗' : '누르면 새 탭에서 열립니다 ↗';
  }

  return {
    id: 'pieces',
    group,
    camera: { pos: [0, 0, 12], target: [0, 0, 0], center: true, offY: 0, offYP: 0, fitW: 7.6, fitWP: 7.2, fitH: 7.6 },
    hoverable(screen, project, ray) {
      hover = hit(ray);
      return hover >= 0;
    },
    pointerTap(screen, project, ray) {
      const i = hit(ray);
      if (i < 0) {
        picked = -1;
        return false;
      }
      // 마우스는 바로 열고, 손가락은 첫 번째 누름에 설명을, 두 번째 누름에 엽니다.
      if (!touch || picked === i) open(i);
      picked = i;
      return true;
    },
    update({ p, t, dt, camera, shift, viewH, width, height }) {
      const sh = shift.pieces;
      group.visible = Math.abs(sh) < 1.05;
      if (!group.visible) {
        tip.classList.remove('on');
        hover = picked = -1;
        return;
      }
      // 머리말 아래와 글 위 사이의 빈 공간을 재서, 로고가 그 한가운데에 들어가도록 크기와 높이를 맞춥니다.
      const top = bar.getBoundingClientRect().bottom + 18;
      const panelTop = panel.getBoundingClientRect().top - sh * height - 22;
      fitTop += (top - fitTop) * (fitTop ? damp(8, dt) : 1);
      fitBottom += (panelTop - fitBottom) * (fitBottom ? damp(8, dt) : 1);
      const wpp = viewH / height; // 화면 1픽셀이 로고 평면에서 차지하는 길이
      const avail = Math.max(120, fitBottom - fitTop);
      const s = Math.min(1.2, (avail * wpp) / SHAPE_H, ((width - 24) * wpp) / SHAPE_W);
      const yc = (fitTop + fitBottom) / 2;
      group.scale.setScalar(s);
      group.position.y = (height / 2 - yc) * wpp - SHAPE_CY * s - sh * viewH;
      group.updateMatrixWorld();
      // 스크롤이 내려가는 만큼 시점이 제자리로 돌아오며 조각이 맞춰집니다.
      const target = easeIO((p.pieces - 0.04) / 0.5);
      align += (target - align) * damp(reduced ? 20 : 6, dt);
      const off = 1 - align;
      euler.set(off * 0.55, off * 1.75, off * 0.22);
      q.setFromEuler(euler);
      eye.copy(camera.position);
      group.worldToLocal(eye);
      const lock = clamp((align - 0.93) / 0.07);
      tiles.forEach((tile, i) => {
        // 정면에서 보면 로고 위 점과 겹치는 자리: L + (눈 - L) × 깊이
        tmp.subVectors(eye, tile.L).multiplyScalar(tile.depth).add(tile.L);
        tmp.applyQuaternion(q);
        tmp.x += Math.sin(t * 0.5 + tile.ph) * 0.18 * off;
        tmp.y += Math.cos(t * 0.4 + tile.ph) * 0.18 * off;
        tile.holder.position.copy(tmp);
        tile.holder.quaternion.copy(camera.quaternion);
        tile.hot += ((i === hover || i === picked ? 1 : 0) - tile.hot) * damp(12, dt);
        // 가까운 조각은 작게 해서, 맞춰졌을 때 모두 같은 크기로 보이게 합니다.
        tile.holder.scale.setScalar((1 - tile.depth) * (1 + tile.hot * 0.3));
        tile.face.material.color.copy(tile.hue).multiplyScalar(0.85 + lock * 0.5 + tile.hot * 0.9);
      });
      trace.material.color.set('#ffc86b').multiplyScalar(0.32 * lock);
      beads.forEach((b, i) => {
        const k = clamp((lock - i * 0.12) / 0.6);
        b.mat.opacity = k;
        b.core.scale.setScalar(0.6 + 0.4 * k);
        b.mat.color.set('#ffc98a').multiplyScalar(0.62 + 0.2 * k);
        b.halo.material.opacity = k * 0.16;
      });
      trace.visible = lock > 0.001;
      const apex = tiles[17];
      if (apex) {
        apexGlow.position.copy(apex.holder.position);
        apexGlow.material.opacity = lock * 0.22;
        apexGlow.scale.setScalar(1.3 * (1 - apex.depth));
      }

      // 설명 카드: 조각의 로고 바깥쪽에 띄웁니다.
      const shown = hover >= 0 ? hover : picked;
      if (shown >= 0 && Math.abs(sh) < 0.4) {
        fillTip(shown);
        const tile = tiles[shown];
        tmp.copy(tile.holder.position);
        group.localToWorld(tmp);
        tmp.project(camera);
        const x = (tmp.x + 1) * 0.5 * width;
        const y = (1 - tmp.y) * 0.5 * height;
        const gap = 34;
        const w = tip.offsetWidth;
        const h = tip.offsetHeight;
        let tx = tile.side === 'left' ? x - gap - w : tile.side === 'right' ? x + gap : x - w / 2;
        let ty = tile.side === 'top' ? y - gap - h : y - h / 2;
        // 좁은 화면에서 옆에 자리가 없으면 위나 아래로 옮깁니다.
        if (tx < 8 || tx + w > width - 8) {
          tx = clamp(x - w / 2, 8, width - 8 - w);
          ty = y > height * 0.4 ? y - gap - h : y + gap;
        }
        // 위쪽 머리글에 가리면 옆으로, 옆에도 자리가 없으면 조각 아래로 내립니다.
        const minY = bar.getBoundingClientRect().bottom + 10;
        if (ty < minY) {
          if (x + gap + w < width - 8) (tx = x + gap), (ty = y - h / 2);
          else if (x - gap - w > 8) (tx = x - gap - w), (ty = y - h / 2);
          else ty = y + gap;
          ty = Math.max(ty, minY);
        }
        ty = Math.min(ty, height - h - 8);
        tip.style.transform = `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px)`;
        tip.classList.add('on');
      } else tip.classList.remove('on');
    },
  };
}
