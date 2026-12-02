import * as THREE from 'three';
import { SERVICES, CATEGORIES, PERSONAS } from '../services.js';
import { glowSprite, ring, segments, writeSegments, makeLabel, rng, damp, COLORS } from '../util.js';

// 38개 서비스가 여섯 별자리로 흩어져 있다가, 시점을 고르면 필요한 별만 앞으로 나와 고리를 이룹니다.
export function createConstellation({ onSelect }) {
  const group = new THREE.Group();
  const r = rng(38);

  const centers = CATEGORIES.map((c, i) => {
    const a = (i / CATEGORIES.length) * Math.PI * 2 + 0.35;
    return new THREE.Vector3(Math.cos(a) * 3.3, Math.sin(a) * 2.5, Math.sin(a * 2 + 1) * 1.6);
  });

  const stars = SERVICES.map((s) => {
    const ci = CATEGORIES.findIndex((c) => c.id === s.cat);
    const home = centers[ci]
      .clone()
      .add(new THREE.Vector3((r() - 0.5) * 2.0, (r() - 0.5) * 1.7, (r() - 0.5) * 1.6));
    const halo = glowSprite('#ffffff', 0.9, 0.9);
    const core = glowSprite('#ffffff', 0.32, 1);
    const g = new THREE.Group();
    g.add(halo, core);
    g.position.copy(home);
    group.add(g);
    return {
      s,
      ci,
      g,
      halo,
      core,
      home,
      target: home.clone(),
      bright: 1,
      brightTarget: 1,
      hot: 0,
      speed: 2.2 + r() * 1.6,
      label: makeLabel(s.name, 'svc'),
    };
  });
  const byId = Object.fromEntries(stars.map((st) => [st.s.id, st]));

  // 별자리 선: 같은 묶음 안에서 가장 가까운 앞 별과 잇습니다.
  const links = [];
  CATEGORIES.forEach((c, ci) => {
    const list = stars.filter((st) => st.ci === ci);
    list.forEach((st, i) => {
      if (i === 0) return;
      let best = list[0];
      let bd = Infinity;
      for (let j = 0; j < i; j++) {
        const d = list[j].home.distanceTo(st.home);
        if (d < bd) (bd = d), (best = list[j]);
      }
      links.push([best, st]);
    });
  });
  const constLines = segments(links.length, '#9aa6c4', 0.35);
  const spokes = segments(12, '#ffc86b', 0.3);
  group.add(constLines, spokes);
  const catLabels = CATEGORIES.map((c) => makeLabel(c.name, 'cat'));

  const selRing = ring(0.3, 0.33, '#ffc86b', 0);
  group.add(selRing);

  let persona = PERSONAS[0];
  let focus = 0; // 0이면 흩어진 별자리, 1이면 고리 정렬
  let selected = null;
  let hovered = null;
  let weight = 0;
  const wp = new THREE.Vector3();

  function setPersona(id) {
    persona = PERSONAS.find((p) => p.id === id) || PERSONAS[0];
    const ring = persona.ids || [];
    const isFocus = persona.id !== 'all';
    const radius = 3.0;
    stars.forEach((st) => {
      st.target.copy(st.home);
      st.brightTarget = 1;
      if (isFocus) {
        st.target.copy(st.home).multiplyScalar(1.25);
        st.target.z -= 5;
        st.brightTarget = 0.22;
      }
    });
    if (isFocus) {
      const c = byId[persona.center];
      c.target.set(0, 0, 1.4);
      c.brightTarget = 1.8;
      ring.forEach((id, i) => {
        const a = Math.PI / 2 - (i / ring.length) * Math.PI * 2;
        byId[id].target.set(Math.cos(a) * radius, Math.sin(a) * radius * 0.82, 1.0);
        byId[id].brightTarget = 1.35;
      });
    }
  }

  function pick(screen, project, radius = 34) {
    let best = null;
    let bd = radius;
    for (const st of stars) {
      if (st.bright < 0.5) continue;
      st.g.getWorldPosition(wp);
      const sp = project(wp);
      const d = Math.hypot(sp.x - screen.x, sp.y - screen.y);
      if (d < bd) (bd = d), (best = st);
    }
    return best;
  }

  return {
    id: 'stars',
    group,
    camera: { pos: [0, 0.2, 13.5], target: [0, 0, 0], offX: -0.2, offY: 0.2 },
    setPersona,
    update({ w, p, t, dt, camera, reduced }) {
      weight = w.stars;
      const v = w.stars;
      group.visible = v > 0.003;
      const isFocus = persona.id !== 'all';
      focus += ((isFocus ? 1 : 0) - focus) * damp(3, dt);
      const spinAmt = reduced ? 0 : 1;
      group.rotation.y = (1 - focus) * (Math.sin(t * 0.12) * 0.35 + (p.stars - 0.5) * 0.8) * spinAmt;
      group.rotation.x = (1 - focus) * Math.sin(t * 0.09) * 0.12 * spinAmt;

      const ringIds = new Set([persona.center, ...(persona.ids || [])]);
      stars.forEach((st) => {
        st.g.position.lerp(st.target, damp(st.speed, dt));
        st.bright += (st.brightTarget - st.bright) * damp(4, dt);
        const isSel = selected === st;
        const isHot = hovered === st || isSel;
        st.hot += ((isHot ? 1 : 0) - st.hot) * damp(8, dt);
        const lit = isFocus && ringIds.has(st.s.id);
        const color = lit || isSel ? COLORS.gold : COLORS.ink;
        st.halo.material.color.copy(color);
        st.core.material.color.copy(color);
        const tw = 0.85 + Math.sin(t * 2 + st.speed * 9) * 0.15;
        st.halo.material.opacity = 0.75 * v * Math.min(1, st.bright) * tw;
        st.core.material.opacity = v * Math.min(1, st.bright + 0.2);
        st.halo.scale.setScalar((0.6 + 0.5 * st.bright) * (1 + st.hot * 0.6));
        st.core.scale.setScalar(0.22 + 0.12 * st.bright);
        st.g.getWorldPosition(st.label.pos);
        st.label.pos.y -= 0.42;
        st.label.alpha = v * Math.max(lit ? focus : 0, st.hot);
        st.label.el.classList.toggle('hot', lit);
      });

      writeSegments(
        constLines,
        links.map(([a, b]) => [a.g.position, b.g.position])
      );
      constLines.material.opacity = 0.3 * v * (1 - focus);
      if (isFocus) {
        const c = byId[persona.center];
        writeSegments(
          spokes,
          persona.ids.map((id) => [c.g.position, byId[id].g.position])
        );
      }
      spokes.material.opacity = 0.28 * v * focus;

      catLabels.forEach((lb, i) => {
        const list = stars.filter((st) => st.ci === i);
        lb.pos.set(0, 0, 0);
        list.forEach((st) => lb.pos.add(st.g.position));
        lb.pos.divideScalar(list.length).add(wp.set(0, 1.15, 0));
        group.localToWorld(lb.pos);
        lb.alpha = v * (1 - focus);
      });

      if (selected) {
        selRing.position.copy(selected.g.position);
        selRing.quaternion.copy(group.quaternion).invert().multiply(camera.quaternion);
        selRing.scale.setScalar(1 + Math.sin(t * 4) * 0.08);
      }
      selRing.material.opacity = selected ? 0.9 * v : 0;
    },
    pointerTap(screen, project) {
      if (weight < 0.6) return false;
      const st = pick(screen, project);
      if (!st) return false;
      selected = st;
      onSelect(st.s);
      return true;
    },
    hoverable(screen, project) {
      if (weight < 0.6) {
        hovered = null;
        return false;
      }
      hovered = pick(screen, project);
      return !!hovered;
    },
  };
}
