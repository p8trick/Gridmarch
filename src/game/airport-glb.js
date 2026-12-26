// 2.05 Blender 机场（assets/airport/）：单节点 Airport_Building（塔台 + 机库 + 跑道），1 个 draw call。
// 前半格（+z）是空的停靠区，单位站在默认站位 [0, .45]、y = 0。借用 userData.hqGlb 接口换阵营贴图，kind = 'air'。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './units/glb-lite.js';

const DIR = new URL('../../assets/airport/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert', neutral: 'neutral'};
export const AIRPORT_BEACON = [-.64, 1.6, -.515];   // ATC 塔台红灯
let A = null, loading = null;
// 2.07 停机位：建筑整体后移 AIRPORT_BACK，单位站在格内偏前 AIRPORT_STAND_Z 处，长车不再插进机库
export const AIRPORT_BACK = .25, AIRPORT_STAND_Z = .6;
export const glbAirportReady = () => !!A;

export function preloadGlbAirport() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const main = await loadGlb(DIR + 'airport.glb' + VER), tex = {};
      await Promise.all(Object.values(TEAM_TEX).map(async v => { tex[v] = await loadTexture(DIR + 'tex_airport_' + v + '.png' + VER); }));
      let mesh = null; main.scene.getObjectByName('Airport_Building')?.traverse(o => { if (!mesh && o.isMesh) mesh = o; });
      if (!mesh) throw new Error('机场模型节点缺失');
      A = {mesh, tex};
      return true;
    } catch (e) { console.warn('机场素材加载失败：', e); loading = null; return false; }
  })());
}
export function createGlbAirport(owner = 'neutral') {
  const texOf = o => A.tex[TEAM_TEX[o] || 'neutral'];
  const mat = new THREE.MeshStandardMaterial({map: texOf(owner), roughness: .78, metalness: .05, side: THREE.DoubleSide});
  const m = new THREE.Mesh(A.mesh.geometry, mat); m.name = 'building'; m.position.copy(A.mesh.position); m.castShadow = m.receiveShadow = true;
  const root = new THREE.Group(); root.name = 'bld_airport_glb'; root.add(m);
  root.userData.hqGlb = {kind: 'air', props: [], moving: [], mat, setOwner(o) { mat.map = texOf(o); }};
  return root;
}
