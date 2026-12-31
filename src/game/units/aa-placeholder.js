// 2.36 防空炮 / 防空导弹车占位模型：纯代码几何拼装，接口与轻坦一致（炮塔可转、能开火）。Blender 模型好了整个删掉。
// 单位 = 世界单位，车头朝 +z，脚底 y = 0。
import * as THREE from 'three';
import {createTankFire} from '../../art/units/artillery/shared/tank-fire.js';

const TEAM = {blue: 0x5b83b5, red: 0xb5544a, green: 0x5f8f58, yellow: 0xbd9b4a};
const box = (w, h, d, x, y, z, c, rx = 0) => [new THREE.BoxGeometry(w, h, d), x, y, z, c, rx];
const cyl = (r, len, x, y, z, c, axis = 'z', seg = 10, rx = 0) => {
  const g = new THREE.CylinderGeometry(r, r, len, seg);
  if (axis === 'z') g.rotateX(Math.PI / 2); else if (axis === 'x') g.rotateZ(Math.PI / 2);
  return [g, x, y, z, c, rx];
};
function merge(parts, mat) {   // 多个几何件合成一个网格（顶点色）
  const pos = [], nor = [], col = [], c = new THREE.Color();
  for (const [g, x, y, z, color, rx] of parts) {
    const n = g.toNonIndexed(); n.rotateX(rx); n.translate(x, y, z); c.set(color);
    pos.push(...n.attributes.position.array); nor.push(...n.attributes.normal.array);
    for (let i = 0; i < n.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  for (const [k, a] of [['position', pos], ['normal', nor], ['color', col]]) out.setAttribute(k, new THREE.Float32BufferAttribute(a, 3));
  const m = new THREE.Mesh(out, mat); m.castShadow = true; return m;
}

export function createPlaceholder(kind, team) {
  const paint = TEAM[team] || TEAM.yellow, light = new THREE.Color(paint).offsetHSL(0, 0, .09).getHex(), dark = 0x33383c, steel = 0x6d747a, glass = 0x9fc4d6;
  const mat = new THREE.MeshStandardMaterial({vertexColors: true, roughness: .78, metalness: .08, flatShading: true});
  const aa = kind === 'aa', hullParts = [], tur = [], gun = [];
  if (aa) {   // 履带底盘
    for (const s of [-1, 1]) {
      hullParts.push(box(.22, .24, 1.5, s * .37, .15, 0, dark), box(.28, .05, 1.64, s * .37, .34, 0, paint));
      for (let i = 0; i < 5; i++) hullParts.push(cyl(.1, .24, s * .38, .12, -.6 + i * .3, steel, 'x'));
    }
    hullParts.push(box(.54, .2, 1.56, 0, .3, 0, paint), box(.74, .14, 1.36, 0, .43, -.04, paint), box(.6, .08, .26, 0, .45, .7, light, .3));
    tur.push(cyl(.3, .08, 0, .04, 0, dark, 'y', 12), box(.58, .26, .62, 0, .2, -.05, paint), box(.4, .06, .36, 0, .36, -.1, light),
      cyl(.04, .2, 0, .46, -.28, steel, 'y', 6), cyl(.15, .04, 0, .58, -.28, light, 'z', 12));   // 雷达盘
    for (const x of [-.39, -.31, .31, .39]) gun.push(cyl(.028, .8, x, 0, .34, dark, 'z', 8), cyl(.042, .1, x, 0, .76, steel, 'z', 8));
    for (const s of [-1, 1]) gun.push(box(.18, .16, .36, s * .35, 0, -.06, light));
  } else {   // 轮式底盘 + 驾驶室 + 双联发射筒
    for (const s of [-1, 1]) for (const z of [-.6, -.18, .55]) hullParts.push(cyl(.17, .16, s * .37, .17, z, dark, 'x', 12), cyl(.08, .18, s * .37, .17, z, steel, 'x', 8));
    hullParts.push(box(.56, .14, 1.7, 0, .28, 0, dark), box(.78, .1, 1.02, 0, .4, -.34, paint),
      box(.76, .4, .5, 0, .55, .6, paint), box(.66, .16, .02, 0, .64, .855, glass), box(.68, .05, .4, 0, .77, .58, light));
    tur.push(cyl(.24, .1, 0, .05, 0, dark, 'y', 12), box(.2, .22, .26, 0, .19, 0, paint));
    for (const x of [-.2, .2]) gun.push(cyl(.13, 1.05, x, 0, .08, light, 'z', 10), cyl(.14, .06, x, 0, .6, dark, 'z', 10), cyl(.09, .1, x, 0, .66, 0xd8d8d0, 'z', 10));
  }
  const root = new THREE.Group(); root.name = 'placeholder_' + kind;
  const body = new THREE.Group(); root.add(body);
  const hull = merge(hullParts, mat), turret = merge(tur, mat), barrel = merge(gun, mat);
  turret.position.set(0, aa ? .5 : .45, aa ? -.08 : -.42); barrel.position.set(0, aa ? .24 : .36, 0); barrel.rotation.x = aa ? -.5 : -.38;
  body.add(hull); hull.add(turret); turret.add(barrel);
  const muzzle = new THREE.Object3D(); muzzle.position.set(aa ? .35 : .2, 0, aa ? .82 : .72); barrel.add(muzzle);
  const shot = createTankFire({root, recoil: barrel, muzzle, recoilDistance: .05, effectScale: .28});
  root.userData.worldSize = true;
  root.userData.exhaust = [[-.2, .35, -.85], [.2, .35, -.85]];
  root.setLod = () => {}; root.setFaction = () => {}; root.advanceMotion = () => {}; root.settle = () => {};
  root.setAim = (yawDeg = 0) => { turret.rotation.y = THREE.MathUtils.degToRad(yawDeg); };
  root.fire = () => shot.fire(); root.updateFire = dt => shot.update(dt); root.resetFire = () => shot.reset(); root.fireState = () => shot.status();
  return root;
}
