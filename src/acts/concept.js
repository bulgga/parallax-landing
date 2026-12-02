import * as THREE from 'three';
import { glowSprite, ring, beam, setBeam, makeLabel, ramp, damp, clamp, lerp } from '../util.js';

const STAR = new THREE.Vector3(0, 0, 0);
const OBS_Y = -1.8;
const OBS_Z = 4;
const FAR_Z = -7;

// 시차의 원리: 관측점 두 곳에서 뻗은 시선이 진짜 별에서 만납니다.
export function createConcept() {
  const group = new THREE.Group();

  // 배경 성도(점 격자)
  const pts = [];
  for (let x = -16; x <= 16; x += 1) for (let y = -10; y <= 10; y += 1) pts.push(x, y, FAR_Z);
  const gridGeo = new THREE.BufferGeometry();
  gridGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  const grid = new THREE.Points(
    gridGeo,
    new THREE.PointsMaterial({ color: '#8b93a7', size: 0.06, transparent: true, opacity: 0.7, depthWrite: false })
  );
  group.add(grid);

  const tri = new THREE.Mesh(
    new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3)),
    new THREE.MeshBasicMaterial({ color: '#ffc86b', transparent: true, opacity: 0, side: THREE.DoubleSide, depthWrite: false })
  );
  tri.frustumCulled = false;
  group.add(tri);

  const observers = ['A', 'B'].map((name, i) => {
    const o = new THREE.Group();
    const dot = glowSprite('#ffffff', 0.9, 1);
    const halo = ring(0.26, 0.29, '#ffffff', 0.8);
    o.add(dot, halo);
    const near = beam(0.014, '#ffffff', 0.9);
    const farLine = new THREE.Line(
      new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3)),
      new THREE.LineDashedMaterial({ color: '#ffffff', dashSize: 0.25, gapSize: 0.18, transparent: true, opacity: 0.5, depthWrite: false })
    );
    farLine.frustumCulled = false;
    const mark = ring(0.32, 0.36, '#ffffff', 0.9);
    const markDot = glowSprite('#ffffff', 0.7, 0.9);
    const markGroup = new THREE.Group();
    markGroup.add(mark, markDot);
    group.add(o, near, farLine, markGroup);
    const base = i === 0 ? -2.6 : 2.6;
    return {
      name,
      o,
      halo,
      near,
      farLine,
      markGroup,
      base,
      x: base,
      grabbed: false,
      lastTouch: -10,
      label: makeLabel('모델 ' + name, 'obs'),
      markLabel: makeLabel(name + '에서 보이는 자리', 'mark'),
      mats: [dot.material, halo.material, near.material, farLine.material, mark.material, markDot.material],
    };
  });
  observers.forEach((ob) => ob.mats.forEach((m) => (m.userData.base = m.opacity)));
  const truthLabel = makeLabel('진짜 위치', 'truth');

  const P = new THREE.Vector3();
  const O = new THREE.Vector3();
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), -OBS_Z);
  const hit = new THREE.Vector3();
  let active = null;
  let weight = 0;

  return {
    id: 'concept',
    group,
    camera: { pos: [0, 0.4, 13], target: [0, -0.6, 0], offX: -0.2, offY: 0.16 },
    update({ w, p, t, dt, camera }) {
      weight = w.concept;
      const v = w.concept;
      group.visible = v > 0.003;
      const pr = p.concept;
      grid.material.opacity = 0.7 * v;
      const show = [ramp(pr, 0.02, 0.16), ramp(pr, 0.34, 0.46)];
      const meet = ramp(pr, 0.68, 0.8);

      observers.forEach((ob, i) => {
        // 손을 떼고 3초가 지나면 천천히 좌우로 흔들려 시차를 계속 보여 줍니다.
        if (!ob.grabbed && t - ob.lastTouch > 3) {
          const sway = ob.base + Math.sin(t * 0.55 + i * 2.1) * 0.9;
          ob.x += (sway - ob.x) * damp(1.2, dt);
        }
        O.set(ob.x, OBS_Y, OBS_Z);
        ob.o.position.copy(O);
        ob.o.quaternion.copy(camera.quaternion);
        const k = (FAR_Z - O.z) / (STAR.z - O.z);
        P.copy(O).lerp(STAR, k);
        setBeam(ob.near, O, STAR, show[i]);
        const arr = ob.farLine.geometry.attributes.position.array;
        arr.set([STAR.x, STAR.y, STAR.z, lerp(STAR.x, P.x, show[i]), lerp(STAR.y, P.y, show[i]), P.z]);
        ob.farLine.geometry.attributes.position.needsUpdate = true;
        ob.farLine.computeLineDistances();
        ob.markGroup.position.copy(P);
        ob.markGroup.quaternion.copy(camera.quaternion);
        ob.halo.scale.setScalar(ob.grabbed ? 1.4 : 1 + Math.sin(t * 3 + i) * 0.06);
        const a = v * show[i];
        ob.mats.forEach((m, j) => (m.opacity = m.userData.base * a * (j >= 3 ? 1 - meet * 0.5 : 1)));
        ob.o.visible = ob.near.visible = ob.farLine.visible = ob.markGroup.visible = a > 0.003;
        ob.label.pos.copy(O).add(new THREE.Vector3(0, -0.55, 0));
        ob.label.alpha = a;
        ob.markLabel.pos.copy(P).add(new THREE.Vector3(0, 0.7, 0));
        ob.markLabel.alpha = a * (1 - meet);
      });

      const arr = tri.geometry.attributes.position.array;
      arr.set([observers[0].x, OBS_Y, OBS_Z, observers[1].x, OBS_Y, OBS_Z, STAR.x, STAR.y, STAR.z]);
      tri.geometry.attributes.position.needsUpdate = true;
      tri.material.opacity = 0.1 * meet * v;
      truthLabel.pos.set(0, 1.25, 0);
      truthLabel.alpha = v * meet;
    },
    pointerDown(screen, ray, project) {
      if (weight < 0.6) return false;
      let best = null;
      let bestD = 56;
      for (const ob of observers) {
        const s = project(ob.o.position);
        const d = Math.hypot(s.x - screen.x, s.y - screen.y);
        if (d < bestD) (bestD = d), (best = ob);
      }
      if (!best) return false;
      active = best;
      best.grabbed = true;
      return true;
    },
    pointerMove(screen, ray, t) {
      if (!active) return;
      if (ray.intersectPlane(plane, hit)) active.x = clamp(hit.x, -5, 5);
      active.lastTouch = t;
    },
    pointerUp(t) {
      if (!active) return;
      active.grabbed = false;
      active.lastTouch = t;
      active = null;
    },
    hoverable(screen, project) {
      if (weight < 0.6) return false;
      return observers.some((ob) => {
        const s = project(ob.o.position);
        return Math.hypot(s.x - screen.x, s.y - screen.y) < 56;
      });
    },
  };
}
