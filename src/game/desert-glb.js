// 1.98 Blender 沙漠（素材 assets/desert/）。沙丘 + 点缀全在一个 BatchedMesh（1 次绘制）；底面是 createDesertRegion 的平沙。
import * as THREE from 'three';
import {loadGlb} from './units/glb-lite.js';

const URL_ = new URL('../../assets/desert/gridmarch_desert_pack.glb', import.meta.url).href;
const D = 'Desert_';
const DUNES = [['Dune_Peak_A', 22], ['Dune_Hill_B', 22], ['Dune_Twin_C', 18], ['Dune_Dome_D', 16], ['Dune_Ridge_E', 12], ['Dune_Crescent_F', 10]];
const PROPS = [['Cactus_Saguaro_Tall', 21], ['Cactus_Saguaro_Compact', 18], ['Cactus_Cluster', 18], ['Cactus_Prickly', 13], ['Rock_Mesa_A', 6], ['Rock_Slab_B', 6], ['Rock_Cairn_C', 6], ['Agave_Lush', 4], ['Scrub_Dry', 4], ['Deadwood_Log', 4]];
const NAMES = [...DUNES, ...PROPS].map(e => D + e[0]);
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
const half = name => { const b = A.geo[name].boundingBox; return Math.max(b.max.x - b.min.x, b.max.z - b.min.z) / 2; };

export function createGlbDesert(cells, hash) {
  const has = new Set(cells.map(c => c.join(',')));
  const rnd = (x, z, k) => hash(x * 4.9 + z * 2.7 + k * 1.3, 8.3 + k * 3.9);
  // 到最近非沙漠格的距离（世界单位）
  const room = (x, z) => {
    let best = 4;
    for (let cx = Math.round(x / 2) - 2; cx <= Math.round(x / 2) + 2; cx++) for (let cz = Math.round(z / 2) - 2; cz <= Math.round(z / 2) + 2; cz++) {
      if (has.has(cx + ',' + cz)) continue;
      best = Math.min(best, Math.hypot(Math.max(0, Math.abs(x - cx * 2) - 1), Math.max(0, Math.abs(z - cz * 2) - 1)));
    }
    return best;
  };
  // 沙丘：候选点 = 格心 + 相邻格之间 + 2×2 中心；每约 1.6 格一座，彼此拉开
  const spots = [];
  for (const [cx, cz] of cells) {
    const px = has.has((cx + 1) + ',' + cz), pz = has.has(cx + ',' + (cz + 1));
    spots.push([cx * 2, cz * 2]);
    if (px) spots.push([cx * 2 + 1, cz * 2]);
    if (pz) spots.push([cx * 2, cz * 2 + 1]);
    if (px && pz && has.has((cx + 1) + ',' + (cz + 1))) spots.push([cx * 2 + 1, cz * 2 + 1]);
  }
  spots.sort((a, b) => rnd(a[0], a[1], 1) - rnd(b[0], b[1], 1));
  const dunes = [], want = Math.ceil(cells.length / 1.6);
  for (const gap of [2.3, 1.7]) for (const [x, z] of spots) {
    if (dunes.length >= want) break;
    if (dunes.some(d => Math.hypot(d.x - x, d.z - z) < gap)) continue;
    const r = room(x, z) + .08;
    let name = pick(DUNES, rnd(x, z, 2)), s = Math.min(.82 + rnd(x, z, 3) * .26, r / half(name));
    if (s < .6) { name = D + 'Dune_Dome_D'; s = Math.min(1, r / half(name)); }
    dunes.push({name, x, z, y: .001 + dunes.length * .0004, yaw: rnd(x, z, 4) * Math.PI * 2, s});
  }
  // 沙丘表面高度：按 0.125 网格射线取样并缓存，格间双线性插值
  const probes = dunes.map(d => { const m = new THREE.Mesh(A.geo[d.name], A.mat); m.position.set(d.x, d.y, d.z); m.rotation.y = d.yaw; m.scale.setScalar(d.s); m.updateMatrixWorld(true); m.userData.r = half(d.name) * d.s * 1.42; return m; });
  const ray = new THREE.Raycaster(), DOWN = new THREE.Vector3(0, -1, 0), O = new THREE.Vector3(), cache = new Map(), G = .125;
  const at = (i, j) => {
    const k = i + ',' + j; let v = cache.get(k);
    if (v !== undefined) return v;
    const x = i * G, z = j * G; v = 0; ray.set(O.set(x, 5, z), DOWN);
    for (const m of probes) { if (Math.hypot(m.position.x - x, m.position.z - z) > m.userData.r) continue; const hit = ray.intersectObject(m, false)[0]; if (hit) v = Math.max(v, hit.point.y); }
    cache.set(k, v); return v;
  };
  const height = (x, z) => {
    const i = Math.floor(x / G), j = Math.floor(z / G), u = x / G - i, w = z / G - j;
    return (at(i, j) * (1 - u) + at(i + 1, j) * u) * (1 - w) + (at(i, j + 1) * (1 - u) + at(i + 1, j + 1) * u) * w;
  };
  // 点缀：约 30% 的格子、放在格子外圈
  const props = [];
  const order = [...cells].sort((a, b) => rnd(a[0], a[1], 5) - rnd(b[0], b[1], 5)).slice(0, Math.round(cells.length * .3));
  for (const [cx, cz] of order) {
    const name = pick(PROPS, rnd(cx, cz, 6)), a = Math.floor(rnd(cx, cz, 7) * 8) * Math.PI / 4, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a)));
    const x = cx * 2 + Math.cos(a) / m * .6, z = cz * 2 + Math.sin(a) / m * .6;
    props.push({name, x, z, bx: x, bz: z, cx, cz, yaw: rnd(cx, cz, 8) * Math.PI * 2, s: .92 + rnd(cx, cz, 9) * .16});
  }
  const items = [...dunes, ...props], used = [...new Set(items.map(t => t.name))];
  const verts = used.reduce((n, k) => n + A.geo[k].attributes.position.count, 0), idx = used.reduce((n, k) => n + (A.geo[k].index ? A.geo[k].index.count : 0), 0);
  const mesh = new THREE.BatchedMesh(items.length, verts, Math.max(idx, 1), A.mat);
  mesh.name = 'desert_glb'; mesh.castShadow = mesh.receiveShadow = true; mesh.sortObjects = false; mesh.userData = {dunes, props};
  const gid = new Map(used.map(k => [k, mesh.addGeometry(A.geo[k])]));
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);
  const place = t => mesh.setMatrixAt(t.id, M.compose(P.set(t.x, t.bx === undefined ? t.y : height(t.x, t.z) - .035, t.z), Q.setFromAxisAngle(UP, t.yaw), S.setScalar(t.s)));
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
  return {mesh, height, push};
}
