// 1.43 车辆行走部分（车轮 / 履带板 / 履带节 / 负重轮）远景简化。
// 做法：顶点聚类（把顶点按网格量化，落进同一格的合并成一个点，丢掉退化 / 重复的三角形）。
// 只作用于名字像行走部分的网格，车身 / 炮塔 / 炮管不动；原几何保留，换档只是换 mesh.geometry，不重建、不拷贝。
// 每个源几何每档只简化一次（WeakMap 缓存），同型号的车共用。
import * as THREE from 'three';

export const GEAR_RE = /wheel|roll|track|pads|links|tire|tyre|road/i;
// 档位 → 网格细分（越小越粗）：1 档（8~10 格）用 6，2 档（≥ 10 格）用 4
export const GEAR_DIV = [0, 6, 4];
const cache = new WeakMap();

// geo → 简化后的非索引几何（位置 / 法线（平面）/ 颜色（每个三角形沿用原三角形第一个顶点的颜色，不做渐变）/ uv（有就取簇平均））
export function simplifyGeometry(geo, div) {
  const pos = geo.attributes.position, col = geo.attributes.color, uv = geo.attributes.uv, idx = geo.index;
  const n = idx ? idx.count : pos.count;
  geo.computeBoundingBox(); const bb = geo.boundingBox, size = bb.getSize(new THREE.Vector3()), diag = size.length();
  const cell = Math.max(diag / div, 1e-6);
  const key = i => { const vi = idx ? idx.getX(i) : i; return Math.floor((pos.getX(vi) - bb.min.x) / cell) + ',' + Math.floor((pos.getY(vi) - bb.min.y) / cell) + ',' + Math.floor((pos.getZ(vi) - bb.min.z) / cell); };
  const cl = new Map(), vcl = new Int32Array(n), sums = [];   // 簇表：key → 序号；每个簇累计位置 / uv 与个数
  for (let i = 0; i < n; i++) {
    const k = key(i); let c = cl.get(k);
    if (c === undefined) { c = sums.length; cl.set(k, c); sums.push([0, 0, 0, 0, 0, 0]); }
    vcl[i] = c; const vi = idx ? idx.getX(i) : i, s = sums[c];
    s[0] += pos.getX(vi); s[1] += pos.getY(vi); s[2] += pos.getZ(vi); s[3]++;
    if (uv) { s[4] += uv.getX(vi); s[5] += uv.getY(vi); }
  }
  const P = sums.map(s => [s[0] / s[3], s[1] / s[3], s[2] / s[3], s[4] / s[3], s[5] / s[3]]);
  const outP = [], outN = [], outC = [], outUV = [], seen = new Set(), a = new THREE.Vector3(), b = new THREE.Vector3(), c3 = new THREE.Vector3(), nn = new THREE.Vector3(), on = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (let t = 0; t + 2 < n; t += 3) {
    let i0 = vcl[t], i1 = vcl[t + 1], i2 = vcl[t + 2];
    if (i0 === i1 || i1 === i2 || i0 === i2) continue;           // 退化
    const sk = [i0, i1, i2].sort((x, y) => x - y).join(','); if (seen.has(sk)) continue; seen.add(sk);   // 重复（同三个簇）
    a.set(P[i0][0], P[i0][1], P[i0][2]); b.set(P[i1][0], P[i1][1], P[i1][2]); c3.set(P[i2][0], P[i2][1], P[i2][2]);
    nn.copy(e1.subVectors(b, a)).cross(e2.subVectors(c3, a)); if (nn.lengthSq() < 1e-14) continue;
    // 朝向：和原三角形的面法线同向，反了就对调两个顶点
    const v0 = idx ? idx.getX(t) : t, v1 = idx ? idx.getX(t + 1) : t + 1, v2 = idx ? idx.getX(t + 2) : t + 2;
    e1.set(pos.getX(v1) - pos.getX(v0), pos.getY(v1) - pos.getY(v0), pos.getZ(v1) - pos.getZ(v0)); e2.set(pos.getX(v2) - pos.getX(v0), pos.getY(v2) - pos.getY(v0), pos.getZ(v2) - pos.getZ(v0)); on.crossVectors(e1, e2);
    if (nn.dot(on) < 0) { const tmp = i1; i1 = i2; i2 = tmp; nn.negate(); }
    nn.normalize();
    for (const i of [i0, i1, i2]) { outP.push(P[i][0], P[i][1], P[i][2]); outN.push(nn.x, nn.y, nn.z); if (uv) outUV.push(P[i][3], P[i][4]); if (col) outC.push(col.getX(v0), col.getY(v0), col.getZ(v0)); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(outP, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(outN, 3));
  if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(outC, col.itemSize));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(outUV, 2));
  g.computeBoundingBox(); g.computeBoundingSphere(); g.userData.simplified = true;
  return g;
}

const triOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
// 细长的零件（如履带橡胶带）用粗网格会整个塌掉：结果太少就换 2 倍、4 倍细分重试，还是塌就保留原几何
const farOf = (geo, level) => {
  let e = cache.get(geo); if (!e) { e = []; cache.set(geo, e); }
  if (!e[level]) {
    const need = Math.max(8, triOf(geo) * .02); let out = null;
    for (const k of [1, 2, 4]) { const g = simplifyGeometry(geo, GEAR_DIV[level] * k); if (triOf(g) >= need) { out = g; break; } g.dispose(); }
    out = out || geo;
    if (level > 1) { const prev = farOf(geo, level - 1); if (triOf(prev) < triOf(out)) out = prev; }   // 档位越高面数不能反而更多（重试细分可能让粗档比细档多）
    e[level] = out;
  }
  return e[level];
};

// 收集一个模型里的行走部分网格（记下原几何）
export function collectGear(model) {
  const list = [];
  model.traverse(o => { if (o.isMesh && GEAR_RE.test(o.name) && o.geometry && o.geometry.attributes.position && !o.userData.noGearLod) list.push({mesh: o, orig: o.geometry, level: 0}); });
  return list;
}

export function setGearLevel(list, level) {
  for (const g of list) {
    if (g.level === level) continue; g.level = level;
    g.mesh.geometry = level === 0 ? g.orig : farOf(g.orig, level);
  }
}
