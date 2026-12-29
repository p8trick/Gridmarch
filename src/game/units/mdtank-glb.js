// 2.19 Blender 中型坦克（assets/medium_tank/，三档 LOD）。模型已是世界单位（车长 1.85，userData.worldSize）。
// 节点：tank_hull > tank_turret > tank_barrel / tank_mg；履带和负重轮并在车体里，不做动画。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './glb-lite.js';
import {createTankFire} from '../../art/units/artillery/shared/tank-fire.js';

const DIR = new URL('../../../assets/medium_tank/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert'};
const PARTS = ['tank_hull', 'tank_turret', 'tank_barrel', 'tank_mg'];
let A = null, loading = null;

export const glbMdTankReady = () => !!A;
export function preloadGlbMdTank() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const glbs = await Promise.all([0, 1, 2].map(i => loadGlb(DIR + 'medium_tank_lod' + i + '.glb' + VER)));
      const lods = glbs.map(g => PARTS.map(name => {
        const n = g.scene.getObjectByName(name);
        // 节点本身可能就是网格，也可能网格是它的第一个子节点（子部件节点不算）
        const mesh = n?.isMesh ? n : n?.children.find(o => o.isMesh && !PARTS.includes(o.name));
        if (!mesh) throw new Error('中坦模型节点缺失：' + name);
        return {geometry: mesh.geometry, position: n.position.clone()};
      }));
      const tex = {};
      await Promise.all(Object.values(TEAM_TEX).map(async v => { tex[v] = await loadTexture(DIR + 'tex_medium_tank_' + v + '.png' + VER); }));
      A = {lods, tex};
      return true;
    } catch (e) { console.warn('中坦素材加载失败：', e); loading = null; return false; }
  })());
}

export function createGlbMediumTank({faction = 'yellow'} = {}) {
  if (!A) throw new Error('中坦素材还没加载');
  // 每辆车一份材质：已行动变灰是按单位改的
  const mat = new THREE.MeshStandardMaterial({map: A.tex[TEAM_TEX[faction] || 'desert'], roughness: .78, metalness: .08, flatShading: true});
  const root = new THREE.Group(); root.name = 'mdtank_glb';
  const body = new THREE.Group(); root.add(body);   // 开炮时整车轻晃
  const meshes = PARTS.map((name, i) => { const m = new THREE.Mesh(A.lods[0][i].geometry, mat); m.name = name; m.position.copy(A.lods[0][i].position); return m; });
  const [hull, turret, barrel, mg] = meshes;
  body.add(hull); hull.add(turret); turret.add(barrel, mg);
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0, .6524); barrel.add(muzzle);
  // 特效尺寸沿用旧中坦（旧模型缩放约 .36）
  const shot = createTankFire({root, recoil: barrel, muzzle, recoilDistance: .09, effectScale: .36});
  const rock = () => {
    const s = shot.status(), t = s.elapsed, k = s.active && t < .48 ? Math.sin(Math.PI * t / .48) * Math.exp(-5 * t) * .03 : 0, y = turret.rotation.y;
    body.rotation.set(-Math.cos(y) * k, 0, Math.sin(y) * k);   // 朝炮口反方向仰
  };
  root.userData.worldSize = true;
  root.userData.exhaust = [[-.191, .352, -.902], [.191, .352, -.902]];
  root.setLod = L => meshes.forEach((m, i) => { m.geometry = A.lods[Math.max(0, Math.min(2, L | 0))][i].geometry; });
  root.setFaction = f => { if (TEAM_TEX[f]) mat.map = A.tex[TEAM_TEX[f]]; };
  root.advanceMotion = () => {}; root.settle = () => {};
  root.setAim = (yawDeg = 0) => { turret.rotation.y = THREE.MathUtils.degToRad(yawDeg); };
  root.fire = () => shot.fire();
  root.updateFire = dt => { const r = shot.update(dt); rock(); return r; };
  root.resetFire = () => { shot.reset(); rock(); };
  root.fireState = () => shot.status();
  return root;
}
