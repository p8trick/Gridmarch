// 1.97 Blender 沼泽道具（素材 assets/swamp/）。全部实例放进一个 BatchedMesh（1 次绘制）；地表仍由 createSwampRegion 生成（props:false）。
import * as THREE from 'three';
import {loadGlb} from './units/glb-lite.js';

const URL_ = new URL('../../assets/swamp/gridmarch_swamp_pack.glb', import.meta.url).href;
const REEDS = [['Swamp_Reed_Lush_Tall', 1], ['Swamp_Reed_Cattail_A', 1], ['Swamp_Reed_Compact_B', 1], ['Swamp_Reed_Shore_Arc', 1]];
const LOGS = [['Swamp_FallenLog_Hollow', 1], ['Swamp_FallenLog_Snag', 1]];
const RARE = [['Swamp_DeadTrunk_Broken', 1], ['Swamp_Stump_Mossy', 1], ['Swamp_MudHummock_Moss', 1], ['Swamp_ShoreRock_Mossy', 1]];
const FLOAT = [['Swamp_Duckweed_Scatter', 3], ['Swamp_LilyPad_Cluster_A', 1]];
const NAMES = [...REEDS, ...LOGS, ...RARE, ...FLOAT].map(e => e[0]);
let A = null, loading = null;
export const glbSwampReady = () => !!A;
export function preloadGlbSwamp() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const {scene} = await loadGlb(URL_ + '?v=' + (globalThis.GM_VERSION || 'dev'));
      const geo = {}; let map = null;
      for (const name of NAMES) {
        let m = null; scene.getObjectByName(name)?.traverse(o => { if (!m && o.isMesh) m = o; });
        if (!m) throw new Error('沼泽模型缺失 ' + name);
        m.geometry.computeBoundingBox(); geo[name] = m.geometry; map = map || m.material.map;
      }
      if (map) { map.magFilter = map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
      const mat = new THREE.MeshStandardMaterial({map, roughness: .9, metalness: 0});
      mat.userData.noPud = 1;   // 沼泽本来就是水，不叠积水
      A = {geo, mat};
      return true;
    } catch (e) { console.warn('新沼泽素材加载失败，继续用旧道具：', e); loading = null; return false; }
  })());
}
export function makeGlbSwampProp(name) { const m = new THREE.Mesh(A.geo[name], A.mat); m.castShadow = m.receiveShadow = true; return m; }

