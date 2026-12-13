// 沼泽冒泡（1.56）：气泡慢慢鼓起 → 破掉 → 荡开一圈水纹。每格沼泽同一时间最多两个，位置只取水洼里面。
// 三个实例化网格（泡、高光、水纹）= 3 次绘制调用；按时间推算，不存状态；跟「待机动画」开关走。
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
    if (spots.length) for (let j = 0; j < 2; j++) slots.push({spots, id: i * 2 + j, period: 2.2 + rnd(i, j + 5) * 2.2, off: rnd(j, i + 9) * 9});
  });
  const make = (geo, mat, name) => { const m = new THREE.InstancedMesh(geo, mat, slots.length); m.name = name; m.frustumCulled = false; m.raycast = () => {}; m.visible = false; scene.add(m); return m; };
  const dome = make(new THREE.SphereGeometry(1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshLambertMaterial({color: 0x9bbd78, emissive: 0x1d2a14}), 'swamp_bubbles');
  const glint = make(new THREE.SphereGeometry(1, 6, 4), new THREE.MeshLambertMaterial({color: 0xf2ffe0, emissive: 0x55604a}), 'swamp_bubble_glints');
  const ring = make(new THREE.RingGeometry(.78, 1, 24).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({color: 0xffffff, transparent: true, opacity: .8, depthWrite: false}), 'swamp_ripples');
  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3();
  const pale = new THREE.Color(0xc4dca0), water = new THREE.Color(0x4f8a74), C = new THREE.Color();
  const set = (mesh, i, x, h, z, sx, sy) => mesh.setMatrixAt(i, M.compose(P.set(x, h, z), Q, S.set(sx, sy, sx)));
  return {
    tick(t) {
      slots.forEach((s, i) => {
        const u = (t + s.off) / s.period, n = Math.floor(u), f = u - n;
        const [x, z] = s.spots[Math.floor(rnd(n, s.id) * s.spots.length)], R = .10 + rnd(s.id, n) * .09;
        const grow = f < .55 ? Math.sin(f / .55 * Math.PI / 2) : 0;              // 越鼓越慢，0.55 处破掉
        const r = R * grow * (1 + (f > .4 && grow ? Math.sin(f * 90) * .05 : 0)); // 快破时轻轻颤一下
        set(dome, i, x, y, z, r, r * .8); set(glint, i, x - r * .32, y + r * .66, z - r * .2, r * .2, r * .2);
        const w = f >= .55 && f < .85 ? (f - .55) / .3 : -1;                      // 水纹：扩开并淡进水色
        const rr = w < 0 ? 0 : R * (1 + w * 1.6);
        set(ring, i, x, y + .006, z, rr, 1); ring.setColorAt(i, C.copy(pale).lerp(water, Math.max(0, w)));
      });
      for (const m of [dome, glint, ring]) { m.visible = true; m.instanceMatrix.needsUpdate = true; }
      ring.instanceColor.needsUpdate = true;
      return true;
    },
    hide() { dome.visible = glint.visible = ring.visible = false; },
  };
}
