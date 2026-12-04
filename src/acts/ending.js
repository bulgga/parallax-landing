import * as THREE from 'three';
import { glowSprite, clamp } from '../util.js';

const easeIO = (t) => {
  t = clamp(t);
  return t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
};
const ramp01 = (v, a, b) => clamp((v - a) / (b - a));

// 끝맺음: 카드를 골랐다면, 스크롤을 내리는 만큼 카드 앞면 표시의 세 점이 빛 구슬로 떨어져 나와
// 마지막 화면 로고의 꼭짓점 구슬과 두 고리 자리로 날아갑니다. 닿는 순간 그 자리가 하나씩 켜집니다
// (고리는 빛 구슬이 고리 구멍 속으로 작아지며 들어갑니다).
// 처음 본 로고로 돌아와 이야기가 닫힙니다. 스크롤을 되돌리면 구슬도 카드로 돌아갑니다.
export function createEnding({ scene, pack, logo, reduced }) {
  const geo = new THREE.SphereGeometry(1, 32, 20);
  const orbs = [0, 1, 2].map(() => {
    const mat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(1.1), transparent: true, opacity: 0 });
    const core = new THREE.Mesh(geo, mat);
    const halo = glowSprite('#ffffff', 1, 0);
    halo.material.depthTest = false;
    halo.renderOrder = 20;
    core.renderOrder = 21;
    core.visible = false;
    scene.add(core, halo);
    return { core, halo, mat, from: new THREE.Vector3(), to: new THREE.Vector3(), pos: new THREE.Vector3() };
  });
  const from = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const mid = new THREE.Vector3();
  // 세 구슬은 로고 모양을 유지한 채 함께 내려오며 점점 커집니다. 앞으로 살짝 부풀었다 들어갑니다.
  const bend = new THREE.Vector3(0, 0, 0.8);

  return {
    update({ shift }) {
      const r0 = pack.markPoints(from);
      // 카드를 고르지 않았으면 마지막 로고는 원래대로 켜져 있습니다.
      if (r0 == null) {
        orbs.forEach((o) => {
          o.core.visible = false;
          o.halo.material.opacity = 0;
        });
        logo.endLit.fill(1);
        return;
      }
      // 마지막 화면이 아래에서 올라오는 정도(0: 아직 아래, 1: 제자리)
      const k = clamp(1 - shift.cta);
      orbs.forEach((o, i) => {
        // 꼭짓점이 아주 조금 먼저 떠납니다.
        const p = easeIO(ramp01(k, 0.12 + i * 0.02, 0.9 + i * 0.02));
        const r1 = logo.beadWorld(i, o.to);
        o.from.copy(from[i]);
        mid.copy(o.from).lerp(o.to, p);
        mid.addScaledVector(bend, Math.sin(p * Math.PI) * (reduced ? 0.3 : 1));
        o.pos.copy(mid);
        const rad = THREE.MathUtils.lerp(r0, r1 * 0.55, p);
        // 떠날 때 서서히 나타나고, 로고 구슬에 닿기 직전에 사라지며 그 구슬이 켜집니다.
        const show = ramp01(p, 0, 0.06) * (1 - ramp01(p, 0.9, 1));
        o.core.visible = show > 0.001;
        o.core.position.copy(o.pos);
        o.core.scale.setScalar(Math.max(1e-4, rad));
        o.mat.opacity = show;
        o.halo.position.copy(o.pos);
        o.halo.scale.setScalar(rad * 9);
        o.halo.material.opacity = show * 0.3;
        logo.endLit[i] = ramp01(p, 0.88, 1);
      });
    },
  };
}
