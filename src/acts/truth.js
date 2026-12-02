import * as THREE from 'three';
import { glowSprite, ring, damp } from '../util.js';

const Z = new THREE.Vector3(0, 0, 1);
const spin = new THREE.Quaternion();

// "진짜 위치"에 있는 별. 첫 화면, 개념, 교차 검증, 마지막 화면에서 같은 자리를 지킵니다.
export function createTruth() {
  const group = new THREE.Group();
  const halo = glowSprite('#ffc86b', 3.2, 0.55);
  const core = glowSprite('#fff6e0', 0.9, 1);
  const reticle = new THREE.Group();
  const r1 = ring(0.78, 0.8, '#ffc86b', 0.55);
  reticle.add(r1);
  for (let i = 0; i < 4; i++) {
    const tick = new THREE.Mesh(
      new THREE.PlaneGeometry(0.02, 0.22),
      new THREE.MeshBasicMaterial({ color: '#ffc86b', transparent: true, opacity: 0.8, depthWrite: false })
    );
    const a = (i * Math.PI) / 2;
    tick.position.set(Math.cos(a) * 1.0, Math.sin(a) * 1.0, 0);
    tick.rotation.z = a + Math.PI / 2;
    reticle.add(tick);
  }
  group.add(halo, core, reticle);

  const mats = [halo.material, core.material, r1.material, ...reticle.children.slice(1).map((t) => t.material)];
  const base = mats.map((m) => m.opacity);
  let scale = 1;
  let boost = 0;

  return {
    group,
    update({ w, p, t, dt, camera }) {
      const vis = Math.min(1, w.hero + w.concept + w.chat + w.cta);
      // 구간마다 크기와 조준선 강도가 다릅니다.
      const target =
        (w.hero * 1 + w.concept * 0.75 + w.chat * (0.7 + 0.5 * Math.max(0, (p.chat - 0.72) / 0.28)) + w.cta * 1.5) /
        Math.max(1e-3, w.hero + w.concept + w.chat + w.cta);
      scale += (target - scale) * damp(4, dt);
      const reticleAmt = Math.min(1, w.hero + w.concept + w.cta);
      boost *= 1 - damp(3, dt);
      group.scale.setScalar(scale * (1 + boost * 0.3));
      halo.scale.setScalar(3.2 + Math.sin(t * 1.6) * 0.18);
      spin.setFromAxisAngle(Z, t * 0.15);
      reticle.quaternion.copy(camera.quaternion).multiply(spin);
      mats.forEach((m, i) => {
        const isReticle = i >= 2;
        m.opacity = base[i] * vis * (isReticle ? reticleAmt : 1);
      });
      group.visible = vis > 0.003;
    },
    pulse() {
      boost = 1;
    },
  };
}
