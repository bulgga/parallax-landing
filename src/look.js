import * as THREE from 'three';

// 어두운 촬영 스튜디오를 흉내 낸 환경맵. 크롬과 유리가 비추는 것은 대부분 어둠이고,
// 가늘고 긴 조명 몇 개만 또렷한 반사광으로 맺힙니다.
export function studioEnvironment(renderer) {
  const env = new THREE.Scene();
  env.background = new THREE.Color('#050608');
  const room = new THREE.Mesh(
    new THREE.SphereGeometry(20, 32, 16),
    new THREE.MeshBasicMaterial({ color: '#07080b', side: THREE.BackSide })
  );
  env.add(room);

  // 바닥에서 은은하게 올라오는 빛
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(40, 40),
    new THREE.MeshBasicMaterial({ color: '#15171d' })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -8;
  env.add(floor);

  const strip = (w, h, color, intensity, pos, rot) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide })
    );
    m.position.set(...pos);
    m.rotation.set(...rot);
    env.add(m);
  };
  // 위에서 비스듬히 내려오는 큰 소프트박스
  strip(14, 3.2, '#ffffff', 2.4, [0, 9, -2], [Math.PI / 2.4, 0, 0]);
  // 좌우의 길고 가는 막대 조명: 크롬 가장자리에 선명한 하이라이트를 그립니다.
  strip(0.8, 16, '#dfe7ff', 7, [-9, 1, 3], [0, Math.PI / 2.6, 0]);
  strip(0.8, 16, '#fff1dc', 6, [9, 1, 3], [0, -Math.PI / 2.6, 0]);
  // 뒤쪽의 테두리 빛: 노란빛이면 모서리마다 노란 줄이 생겨서 차가운 흰빛으로 둡니다.
  strip(10, 0.5, '#e6ebf5', 1.4, [0, 2.5, -12], [0, 0, 0]);
  // 카메라 뒤쪽의 넓은 그라데이션 판: 정면을 향한 평평한 면이 날카로운 조명 대신
  // 위가 밝고 아래가 어두운 부드러운 빛을 비추게 해, 기울어져도 번쩍이지 않습니다.
  {
    const geo = new THREE.PlaneGeometry(30, 18, 1, 6);
    const colors = [];
    const pos = geo.attributes.position;
    const top = new THREE.Color('#dcdce2').multiplyScalar(1.7);
    const bottom = new THREE.Color('#151821').multiplyScalar(0.5);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const k = (pos.getY(i) + 9) / 18;
      c.copy(bottom).lerp(top, k * k);
      colors.push(c.r, c.g, c.b);
    }
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    const panel = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide }));
    panel.position.set(0, 1, 13);
    panel.rotation.y = Math.PI;
    env.add(panel);
  }
  // 앞쪽 아래의 약한 보조광
  // 앞 아래 반사판: 푸른빛이면 검은 판이 남색으로 비쳐 중성 흰빛으로 둡니다.
  strip(8, 1.2, '#d6d6dc', 0.7, [0, -4, 10], [-Math.PI / 5, 0, 0]);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const tex = pmrem.fromScene(env, 0.02).texture;
  pmrem.dispose();
  env.traverse((n) => {
    if (n.geometry) n.geometry.dispose();
    if (n.material) n.material.dispose();
  });
  return tex;
}

// 거울에 가까운 은빛 금속
export function chrome(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: '#e8ebf1',
    metalness: 1,
    roughness: 0.16,
    clearcoat: 1,
    clearcoatRoughness: 0.08,
    envMapIntensity: 1.25,
    ...extra,
  });
}

// 살짝 무광인 어두운 금속(받침, 테두리)
export function graphite(extra = {}) {
  return new THREE.MeshPhysicalMaterial({
    color: '#2a2d35',
    metalness: 0.85,
    roughness: 0.38,
    clearcoat: 0.6,
    clearcoatRoughness: 0.3,
    envMapIntensity: 1,
    ...extra,
  });
}
