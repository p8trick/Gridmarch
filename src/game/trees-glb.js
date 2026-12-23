// 1.93 新树木（Blender，素材 assets/foliage/，14 个模型共用一张调色板）。
// 一个树种一个 InstancedMesh：挤开 / 隐藏只改这棵树的实例矩阵，不需要单独拆出来渲染。
import * as THREE from 'three';
import {loadGlb} from './units/glb-lite.js';

const URL_ = new URL('../../assets/foliage/gridmarch_foliage_pack.glb', import.meta.url).href;
export const TREE_SCALE = 1.25;   // 素材高 .75~1.16，旧树是 1.2~1.8
// 每片相连的树林只用一个主题（不让画面太杂）；权重按出现概率。秋色枫树先不用（金黄 / 赤褐容易和黄、红两队混）
export const THEMES = {
  conifer: [['Tree_Spruce_Tall_A', 38], ['Tree_Spruce_Tall_B', 30], ['Tree_Pine_Compact_A', 24], ['Prop_Forest_StumpRock', 8]],
  broadleaf: [['Tree_Oak_Broad_A', 40], ['Tree_Oak_Broad_B', 30], ['Tree_Birch_Slender_A', 20], ['Prop_Bush_Lush', 10]],
  coast: [['Tree_Umbrella_Pine_A', 36], ['Tree_Umbrella_Pine_B', 28], ['Tree_Pine_Compact_A', 28], ['Prop_Forest_StumpRock', 8]],
};
let A = null, loading = null;
export const glbTreesReady = () => !!A;
export function preloadGlbTrees() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const {scene} = await loadGlb(URL_ + '?v=' + (globalThis.GM_VERSION || 'dev'));
      const geo = {}; let map = null;
      for (const name of new Set(Object.values(THEMES).flat().map(e => e[0]))) {
        let m = null; scene.getObjectByName(name)?.traverse(o => { if (!m && o.isMesh) m = o; });
        if (!m) throw new Error('树木模型缺失 ' + name);
        geo[name] = m.geometry; map = map || m.material.map;
      }
      if (map) { map.magFilter = map.minFilter = THREE.NearestFilter; map.generateMipmaps = false; map.needsUpdate = true; }
      const mat = new THREE.MeshStandardMaterial({map, roughness: .82, metalness: 0});
      const ghost = mat.clone(); ghost.transparent = true; ghost.opacity = .3; ghost.depthWrite = false;
      A = {geo, mat, ghost};
      return true;
    } catch (e) { console.warn('新树木素材加载失败，继续用旧树：', e); loading = null; return false; }
  })());
}
const rnd = (seed, k) => { const x = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };
export function pickTree(theme, seed) {
  const list = THEMES[theme], total = list.reduce((s, e) => s + e[1], 0);
  let r = rnd(seed, 1) * total;
  for (const [name, w] of list) if ((r -= w) <= 0) return name;
  return list[0][0];
}
// 单棵（半透明时显示 / 详细面板特写用）
export const makeGlbTree = name => { const m = new THREE.Mesh(A.geo[name], A.mat); m.castShadow = m.receiveShadow = true; return m; };
export const glbTreeMats = () => ({mat: A.mat, ghost: A.ghost});

// trees: [{sp, seed, cx, cz, yaw, hidden, faded}]
export function createFoliage(scene, trees) {
  const meshes = new Map(), d = new THREE.Object3D(), col = new THREE.Color();
  const counts = {}; for (const t of trees) counts[t.sp] = (counts[t.sp] || 0) + 1;
  for (const [sp, n] of Object.entries(counts)) {
    const m = new THREE.InstancedMesh(A.geo[sp], A.mat, n);
    m.name = 'foliage_' + sp; m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
    scene.add(m); meshes.set(sp, m);
  }
  return {
    meshes,
    update(list, treeK) {
      for (const m of meshes.values()) m.count = 0;
      for (const t of list) {
        if (t.hidden || t.faded) continue;
        const m = meshes.get(t.sp), i = m.count++, s = TREE_SCALE * (.88 + rnd(t.seed, 2) * .24);
        d.position.set(t.cx, 0, t.cz); d.rotation.set(0, t.yaw, 0); d.scale.set(s, s * treeK * (.9 + rnd(t.seed, 3) * .2), s); d.updateMatrix();
        m.setMatrixAt(i, d.matrix);
        const l = .93 + rnd(t.seed, 4) * .14; m.setColorAt(i, col.setRGB(l, l, l));
      }
      for (const m of meshes.values()) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; }
    },
  };
}
