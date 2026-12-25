// 1.99 Blender 沙漠装饰（素材 assets/desert/）：只用点缀模型，全在一个 BatchedMesh；沙丘地表用旧版（1.98 的 Blender 沙丘已撤）。
import * as THREE from 'three';
import {loadGlb} from './units/glb-lite.js';

const URL_ = new URL('../../assets/desert/gridmarch_desert_pack.glb', import.meta.url).href;
const D = 'Desert_';
const PROPS = [['Cactus_Saguaro_Tall', 28], ['Cactus_Saguaro_Compact', 24], ['Cactus_Cluster', 22], ['Cactus_Prickly', 11], ['Rock_Mesa_A', 3], ['Rock_Slab_B', 3], ['Rock_Cairn_C', 3], ['Agave_Lush', 2], ['Scrub_Dry', 2], ['Deadwood_Log', 2]];
const NAMES = PROPS.map(e => D + e[0]);
export const PROP_RATE = .26;   // 每片沙漠里有装饰的格子占比（7 格 → 2 个），每片至少 1 个
let A = null, loading = null;
export const glbDesertReady = () => !!A;
export function preloadGlbDesert() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const {scene} = await loadGlb(URL_ + '?v=' + (globalThis.GM_VERSION || 'dev'));
      const geo = {}; let map = null;
      for (const name of NAMES) {
        let m = null; scene.getObjectByName(name)?.traverse(o => { if (!m && o.isMesh) m = o; });
        if (!m) throw new Error('沙漠模型缺失 ' + name);
        m.geometry.computeBoundingBox(); geo[name] = m.geometry; map = map || m.material.map;
      }
      if (map) { map.magFilter = map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
      const mat = new THREE.MeshStandardMaterial({map, roughness: .92, metalness: 0});
      mat.userData.noPud = 1;
      A = {geo, mat};
      return true;
    } catch (e) { console.warn('新沙漠素材加载失败，继续用旧沙漠：', e); loading = null; return false; }
  })());
}
export function makeGlbDesertProp(name) { const m = new THREE.Mesh(A.geo[D + name], A.mat); m.castShadow = m.receiveShadow = true; return m; }

const pick = (list, r) => { let n = r * list.reduce((s, e) => s + e[1], 0); for (const e of list) if ((n -= e[1]) < 0) return D + e[0]; return D + list[0][0]; };
// height(x, z)：旧版沙丘的表面高度（desertSampler）。这里只摆装饰
export function createGlbDesert(cells, hash, height) {
  const rnd = (x, z, k) => hash(x * 4.9 + z * 2.7 + k * 1.3, 8.3 + k * 3.9);
  // 点缀按「连片」分配（含斜角相连）：每片保底 1 棵仙人掌；同片内挑彼此最远的格子，不扎堆；相邻两个不重样
  const left = new Set(cells.map(c => c.join(','))), patches = [];
  for (const c of cells) {
    if (!left.delete(c.join(','))) continue;
    const patch = [c];
    for (const [x, z] of patch) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) if (left.delete((x + dx) + ',' + (z + dz))) patch.push([x + dx, z + dz]);
    patches.push(patch);
  }
  const props = [], cactus = PROPS.filter(e => e[0].startsWith('Cactus'));
  const order = patches.flatMap(patch => {
    const rest = [...patch].sort((a, b) => rnd(a[0], a[1], 5) - rnd(b[0], b[1], 5)), got = [rest.shift()];
    const gap = c => Math.min(...got.map(g => Math.hypot(c[0] - g[0], c[1] - g[1])));
    while (got.length < Math.round(patch.length * PROP_RATE)) got.push(rest.splice(rest.indexOf(rest.reduce((m, c) => gap(c) > gap(m) ? c : m)), 1)[0]);
    return got.map((c, i) => [c, i === 0]);
  });
  let prev = '';
  for (const [[cx, cz], first] of order) {
    const name = pick((first ? cactus : PROPS).filter(e => D + e[0] !== prev), rnd(cx, cz, 6)); prev = name;
    const [x, z] = [0, 3, 5].map(k => { const a = Math.floor(rnd(cx, cz, 7) * 8 + k) * Math.PI / 4, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return [cx * 2 + Math.cos(a) / m * .6, cz * 2 + Math.sin(a) / m * .6]; })
      .sort((p, q) => height(...p) - height(...q))[0];
    props.push({name, x, z, bx: x, bz: z, cx, cz, yaw: rnd(cx, cz, 8) * Math.PI * 2, s: .92 + rnd(cx, cz, 9) * .16});
  }
  const items = props, used = [...new Set(items.map(t => t.name))];
  const verts = used.reduce((n, k) => n + A.geo[k].attributes.position.count, 0), idx = used.reduce((n, k) => n + (A.geo[k].index ? A.geo[k].index.count : 0), 0);
  const mesh = new THREE.BatchedMesh(items.length, verts, Math.max(idx, 1), A.mat);
  mesh.name = 'desert_glb'; mesh.castShadow = mesh.receiveShadow = true; mesh.sortObjects = false; mesh.userData = {props};
  const gid = new Map(used.map(k => [k, mesh.addGeometry(A.geo[k])]));
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const place = t => mesh.setMatrixAt(t.id, M.compose(P.set(t.x, height(t.x, t.z) - .035, t.z), Q.setFromAxisAngle(UP, t.yaw), S.setScalar(t.s)));
  for (const t of items) { t.id = mesh.addInstance(gid.get(t.name)); place(t); }
  let last = 0;
  // 单位靠近时点缀往格边挤开，离开后归位。snap=true 直接到位。返回是否还在动
  function push(units, now, snap) {
    const k = snap ? 1 : 1 - Math.exp(-14 * Math.min(.1, Math.max(0, now - last))); if (!snap) last = now;
    let moving = false;
    const clamp = THREE.MathUtils.clamp;
    for (const p of props) {
      let tx = p.bx, tz = p.bz;
      for (const u of units) {
        const dx = p.bx - u.x, dz = p.bz - u.z, d = Math.hypot(dx, dz), clear = Math.max(u.fw || 0, u.fl || 0) * .5 + .34;
        if (d >= clear) continue;
        const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
        tx = clamp(u.x + nx * clear, p.cx * 2 - .88, p.cx * 2 + .88); tz = clamp(u.z + nz * clear, p.cz * 2 - .88, p.cz * 2 + .88);
        break;
      }
      if (Math.abs(tx - p.x) > .002 || Math.abs(tz - p.z) > .002) { p.x += (tx - p.x) * k; p.z += (tz - p.z) * k; place(p); moving = true; }
    }
    return moving;
  }
  return {mesh, push};
}
