// 2.04 Blender 船坞（assets/dockyard/）：quay_back + berth_module（两条栈桥）+ 可选陆军浮台。
// 放在海岸格上、背靠陆地朝向海；泊位向海里推到「泊位范围全是水」为止（素材的栈桥尾部够长，推出去不露缝）。
// 对外借用新建筑的 userData.hqGlb 接口（换阵营贴图 / 驻军摆放），kind = 'dock'。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './units/glb-lite.js';
import {inspectDockyardBasin} from '../art/terrain/dockyard-terrain.js';

const DIR = new URL('../../assets/dockyard/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert', neutral: 'neutral'};
export const DOCK_BEACON = [.74, 1.5, -.59];   // 港务塔楼红灯
let A = null, loading = null;
export const glbDockReady = () => !!A;
// 2.06 驻军摆放。素材的码头前沿在模型 z = 0.205；整座往岸上挪 BACK 格，让站位点能留在本格内又不撞塔楼。
const BACK = .3, QUAY_FRONT = .205, DECK_END = 1.75, DECK_W = 1.23;
const STAND_Z = .75 + BACK;                 // 站位点（模型坐标）：离码头前沿 0.85
export const DOCK_UNIT_MAX = 1.75;          // 进驻单位的最大长度（世界单位），超长的车临时缩小：重坦 ×0.85 左右

const meshOf = (scene, name) => { let r = null; scene.getObjectByName(name)?.traverse(o => { if (!r && o.isMesh) r = o; }); return r; };
export function preloadGlbDock() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const [main, pont] = await Promise.all([loadGlb(DIR + 'dockyard.glb' + VER), loadGlb(DIR + 'dockyard_pontoon.glb' + VER)]);
      const tex = {};
      await Promise.all(Object.values(TEAM_TEX).map(async v => { tex[v] = await loadTexture(DIR + 'tex_dockyard_' + v + '.png' + VER); }));
      const quay = meshOf(main.scene, 'quay_back'), l = meshOf(main.scene, 'pier_left'), r = meshOf(main.scene, 'pier_right'), p = meshOf(pont.scene, 'pontoon_module');
      if (!quay || !l || !r || !p) throw new Error('船坞模型节点缺失');
      A = {quay, l, r, p, tex};
      return true;
    } catch (e) { console.warn('船坞素材加载失败：', e); loading = null; return false; }
  })());
}
export function createGlbDock(owner = 'neutral') {
  const texOf = o => A.tex[TEAM_TEX[o] || 'neutral'];
  const mat = new THREE.MeshStandardMaterial({map: texOf(owner), roughness: .78, metalness: .05, side: THREE.DoubleSide});
  const part = (s, name) => { const m = new THREE.Mesh(s.geometry, mat); m.name = name; m.position.copy(s.position); m.castShadow = m.receiveShadow = true; return m; };
  const root = new THREE.Group(); root.name = 'bld_dockyard_glb';
  const berth = new THREE.Group(); berth.name = 'berth_module';
  const pontoon = part(A.p, 'pontoon_module'); pontoon.visible = false;
  berth.add(part(A.l, 'pier_left'), part(A.r, 'pier_right'), pontoon);
  root.add(part(A.quay, 'quay_back'), berth);
  root.userData.hqGlb = {kind: 'dock', props: [], moving: [], mat, pontoon, fixedYaw: 0, setOwner(o) { mat.map = texOf(o); }};
  return root;
}
// 放到海岸格上。seaDirs = 哪几个方向是海（0:+z 1:+x 2:-z 3:-x，按优先顺序）。任何情况都不抛错。返回陆军站位点（浮台面）。
export function placeGlbDock(root, {cell, seaDirs, sampleTerrain, waterY}) {
  const berth = root.getObjectByName('berth_module');
  let best = null;
  for (const q of (seaDirs.length ? seaDirs : [0, 1, 2, 3])) {
    const th = q * Math.PI / 2; root.rotation.y = th;
    root.position.set(cell[0] * 2 - BACK * Math.sin(th), 0, cell[1] * 2 - BACK * Math.cos(th));
    for (let i = 0; i <= 18; i++) {
      berth.position.z = i * .05; root.updateMatrixWorld(true);
      const rep = inspectDockyardBasin(root, sampleTerrain, {waterY});
      if (!best || rep.blocked.length < best.bad) best = {q, z: i * .05, bad: rep.blocked.length};
      if (rep.ok) break;
    }
    if (!best.bad) break;
  }
  const th = best.q * Math.PI / 2; root.rotation.y = th; root.position.set(cell[0] * 2 - BACK * Math.sin(th), 0, cell[1] * 2 - BACK * Math.cos(th));
  berth.position.z = best.z;
  // 浮台铺满两条栈桥之间，从码头前沿一直铺到站位点外侧，甲板与码头齐平（素材甲板 y = 0.085）
  const deck = root.getObjectByName('pontoon_module');
  deck.scale.set(DECK_W / 1.04, 1, (DECK_END - QUAY_FRONT) / .76); deck.position.z = (DECK_END + QUAY_FRONT) / 2 - best.z;
  root.updateMatrixWorld(true);
  root.userData.hqGlb.fixedYaw = root.rotation.y; root.userData.dockMount = best;
  const g = root.localToWorld(new THREE.Vector3(0, .087, STAND_Z));
  return {x: g.x, y: g.y, z: g.z};
}
