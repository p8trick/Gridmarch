// 1.96 Blender 山脉（素材 assets/mountain/，10 个模型共用一张调色板）。一个模型一个 InstancedMesh（最多 10 次绘制）；
// 步兵进出山格只是在「自然 / 驻扎」两批实例之间挪一格。积雪由 cloud-fx 的全局着色器处理。
import * as THREE from 'three';
import {loadGlb} from './units/glb-lite.js';

const URL_ = new URL('../../assets/mountain/gridmarch_mountains_pack.glb', import.meta.url).href;
export const GLB_MTN_STAND = .6;
const KINDS = ['A', 'B', 'C'], PAIR = ['A', 'B'];
const NAMES = [...KINDS.flatMap(k => ['Mountain_' + k + '_Natural', 'Mountain_' + k + '_Occupied']), ...PAIR.flatMap(k => ['Mountain_Bridge_Ridge_' + k, 'Mountain_Core_Valley_' + k])];
let A = null, loading = null;
export const glbMountainsReady = () => !!A;
export function preloadGlbMountains() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const {scene} = await loadGlb(URL_ + '?v=' + (globalThis.GM_VERSION || 'dev'));
      const geo = {}; let map = null;
      for (const name of NAMES) {
        let m = null; scene.getObjectByName(name)?.traverse(o => { if (!m && o.isMesh) m = o; });
        if (!m) throw new Error('山脉模型缺失 ' + name);
        geo[name] = m.geometry; map = map || m.material.map;
      }
      if (map) { map.magFilter = map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
      A = {geo, mat: new THREE.MeshStandardMaterial({map, roughness: .88, metalness: 0})};
      return true;
    } catch (e) { console.warn('新山脉素材加载失败，继续用旧山：', e); loading = null; return false; }
  })());
}
// 单座（详细面板特写用）
export const makeGlbMountain = (k = 'A') => { const m = new THREE.Mesh(A.geo['Mountain_' + k + '_Natural'], A.mat); m.castShadow = m.receiveShadow = true; return m; };

export function createGlbMountains(cells, hash) {
  const group = new THREE.Group(); group.name = 'mountains_glb';
  const has = new Set(cells.map(c => c.join(','))), tiles = new Map(), links = [];
  const rnd = (x, z, k) => hash(x * 7.3 + z * 3.1 + k * 1.7, 11.7 + k * 5.3);
  for (const [x, z] of cells) {
    // 3 种 × 4 朝向，尽量不和左、上邻格重样
    const nb = [tiles.get((x - 1) + ',' + z)?.face, tiles.get(x + ',' + (z - 1))?.face];
    let face = Math.floor(rnd(x, z, 0) * 12) % 12;
    for (let i = 0; i < 12 && nb.includes(face); i++) face = (face + 5) % 12;
    tiles.set(x + ',' + z, {face, kind: KINDS[face % 3], rot: (face % 4) * Math.PI / 2, x: x * 2, z: z * 2, sx: .97 + rnd(x, z, 1) * .06, sz: .97 + rnd(x, z, 2) * .06, occ: false});
    const link = (name, px, pz, rot, k) => links.push({name: name + PAIR[rnd(x, z, k) < .5 ? 0 : 1], x: px, z: pz, rot, sx: .94 + rnd(x, z, k + 1) * .1, sy: .9 + rnd(x, z, k + 2) * .15, sz: .94 + rnd(x, z, k + 3) * .1});
    const flip = k => rnd(x, z, k) < .5 ? 0 : Math.PI, px = has.has((x + 1) + ',' + z), pz = has.has(x + ',' + (z + 1));
    if (px) link('Mountain_Bridge_Ridge_', x * 2 + 1, z * 2, flip(3), 4);
    if (pz) link('Mountain_Bridge_Ridge_', x * 2, z * 2 + 1, Math.PI / 2 + flip(8), 9);
    if (px && pz && has.has((x + 1) + ',' + (z + 1))) link('Mountain_Core_Valley_', x * 2 + 1, z * 2 + 1, rnd(x, z, 13) * Math.PI * 2, 14);
  }
  const count = {}; for (const l of links) count[l.name] = (count[l.name] || 0) + 1;
  for (const t of tiles.values()) for (const s of ['_Natural', '_Occupied']) { const n = 'Mountain_' + t.kind + s; count[n] = (count[n] || 0) + 1; }
  const meshes = new Map();
  for (const [name, n] of Object.entries(count)) {
    const m = new THREE.InstancedMesh(A.geo[name], A.mat, n);
    m.name = 'mtn_' + name; m.castShadow = m.receiveShadow = true; m.frustumCulled = false; group.add(m); meshes.set(name, m);
  }
  const d = new THREE.Object3D(); let height = 1;
  const put = (name, t, sy) => { const m = meshes.get(name); d.position.set(t.x, 0, t.z); d.rotation.set(0, t.rot, 0); d.scale.set(t.sx, sy * height, t.sz); d.updateMatrix(); m.setMatrixAt(m.count++, d.matrix); };
  function refresh() {
    for (const m of meshes.values()) m.count = 0;
    for (const t of tiles.values()) put('Mountain_' + t.kind + (t.occ ? '_Occupied' : '_Natural'), t, 1);
    for (const l of links) put(l.name, l, l.sy);
    for (const m of meshes.values()) { m.instanceMatrix.needsUpdate = true; m.boundingSphere = null; m.boundingBox = null; }   // 包围球要重算，地面采样用射线
    group.updateMatrixWorld(true);
  }
  refresh();
  return {
    group,
    setHeight(k) { height = k; refresh(); },
    setOccupied(set) { let ch = false; for (const [key, t] of tiles) { const o = set.has(key); if (o !== t.occ) { t.occ = o; ch = true; } } if (ch) refresh(); },
    standPoint(key) { const t = tiles.get(key); return {x: t.x, y: GLB_MTN_STAND * height, z: t.z}; },
  };
}
