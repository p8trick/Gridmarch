// 1.87 起的 Blender 新建筑：总部（assets/hq/）、1.90 兵工厂（assets/factory/），接口见各目录 README。主楼 + 左右附件，共用一张阵营调色板。
// 窗灯：用 emissiveMap 让全部窗户一起亮灭；大门玻璃的顶点挪到调色板里单独的一个像素（颜色相同、发光图上是黑的），所以大门不亮。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './units/glb-lite.js';

const ROOT = new URL('../../assets/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');   // 换素材时手机不能继续用缓存里的旧文件
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert', neutral: 'neutral'};
// retreat：有单位时主楼后退；push：步兵进驻时附件向两侧挤开；squash：车辆进驻时主楼纵深压到几成（背面不动，楼背离格边太近、退不动时用）
const KIND = {
  hq: {node: 'HQ', neutral: 'arctic', retreat: .2, push: .1},
  factory: {node: 'Factory', neutral: 'neutral', squash: .8, back: -.915, chimney: [.515, 1.62, -.602]},
};
let A = null, loading = null, enabled = true;
export const setGlbHqEnabled = on => { enabled = !!on; };
export const glbHqReady = () => !!A && enabled;

const meshOf = (scene, name) => { let r = null; scene.getObjectByName(name)?.traverse(o => { if (!r && o.isMesh) r = o; }); return r; };
function moveDoorGlass(geo) {
  const p = geo.attributes.position, uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) {
    const x = uv.getX(i) * 64, y = uv.getY(i) * 64;
    if (x < 8 && y >= 16 && y < 24 && Math.abs(p.getX(i)) < .14 && p.getY(i) < .5 && p.getZ(i) > -.2) uv.setXY(i, .5 / 64, 16.5 / 64);
  }
  uv.needsUpdate = true;
}
function emissiveTex() {
  const cv = document.createElement('canvas'); cv.width = cv.height = 64;
  const c = cv.getContext('2d'); c.fillStyle = '#000'; c.fillRect(0, 0, 64, 64);
  c.fillStyle = '#fff'; c.fillRect(0, 16, 8, 8);
  c.fillStyle = '#000'; c.fillRect(0, 16, 1, 1);
  const t = new THREE.CanvasTexture(cv); t.flipY = false; t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false;
  return t;
}
export function preloadGlbHq() {
  if (A) return Promise.resolve(true);
  return loading || (loading = (async () => {
    try {
      const out = {};
      await Promise.all(Object.entries(KIND).map(async ([kind, k]) => {
        const dir = ROOT + kind + '/';
        const [main, props] = await Promise.all([loadGlb(dir + kind + '.glb' + VER), loadGlb(dir + kind + '_props.glb' + VER)]);
        const tex = {};
        await Promise.all([...new Set(Object.values({...TEAM_TEX, neutral: k.neutral}))].map(async v => { tex[v] = await loadTexture(dir + 'tex_' + kind + '_' + v + '.png' + VER); }));
        const body = meshOf(main.scene, k.node + '_Building'), l = meshOf(props.scene, k.node + '_Props_L'), r = meshOf(props.scene, k.node + '_Props_R');
        if (!body || !l || !r) throw new Error(kind + ' 模型节点缺失');
        if (kind === 'hq') moveDoorGlass(body.geometry);
        out[kind] = {body, l, r, tex};
      }));
      out.hq.emissive = emissiveTex(); A = out;
      return true;
    } catch (e) { console.warn('新建筑素材加载失败，继续用旧模型：', e); loading = null; return false; }
  })());
}
export function createGlbHq(owner = 'neutral', kind = 'hq') {
  const k = KIND[kind], src = A[kind], texOf = o => src.tex[TEAM_TEX[o] && o !== 'neutral' ? TEAM_TEX[o] : k.neutral];
  const mat = new THREE.MeshStandardMaterial({map: texOf(owner), roughness: .78, metalness: .05, side: THREE.DoubleSide, ...(src.emissive ? {emissive: 0xffb454, emissiveMap: src.emissive, emissiveIntensity: 0} : {})});
  const part = (s, name) => { const m = new THREE.Mesh(s.geometry, mat); m.name = name; m.position.copy(s.position); m.castShadow = m.receiveShadow = true; return m; };
  const root = new THREE.Group(); root.name = 'bld_' + kind + '_glb';
  const body = part(src.body, 'building'), props = [part(src.l, 'Props_L'), part(src.r, 'Props_R')];
  for (const p of [body, ...props]) p.userData.home = [p.position.x, p.position.z];
  if (k.chimney) { const c = new THREE.Object3D(); c.name = 'chimney_top'; c.position.set(...k.chimney); body.add(c); }   // 挂在主楼下：压扁时冒烟点跟着走
  root.add(body, ...props);
  root.userData.hqGlb = {kind, body, props, mat, moving: [body, ...props], setOwner(o) { mat.map = texOf(o); }};
  return root;
}
// 驻军时的摆放。small = 步兵（附件挤开或原地保留）；车辆 = 附件隐藏
export function layoutHqProps(root, occupied, small) {
  const {kind, body, props} = root.userData.hqGlb, k = KIND[kind];
  const sz = occupied && !small && k.squash ? k.squash : 1, [bx, bz] = body.userData.home;
  body.scale.z = sz;
  body.position.set(bx, 0, bz - (occupied ? k.retreat || 0 : 0) + (k.back || 0) * (1 - sz));
  for (const p of props) {
    const [x, z] = p.userData.home;
    p.visible = !occupied || small;
    p.position.set(x + (occupied && small ? Math.sign(x) * (k.push || 0) : 0), 0, z);
  }
}
