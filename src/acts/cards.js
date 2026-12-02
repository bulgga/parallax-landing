import * as THREE from 'three';
import * as CANNON from 'cannon-es';
import { SERVICES, CATEGORIES } from '../services.js';
import { rng, clamp } from '../util.js';

const FLOOR_Y = -1.6;
const HW = 3.2; // 상자 안쪽 너비의 절반
const HD = 1.3; // 상자 안쪽 깊이의 절반
const CW = 0.84;
const CH = 1.16;
const CT = 0.05;

function cardCanvas(draw) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 354;
  const g = c.getContext('2d');
  draw(g, c.width, c.height);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function roundRect(g, x, y, w, h, r) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

const FONT = '"Pretendard Variable", Pretendard, system-ui, sans-serif';

function frontTexture(s, i) {
  const cat = CATEGORIES.find((c) => c.id === s.cat);
  return cardCanvas((g, w, h) => {
    const grd = g.createLinearGradient(0, 0, w, h);
    grd.addColorStop(0, '#262b3a');
    grd.addColorStop(1, '#12141c');
    g.fillStyle = grd;
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,200,107,0.55)';
    g.lineWidth = 2;
    roundRect(g, 10, 10, w - 20, h - 20, 14);
    g.stroke();
    g.fillStyle = 'rgba(233,236,242,0.6)';
    g.font = `600 17px ${FONT}`;
    g.textBaseline = 'top';
    g.fillText(String(i + 1).padStart(2, '0') + ' / 38', 26, 28);
    g.textAlign = 'right';
    g.fillText(cat.en.toUpperCase(), w - 26, 28);
    // 별
    const cx = w / 2;
    const cy = 128;
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, 60);
    glow.addColorStop(0, 'rgba(255,214,140,0.95)');
    glow.addColorStop(0.18, 'rgba(255,200,107,0.45)');
    glow.addColorStop(1, 'rgba(255,200,107,0)');
    g.fillStyle = glow;
    g.fillRect(cx - 60, cy - 60, 120, 120);
    g.strokeStyle = 'rgba(255,200,107,0.6)';
    g.lineWidth = 1.5;
    g.beginPath();
    g.arc(cx, cy, 30, 0, Math.PI * 2);
    g.stroke();
    // 이름
    g.textAlign = 'center';
    g.fillStyle = '#f3f5f9';
    let size = 34;
    g.font = `700 ${size}px ${FONT}`;
    while (g.measureText(s.name).width > w - 44 && size > 18) {
      size -= 1;
      g.font = `700 ${size}px ${FONT}`;
    }
    g.fillText(s.name, cx, 214);
    g.fillStyle = 'rgba(255,200,107,0.9)';
    g.font = `600 18px ${FONT}`;
    g.fillText(cat.name, cx, 262);
    g.fillStyle = 'rgba(233,236,242,0.45)';
    g.font = `500 14px ${FONT}`;
    g.fillText(s.url.replace('https://', ''), cx, 300);
  });
}

function backTexture() {
  return cardCanvas((g, w, h) => {
    g.fillStyle = '#0e1016';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,200,107,0.5)';
    g.lineWidth = 2;
    roundRect(g, 10, 10, w - 20, h - 20, 14);
    g.stroke();
    const cx = w / 2;
    const cy = h / 2;
    for (let k = 1; k <= 4; k++) {
      g.strokeStyle = `rgba(255,200,107,${0.5 - k * 0.09})`;
      g.beginPath();
      g.arc(cx, cy, k * 24, 0, Math.PI * 2);
      g.stroke();
    }
    g.strokeStyle = 'rgba(233,236,242,0.35)';
    g.beginPath();
    g.moveTo(cx - 90, cy + 90);
    g.lineTo(cx, cy);
    g.lineTo(cx + 90, cy + 90);
    g.stroke();
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, 26);
    glow.addColorStop(0, 'rgba(255,230,180,1)');
    glow.addColorStop(1, 'rgba(255,200,107,0)');
    g.fillStyle = glow;
    g.fillRect(cx - 26, cy - 26, 52, 52);
  });
}

function floorTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 416;
  const g = c.getContext('2d');
  g.strokeStyle = 'rgba(139,147,167,0.35)';
  g.lineWidth = 2;
  for (let x = 0; x <= 1024; x += 64) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, 416);
    g.stroke();
  }
  for (let y = 0; y <= 416; y += 64) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(1024, y);
    g.stroke();
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,200,107,0.75)';
  g.font = `800 88px ${FONT}`;
  g.fillText('ONE ACCOUNT', 512, 180);
  g.fillStyle = 'rgba(233,236,242,0.55)';
  g.font = `600 34px ${FONT}`;
  g.fillText('계정 하나 · 요금제 하나 · 크레딧 지갑 하나', 512, 270);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 마무리: 38장의 서비스 카드가 "계정 하나" 상자로 쏟아지고, 손으로 밀고 튕길 수 있습니다.
