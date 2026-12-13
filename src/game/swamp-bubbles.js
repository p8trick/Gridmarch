// 沼泽冒泡（1.56，1.57 改自然）：气泡慢慢鼓起 → 破掉 → 荡开一圈水纹。每格沼泽同一时间最多三个，位置只取水洼里面。
// 小泡居多、偶尔一个大的；鼓起时长和水纹大小跟着泡的大小走；间隔随机，偶尔紧跟着冒一个小泡。不要改回固定周期。
// 三个实例化网格（泡、高光、水纹）= 3 次绘制调用；跟「待机动画」开关走。
import * as THREE from 'three';
import {swampSampler, EXPANSION_SPEC} from '../art/terrain/desert-swamp/expansion-terrain.js';

const rnd = (a, b) => { const v = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return v - Math.floor(v); };
export function createSwampBubbles({scene, cells, seed}) {
  if (!cells.length) return {tick: () => false, hide() {}};
  const {field} = swampSampler(cells, {variant: 'standard', seed}), y = EXPANSION_SPEC.swampWaterY;
  const slots = [];
  cells.forEach(([cx, cz], i) => {
    const spots = [];
    for (let k = 0; k < 60 && spots.length < 8; k++) {
      const x = cx * 2 + (rnd(i + k * 3.1, seed) - .5) * 1.6, z = cz * 2 + (rnd(k * 7.7, i + seed) - .5) * 1.6;
      if (field(x, z) < -.12) spots.push([x, z]);   // 离岸至少一点，泡不会长到泥地上
    }
    if (spots.length) for (let j = 0; j < 3; j++) slots.push({spots, start: null});
  });
  const make = (geo, mat, name) => { const m = new THREE.InstancedMesh(geo, mat, slots.length); m.name = name; m.frustumCulled = false; m.raycast = () => {}; m.visible = false; scene.add(m); return m; };
  const dome = make(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({color: 0x9bbd78, emissive: 0x1d2a14, transparent: true, opacity: .76}), 'swamp_bubbles');
  const glint = make(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshLambertMaterial({color: 0xf2ffe0, emissive: 0x55604a}), 'swamp_bubble_glints');
  const ring = make(new THREE.RingGeometry(.78, 1, 24).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({color: 0xffffff, transparent: true, opacity: .8, depthWrite: false}), 'swamp_ripples');
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const pale = new THREE.Color(0xc4dca0), water = new THREE.Color(0x4f8a74), C = new THREE.Color();
  const set = (mesh, i, x, h, z, sx, sy) => mesh.setMatrixAt(i, M.compose(P.set(x, h, z), Q, S.set(sx, sy, sx)));
  // 排下一个泡：from = 最早开始时间
  function next(s, from, wait, follow) {
    const k = follow ? Math.random() * .25 : Math.pow(Math.random(), 2.2);   // 偏向小泡
    const R = .045 + k * .165;
    let [x, z] = follow ? [s.x + (Math.random() - .5) * .3, s.z + (Math.random() - .5) * .3] : s.spots[Math.floor(Math.random() * s.spots.length)];
    if (field(x, z) >= -.08) [x, z] = [s.x, s.z];
    Object.assign(s, {x, z, R, start: from + wait, grow: .9 + k * 2.6 + Math.random() * .8, pop: .9 + k * 1.4, follow: !!follow});
  }
  return {
    tick(t) {
      slots.forEach((s, i) => {
        if (s.start === null) next(s, t, Math.random() * 6);
        let age = t - s.start;
        if (age > s.grow + s.pop || age < -20) {   // 这一个演完了（或时间跳了）：歇一会儿再来
          const follow = !s.follow && s.x !== undefined && Math.random() < .25;
          next(s, t, follow ? .15 + Math.random() * .4 : .4 + Math.pow(Math.random(), 1.6) * 8, follow);
          age = t - s.start;
        }
        const g = age >= 0 && age < s.grow ? age / s.grow : -1, w = age >= s.grow && age <= s.grow + s.pop ? (age - s.grow) / s.pop : -1;
        const r = g < 0 ? 0 : s.R * Math.sin(g * Math.PI / 2) * (1 + (g > .75 ? Math.sin(age * 26) * .04 : 0));   // 快破时轻轻颤一下
        set(dome, i, s.x, y, s.z, r, r * .8); set(glint, i, s.x - r * .32, y + r * .66, s.z - r * .2, r * .2, r * .2);
        const rr = w < 0 ? 0 : s.R * (1 + Math.sqrt(w) * (1.1 + s.R * 4));      // 大泡的涟漪扩得更开，先快后慢
        set(ring, i, s.x, y + .006, s.z, rr, 1); ring.setColorAt(i, C.copy(pale).lerp(water, w < 0 ? 0 : Math.min(1, w + (s.R < .09 ? .4 : 0))));
      });
      for (const m of [dome, glint, ring]) { m.visible = true; m.instanceMatrix.needsUpdate = true; }
      ring.instanceColor.needsUpdate = true;
      return true;
    },
    hide() { dome.visible = glint.visible = ring.visible = false; },
  };
}
