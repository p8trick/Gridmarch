// 2.35 占位模型：在现成车体上叠几根几何件，等 Blender 正式模型好了整个删掉。
import * as THREE from 'three';
export function addPlaceholder(model, kind, team) {
  model.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(model), s = box.getSize(new THREE.Vector3()), c = box.getCenter(new THREE.Vector3());
  const alongX = s.x >= s.z, len = Math.max(s.x, s.z), wid = Math.min(s.x, s.z);
  const paint = new THREE.MeshLambertMaterial({color: team === 'blue' ? 0x3d6fb0 : 0xb0473f}), dark = new THREE.MeshLambertMaterial({color: 0x3a3f44});
  const g = new THREE.Group(); g.name = 'placeholder_' + kind;
  const add = (geo, mat, x, y, z, tilt = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.z = tilt; m.castShadow = true; g.add(m); };
  // 局部坐标：+x = 车头
  add(new THREE.BoxGeometry(len * .32, len * .12, wid * .7), paint, -len * .08, len * .06, 0);
  if (kind === 'aa') for (const z of [-.3, -.18, .18, .3]) add(new THREE.BoxGeometry(len * .5, len * .035, len * .035), dark, len * .2, len * .2, z * wid, .5);
  else for (const z of [-.22, .22]) add(new THREE.CylinderGeometry(len * .07, len * .07, len * .62, 8).rotateZ(Math.PI / 2), dark, -len * .02, len * .24, z * wid, .42);
  if (!alongX) g.rotation.y = -Math.PI / 2;
  g.position.set(c.x, box.max.y - len * .04, c.z);
  model.worldToLocal(g.position);
  g.scale.divide(model.getWorldScale(new THREE.Vector3()));
  model.add(g); return model;
}