export function createCards({ onCard }) {
  const group = new THREE.Group();
  const hemi = new THREE.HemisphereLight('#dfe6ff', '#1a1d28', 2.2);
  const sun = new THREE.DirectionalLight('#fff2dd', 3.2);
  sun.position.set(3, 7, 6);
  group.add(hemi, sun);

  const floorMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.9, depthWrite: false });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2, HD * 2), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = FLOOR_Y + 0.001;
  group.add(floor);
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(HW * 2, 0.9, HD * 2)),
    new THREE.LineBasicMaterial({ color: '#ffc86b', transparent: true, opacity: 0.55 })
  );
  edges.position.y = FLOOR_Y + 0.45;
  group.add(edges);

  // 물리 세계
  const world = new CANNON.World({ gravity: new CANNON.Vec3(0, -14, 0) });
  world.allowSleep = true;
  world.solver.iterations = 10;
  world.defaultContactMaterial.friction = 0.35;
  world.defaultContactMaterial.restitution = 0.18;
  const wall = (normalAxis, angle, pos) => {
    const b = new CANNON.Body({ mass: 0, shape: new CANNON.Plane() });
    b.quaternion.setFromAxisAngle(normalAxis, angle);
    b.position.set(...pos);
    world.addBody(b);
  };
  wall(new CANNON.Vec3(1, 0, 0), -Math.PI / 2, [0, FLOOR_Y, 0]); // 바닥
  wall(new CANNON.Vec3(1, 0, 0), Math.PI / 2, [0, 9, 0]); // 천장
  wall(new CANNON.Vec3(0, 1, 0), Math.PI / 2, [-HW, 0, 0]); // 왼쪽
  wall(new CANNON.Vec3(0, 1, 0), -Math.PI / 2, [HW, 0, 0]); // 오른쪽
  wall(new CANNON.Vec3(0, 1, 0), 0, [0, 0, -HD]); // 뒤
  wall(new CANNON.Vec3(0, 1, 0), Math.PI, [0, 0, HD]); // 앞

  const pusher = new CANNON.Body({ mass: 0, type: CANNON.Body.KINEMATIC, shape: new CANNON.Sphere(0.5) });
  pusher.position.set(0, -30, 0);
  world.addBody(pusher);

  const geo = new THREE.BoxGeometry(CW, CH, CT);
  const sideMat = new THREE.MeshStandardMaterial({ color: '#2a2e3a', roughness: 0.6 });
  let backMat = null;
  const cards = SERVICES.map((s, i) => {
    const body = new CANNON.Body({
      mass: 0.2,
      shape: new CANNON.Box(new CANNON.Vec3(CW / 2, CH / 2, CT / 2)),
      linearDamping: 0.05,
      angularDamping: 0.08,
      sleepSpeedLimit: 0.15,
    });
    const mesh = new THREE.Mesh(geo, sideMat);
    mesh.visible = false;
    mesh.userData.index = i;
    group.add(mesh);
    return { s, i, body, mesh, inWorld: false, spawnAt: Infinity };
  });

  let texturesReady = false;
  function buildTextures() {
    if (texturesReady) return;
    texturesReady = true;
    backMat = new THREE.MeshStandardMaterial({ map: backTexture(), roughness: 0.45, metalness: 0.15 });
    floorMat.map = floorTexture();
    floorMat.needsUpdate = true;
    cards.forEach((c) => {
      const front = new THREE.MeshStandardMaterial({ map: frontTexture(c.s, c.i), roughness: 0.45, metalness: 0.1 });
      c.mesh.material = [sideMat, sideMat, sideMat, sideMat, front, backMat];
    });
  }

  const r = rng(99);
  let clock = 0;
  let poured = false;
  function pour() {
    poured = true;
    const order = cards.map((c) => c).sort(() => r() - 0.5);
    order.forEach((c, k) => {
      if (c.inWorld) world.removeBody(c.body);
      c.inWorld = false;
      c.mesh.visible = false;
      c.spawnAt = clock + 0.15 + k * 0.055;
    });
  }
  function spawn(c) {
    const b = c.body;
    b.position.set((r() - 0.5) * (HW * 2 - 1.2), 4.5 + r() * 2.5, (r() - 0.5) * (HD * 2 - 0.9));
    b.quaternion.setFromEuler(r() * Math.PI * 2, r() * Math.PI * 2, r() * Math.PI * 2);
    b.velocity.set((r() - 0.5) * 2, -2 - r() * 3, (r() - 0.5) * 1);
    b.angularVelocity.set((r() - 0.5) * 8, (r() - 0.5) * 8, (r() - 0.5) * 8);
    b.wakeUp();
    world.addBody(b);
    c.inWorld = true;
    c.mesh.visible = true;
  }

  function burst(at, strength = 1) {
    const v = new CANNON.Vec3();
    for (const c of cards) {
      if (!c.inWorld) continue;
      const dx = c.body.position.x - at.x;
      const dz = c.body.position.z - at.z;
      const d = Math.hypot(dx, dz);
      if (d > 2.4) continue;
      const f = (1 - d / 2.4) * strength;
      v.set((dx / (d + 0.3)) * 2.2 * f, (5 + r() * 3) * f, (dz / (d + 0.3)) * 1.2 * f);
      c.body.wakeUp();
      c.body.velocity.vadd(v, c.body.velocity);
      c.body.angularVelocity.set((r() - 0.5) * 14 * f, (r() - 0.5) * 14 * f, (r() - 0.5) * 14 * f);
    }
  }

  const floorPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(FLOOR_Y + 0.35));
  const hit = new THREE.Vector3();
  const raycaster = new THREE.Raycaster();
  const pushTarget = new THREE.Vector3(0, -30, 0);
  let pushing = false;
  let wasPushing = false;
  let weight = 0;

  function aim(ray) {
    if (!ray.intersectPlane(floorPlane, hit)) return false;
    hit.x = clamp(hit.x, -HW - 0.6, HW + 0.6);
    hit.z = clamp(hit.z, -HD - 0.6, HD + 0.6);
    return true;
  }

  return {
    id: 'cards',
    group,
    camera: { pos: [0, 4.4, 6.6], target: [0, -1.3, 0], offX: -0.2, offY: 0.06, fitW: 7.2, fitWP: 7.0 },
    pour,
    prepare: buildTextures,
    update({ w, p, dt }) {
      weight = w.cards;
      group.visible = w.cards > 0.003;
      floorMat.opacity = 0.9 * w.cards;
      edges.material.opacity = 0.55 * w.cards;
      if (w.cards > 0.05 && !texturesReady) buildTextures();
      if (!poured && w.cards > 0.55 && p.cards > 0.04) pour();
      if (w.cards < 0.02) return;
      clock += dt;
      for (const c of cards) if (!c.inWorld && clock >= c.spawnAt) spawn(c);

      const step = Math.min(dt, 1 / 30);
      if (!pushing) {
        pusher.position.set(0, -30, 0);
        pusher.velocity.set(0, 0, 0);
      } else if (!wasPushing) {
        pusher.position.set(pushTarget.x, pushTarget.y, pushTarget.z);
        pusher.velocity.set(0, 0, 0);
      } else if (step > 0) {
        // 손이 빨리 움직여도 카드가 날아가지 않도록 속도를 제한합니다.
        const vx = clamp((pushTarget.x - pusher.position.x) / step, -14, 14);
        const vz = clamp((pushTarget.z - pusher.position.z) / step, -14, 14);
        pusher.velocity.set(vx, 0, vz);
        pusher.position.y = pushTarget.y;
      }
      wasPushing = pushing;
      world.step(1 / 60, step, 4);
      for (const c of cards) {
        if (!c.inWorld) continue;
        c.mesh.position.copy(c.body.position);
        c.mesh.quaternion.copy(c.body.quaternion);
        // 상자 밖으로 튕겨 나가면 다시 위에서 떨어뜨립니다.
        if (c.body.position.y < FLOOR_Y - 2 || Math.abs(c.body.position.x) > HW + 2) {
          world.removeBody(c.body);
          spawn(c);
        }
      }
    },
    hoverable(screen, project, ray, isMouse) {
      if (weight < 0.6 || !isMouse) {
        pushing = false;
        return false;
      }
      if (aim(ray)) {
        pushing = true;
        pushTarget.copy(hit);
      }
      raycaster.ray.copy(ray);
      return raycaster.intersectObjects(cards.filter((c) => c.mesh.visible).map((c) => c.mesh), false).length > 0;
    },
    pointerLeave() {
      pushing = false;
    },
    pointerTap(screen, project, ray) {
      if (weight < 0.6) return false;
      raycaster.ray.copy(ray);
      const hits = raycaster.intersectObjects(cards.filter((c) => c.mesh.visible).map((c) => c.mesh), false);
      if (hits.length) {
        const c = cards[hits[0].object.userData.index];
        burst(c.body.position, 0.9);
        onCard(c.s);
        return true;
      }
      if (aim(ray) && Math.abs(hit.x) < HW + 0.5 && Math.abs(hit.z) < HD + 0.5) {
        burst(hit, 1);
        return true;
      }
      return false;
    },
  };
}
