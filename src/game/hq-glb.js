// 1.87 新总部（Blender，素材在 assets/hq/，接口见 assets/hq/README.md）：主楼 + 左右围墙 / 树，共用一张阵营调色板。
// 窗灯：用 emissiveMap 让全部窗户一起亮灭；大门玻璃的顶点挪到调色板里单独的一个像素（颜色相同、发光图上是黑的），所以大门不亮。
import * as THREE from 'three';
import {loadGlb, loadTexture} from './units/glb-lite.js';

const BASE = new URL('../../assets/hq/', import.meta.url).href;
const VER = '?v=' + (globalThis.GM_VERSION || 'dev');   // 换素材时手机不能继续用缓存里的旧文件
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert', neutral: 'arctic'};
const RETREAT = .2;   // 有单位时主楼后退的距离（楼背面离格边约 .25）
const PUSH = .1;   // 步兵进驻时围墙 / 树向两侧挤开的距离（再大就出格）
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
      const [hq, props] = await Promise.all([loadGlb(BASE + 'hq.glb' + VER), loadGlb(BASE + 'hq_props.glb' + VER)]);
      const tex = {}; await Promise.all([...new Set(Object.values(TEAM_TEX))].map(async v => { tex[v] = await loadTexture(BASE + 'tex_hq_' + v + '.png' + VER); }));
      const body = meshOf(hq.scene, 'HQ_Building'), l = meshOf(props.scene, 'HQ_Props_L'), r = meshOf(props.scene, 'HQ_Props_R');
      if (!body || !l || !r) throw new Error('总部模型节点缺失');
      moveDoorGlass(body.geometry);
      A = {body, l, r, tex, emissive: emissiveTex()};
      return true;
    } catch (e) { console.warn('新总部素材加载失败，继续用旧模型：', e); loading = null; return false; }
  })());
}
export function createGlbHq(owner = 'neutral') {
  const mat = new THREE.MeshStandardMaterial({map: A.tex[TEAM_TEX[owner]], roughness: .78, metalness: .05, side: THREE.DoubleSide, emissive: 0xffb454, emissiveMap: A.emissive, emissiveIntensity: 0});
  const part = (src, name) => { const m = new THREE.Mesh(src.geometry, mat); m.name = name; m.position.copy(src.position); m.castShadow = m.receiveShadow = true; return m; };
  const root = new THREE.Group(); root.name = 'bld_hq_glb';
  const body = part(A.body, 'building'), props = [part(A.l, 'HQ_Props_L'), part(A.r, 'HQ_Props_R')];
  for (const p of [body, ...props]) p.userData.home = [p.position.x, p.position.z];
  root.add(body, ...props);
  root.userData.hqGlb = {
    body, props, mat, moving: [body, ...props],
    setOwner(o) { mat.map = A.tex[TEAM_TEX[o] || 'arctic']; },
  };
  return root;
}
// 驻军时附件的摆放：步兵 = 向两侧挤开；车辆（或关掉了「挤开」）= 隐藏
export function layoutHqProps(root, occupied, small) {
  const body = root.userData.hqGlb.body, [bx, bz] = body.userData.home;
  body.position.set(bx, 0, bz - (occupied ? RETREAT : 0));
  for (const p of root.userData.hqGlb.props) {
    const [x, z] = p.userData.home;
    p.visible = !occupied || small;
    p.position.set(x + (occupied && small ? Math.sign(x) * PUSH : 0), 0, z);
  }
}
