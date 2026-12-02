import * as THREE from 'three';
import { glowSprite, beam, setBeam, segments, writeSegments, makeLabel, ramp, COLORS } from '../util.js';

const CENTER = new THREE.Vector3(0, 0, 0);
const OFF = new THREE.Vector3(1.25, -0.95, 0.8); // 어긋난 답이 가리키는 자리
const WRONG = 2;

// 교차 검증: 모델 넷의 시선이 한 답으로 모이고, 어긋난 하나는 검증을 거쳐 제자리로 돌아옵니다.
export function createChat() {
  const group = new THREE.Group();
  const sources = [
    new THREE.Vector3(-3.4, 2.3, 1.2),
    new THREE.Vector3(3.4, 2.3, 1.2),
    new THREE.Vector3(3.2, -2.4, 1.6),
    new THREE.Vector3(-3.2, -2.4, 1.6),
  ];
  const models = sources.map((s, i) => {
    const node = glowSprite('#ffffff', 1.1, 1);
    node.position.copy(s);
    const b = beam(0.016, '#ffffff', 0.85);
    const pulses = [0, 1, 2].map(() => glowSprite('#ffffff', 0.28, 0.9));
    group.add(node, b, ...pulses);
    return { s, node, b, pulses, label: makeLabel('모델 ' + (i + 1), 'obs'), end: new THREE.Vector3() };
  });
  const wrongMark = glowSprite('#ff6f61', 0.9, 0);
  group.add(wrongMark);
  const checks = segments(6, '#ffc86b', 0.0);
  group.add(checks);
  const pairs = [];
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) pairs.push([sources[i], sources[j]]);
  writeSegments(checks, pairs);
  const checkLabel = makeLabel('서로 맞대 보는 중', 'mark');
  const answerLabel = makeLabel('8,848.86 m', 'truth');

  const tmp = new THREE.Vector3();
  const col = new THREE.Color();

  return {
    id: 'chat',
    group,
    camera: { pos: [0, 0, 12.5], target: [0, 0, 0], offX: -0.2, offY: 0.17 },
    update({ w, p, t }) {
      const v = w.chat;
      group.visible = v > 0.003;
      const pr = p.chat;
      const grow = ramp(pr, 0.03, 0.24);
      const flag = ramp(pr, 0.3, 0.4) * (1 - ramp(pr, 0.72, 0.84));
      const check = ramp(pr, 0.42, 0.55) * (1 - ramp(pr, 0.8, 0.9));
      const fix = ramp(pr, 0.68, 0.84);

      models.forEach((m, i) => {
        m.end.copy(CENTER);
        if (i === WRONG) m.end.lerp(OFF, 1 - fix);
        setBeam(m.b, m.s, m.end, grow);
        const isWrong = i === WRONG;
        col.copy(COLORS.ink);
        if (isWrong) col.lerp(COLORS.coral, flag);
        m.b.material.color.copy(col);
        m.node.material.color.copy(col);
        m.b.material.opacity = 0.85 * v;
        m.node.material.opacity = v;
        m.node.scale.setScalar(1.1 + Math.sin(t * 2 + i) * 0.08);
        m.pulses.forEach((s, k) => {
          const f = (t * 0.45 + k / 3 + i * 0.13) % 1;
          s.position.copy(m.s).lerp(m.end, f * grow);
          s.material.color.copy(col);
          s.material.opacity = v * grow * Math.sin(f * Math.PI) * 0.9;
        });
        m.label.pos.copy(m.s).add(tmp.set(0, m.s.y > 0 ? 0.6 : -0.6, 0));
        m.label.alpha = v;
        m.label.el.classList.toggle('off', isWrong && flag > 0.5);
      });
      wrongMark.position.copy(OFF);
      wrongMark.material.opacity = v * flag * grow * (0.7 + Math.sin(t * 6) * 0.3);

      checks.material.opacity = v * check * (0.6 + 0.25 * Math.sin(t * 7));
      checkLabel.pos.set(0, 2.9, 1.2);
      checkLabel.alpha = v * check;
      answerLabel.pos.set(0, -1.15, 0);
      answerLabel.alpha = v * fix;
    },
  };
}
