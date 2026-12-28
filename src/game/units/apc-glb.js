// 2.14 Blender 装甲运输车（assets/apc/，6×6，三档 LOD + 尾门）。模型已是世界单位（车长 1.75，userData.worldSize），
// 对外接口和旧的轮式适配版一致：车轮固定不转、没有武器；setDoors(0..1) 开合尾门；setLod(0..2) 换档。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './glb-lite.js';

const DIR = new URL('../../../assets/apc/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert'};
const PARTS = ['apc_hull', 'rear_door_left', 'rear_door_right'], DOOR = 108 * Math.PI / 180;
let A = null, loading = null;

export const glbApcReady = () => !!A;
export function preloadGlbApc() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const glbs = await Promise.all([0, 1, 2].map(i => loadGlb(DIR + 'apc_lod' + i + '.glb' + VER)));
      const lods = glbs.map(g => PARTS.map(name => {
        const n = g.scene.getObjectByName(name); let mesh = null; n?.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
        if (!mesh) throw new Error('运输车模型节点缺失：' + name);
        return {geometry: mesh.geometry, position: n.position.clone()};
      }));
      const tex = {};
      await Promise.all(Object.values(TEAM_TEX).map(async v => { tex[v] = await loadTexture(DIR + 'tex_apc_' + v + '.png' + VER); }));
      A = {lods, tex};
      return true;
    } catch (e) { console.warn('运输车素材加载失败：', e); loading = null; return false; }
  })());
}

export function createGlbAPC({faction = 'yellow'} = {}) {
  if (!A) throw new Error('运输车素材还没加载');
  // 每辆车一份材质：已行动变灰是按单位改的
  const mat = new THREE.MeshStandardMaterial({map: A.tex[TEAM_TEX[faction] || 'desert'], roughness: .78, metalness: .08});
  const root = new THREE.Group(); root.name = 'apc_glb';
  const meshes = PARTS.map((name, i) => {
    const m = new THREE.Mesh(A.lods[0][i].geometry, mat); m.name = name; m.position.copy(A.lods[0][i].position); root.add(m); return m;
  });
  root.userData.worldSize = true;
  root.setLod = L => meshes.forEach((m, i) => { m.geometry = A.lods[Math.max(0, Math.min(2, L | 0))][i].geometry; });
  root.setDoors = (t = 0) => { const a = THREE.MathUtils.clamp(t, 0, 1) * DOOR; meshes[1].rotation.y = -a; meshes[2].rotation.y = a; };
  root.setFaction = f => { if (TEAM_TEX[f]) mat.map = A.tex[TEAM_TEX[f]]; };
  root.advanceMotion = () => {}; root.settle = () => {};
  root.setAim = () => {}; root.fire = () => false; root.updateFire = () => false; root.resetFire = () => {}; root.fireState = () => ({active: false, elapsed: 0});
  return root;
}
