// 1.38 把一个组里「建好后再也不动」的小网格按材质合成一个大网格：每个网格是一次绘制调用，手机上绘制调用往往比三角形更先成为瓶颈
// （种子 1 的道路拆成 52 个小网格，只有 964 个三角形，主画面 + 阴影共占约 100 次绘制调用）。
// 只处理普通网格（不处理实例化网格 / 蒙皮）；位置按「相对这个组」的矩阵烘进几何，法线跟着变，颜色（顶点色）原样带上；合并后组本身的变换不变。
import * as THREE from 'three';

export function mergeStaticGroup(group, {castShadow, name} = {}) {
  group.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(group.matrixWorld).invert(), byMat = new Map(), all = [];
  group.traverse(o => { if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh) return; all.push(o); (byMat.get(o.material) || byMat.set(o.material, []).get(o.material)).push(o); });
  const merged = [], v = new THREE.Vector3(), m4 = new THREE.Matrix4(), nm = new THREE.Matrix3();
  for (const [mat, meshes] of byMat) {
    let n = 0; for (const m of meshes) n += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count;
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3).fill(1); let o = 0;
    for (const m of meshes) {
      const g = m.geometry, P = g.attributes.position, N = g.attributes.normal, C = g.attributes.color, I = g.index, cnt = I ? I.count : P.count;
      m4.multiplyMatrices(inv, m.matrixWorld); nm.getNormalMatrix(m4);
      for (let k = 0; k < cnt; k++, o++) {
        const i = I ? I.getX(k) : k;
        v.fromBufferAttribute(P, i).applyMatrix4(m4); pos[o * 3] = v.x; pos[o * 3 + 1] = v.y; pos[o * 3 + 2] = v.z;
        if (N) { v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor[o * 3] = v.x; nor[o * 3 + 1] = v.y; nor[o * 3 + 2] = v.z; }
        if (C) { col[o * 3] = C.getX(i); col[o * 3 + 1] = C.getY(i); col[o * 3 + 2] = C.getZ(i); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    const mesh = new THREE.Mesh(g, mat); mesh.name = name || group.name + '_merged'; mesh.receiveShadow = meshes.some(m => m.receiveShadow); mesh.castShadow = castShadow ?? meshes.some(m => m.castShadow);
    merged.push(mesh);
  }
  for (const c of [...group.children]) group.remove(c);
  for (const o of all) o.geometry.dispose();
  for (const m of merged) group.add(m);
  return {before: all.length, after: merged.length};
}