const pick = (list, r) => { let n = r * list.reduce((s, e) => s + e[1], 0); for (const e of list) if ((n -= e[1]) < 0) return e[0]; return list[0][0]; };
// 岸上候选点：外圈两层各 16 向（角落、边缘）
const SPOTS = [.9, .68].flatMap(r => Array.from({length: 16}, (_, i) => { const a = i * Math.PI / 8, m = Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return [Math.cos(a) / m * r, Math.sin(a) / m * r]; }));
// 摆放：岸上道具只放干岸（field > .08）且避开格心；浮叶放水面（field < -.03）
export function createGlbSwamp(cells, field, waterY, hash) {
  const items = [];
  for (const [cx, cz] of cells) {
    const rnd = k => hash(cx * 5.7 + cz * 2.3 + k * 1.9, 3.1 + k * 4.7), ox = cx * 2, oz = cz * 2;
    if (rnd(0) < .85) {
      const u = rnd(1), name = pick(u < .58 ? REEDS : u < .82 ? LOGS : RARE, rnd(2)), yaw = rnd(3) * Math.PI * 2, s = .92 + rnd(4) * .16;
      const b = A.geo[name].boundingBox, hx = (b.max.x - b.min.x) / 2 * s, hz = (b.max.z - b.min.z) / 2 * s, c = Math.abs(Math.cos(yaw)), n = Math.abs(Math.sin(yaw));
      const lx = Math.max(0, 1.06 - (c * hx + n * hz)), lz = Math.max(0, 1.06 - (n * hx + c * hz)), start = Math.floor(rnd(5) * SPOTS.length);
      for (let i = 0; i < SPOTS.length; i++) {
        const [px, pz] = SPOTS[(start + i) % SPOTS.length], x = Math.max(-lx, Math.min(lx, px)), z = Math.max(-lz, Math.min(lz, pz));
        if (Math.hypot(x, z) < .45 || field(ox + x, oz + z) <= .05) continue;
        items.push({name, x: ox + x, y: name.includes('FallenLog') ? -.025 : 0, z: oz + z, yaw, s, reed: name.includes('Reed'), bend: 0, ax: 1, az: 0}); break;
      }
    }
    // 浮叶：约 25% 的格子没有，其余 1–2 丛；水面候选点从随机处起扫，彼此隔开 .42
    const water = [], t6 = rnd(6), want = t6 < .25 ? 0 : t6 < .65 ? 1 : 2;
    for (let i = 0; i < 49; i++) { const x = (i % 7 - 3) * .25, z = (Math.floor(i / 7) - 3) * .25; if (field(ox + x, oz + z) < -.03) water.push([x, z, rnd(10 + i)]); }
    water.sort((a, b) => a[2] - b[2]);
    const put = [];
    for (const [x, z] of water) {
      if (put.length >= want) break;
      if (put.some(p => Math.hypot(x - p[0], z - p[1]) < .42)) continue;
      const k = put.push([x, z]);
      items.push({name: k === 1 ? 'Swamp_Duckweed_Scatter' : pick(FLOAT, rnd(70 + k)), x: ox + x, y: waterY + .002 + k * .0004, z: oz + z, yaw: rnd(80 + k) * Math.PI * 2, s: .66 + rnd(90 + k) * .2, reed: false});
    }
  }
  if (!items.length) return null;
  const used = [...new Set(items.map(t => t.name))];
  const verts = used.reduce((n, k) => n + A.geo[k].attributes.position.count, 0), idx = used.reduce((n, k) => n + (A.geo[k].index ? A.geo[k].index.count : 0), 0);
  const mesh = new THREE.BatchedMesh(items.length, verts, Math.max(idx, 1), A.mat);
  mesh.name = 'swamp_props_glb'; mesh.userData.items = items; mesh.castShadow = mesh.receiveShadow = true; mesh.sortObjects = false;
  const gid = new Map(used.map(k => [k, mesh.addGeometry(A.geo[k])]));
  const M = new THREE.Matrix4(), P = new THREE.Vector3(), S = new THREE.Vector3(), Q = new THREE.Quaternion(), QB = new THREE.Quaternion(), AX = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  const place = t => {
    Q.setFromAxisAngle(UP, t.yaw); if (t.bend) Q.premultiply(QB.setFromAxisAngle(AX.set(t.ax, 0, t.az).normalize(), t.bend * 1.05));
    const w = t.s * (1 + (t.bend || 0) * .12);
    mesh.setMatrixAt(t.id, M.compose(P.set(t.x, t.y, t.z), Q, S.set(w, t.s * (1 - (t.bend || 0) * .38), w)));
  };
  for (const t of items) { t.id = mesh.addInstance(gid.get(t.name)); place(t); }
  const reeds = items.filter(t => t.reed);
  let last = 0;
  // 芦苇避让：单位靠近时向外压弯，离开后回弹。snap=true 直接到位。返回是否还在动（要重画）
  function bend(units, now, snap) {
    const k = snap ? 1 : 1 - Math.exp(-12 * Math.min(.1, Math.max(0, now - last))); if (!snap) last = now;
    let moving = false;
    for (const r of reeds) {
      let goal = 0;
      for (const u of units) {
        const dx = r.x - u.x, dz = r.z - u.z, d = Math.hypot(dx, dz), hit = Math.max(u.fw || 0, u.fl || 0) * .5 + .36;
        if (d >= hit) continue;
        goal = Math.min(1, Math.max(.25, 1 - d / hit));
        const inv = d > 1e-4 ? 1 / d : 1; r.ax = dz * inv; r.az = -dx * inv;   // 绕这根轴正转 = 顶端倒向单位外侧
        break;
      }
      if (Math.abs(goal - r.bend) > .002) { r.bend += (goal - r.bend) * k; place(r); moving = true; }
    }
    return moving;
  }
  return {mesh, items, bend};
}
