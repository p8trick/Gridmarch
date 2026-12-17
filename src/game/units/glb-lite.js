// 1.69 轻量 glb 加载器（只支持这批步兵素材用到的那部分 glTF 2.0：二进制 glb、骨骼蒙皮、线性插值动画、单张贴图）。
// 仓库里没有 GLTFLoader（vendor 只有 three 本体），而素材格式固定（Blender 导出、无压缩、无扩展），所以不引入整套官方加载器。
// 用法：const asset = await loadGlb(url)  →  {scene, clips, ...}；instantiate(asset) 得到独立的一份（骨骼各自一套，几何 / 材质共用）。
import * as THREE from 'three';

const COMP = {5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array};
const NCOMP = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16};
// 和官方加载器一致：节点名里的 : . / [ ] 会被动画轨道名当成分隔符，所以统一替换掉（mixamorig:Hips → mixamorig_Hips）
const cleanName = n => THREE.PropertyBinding.sanitizeNodeName(String(n || '').replace(/[:]/g, '_'));

function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546C67) throw new Error('glb-lite：不是 glb 文件');
  let off = 12, json = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true), start = off + 8;
    if (type === 0x4E4F534A) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, start, len)));
    else if (type === 0x004E4942) bin = buf.slice(start, start + len);
    off = start + len;
  }
  if (!json || !bin) throw new Error('glb-lite：缺少 JSON 或 BIN 块');
  return {json, bin};
}
function accessor(j, bin, idx) {
  const a = j.accessors[idx], v = j.bufferViews[a.bufferView], C = COMP[a.componentType], n = NCOMP[a.type], bytes = C.BYTES_PER_ELEMENT;
  const base = (v.byteOffset || 0) + (a.byteOffset || 0), stride = v.byteStride || n * bytes;
  if (stride === n * bytes) {
    const copy = bin.slice(base, base + a.count * n * bytes);   // slice：保证对齐（buffer 里的偏移不一定是元素大小的整数倍）
    return {array: new C(copy), itemSize: n, normalized: !!a.normalized};
  }
  const out = new C(a.count * n), src = new DataView(bin);
  const get = {5126: 'getFloat32', 5123: 'getUint16', 5121: 'getUint8', 5125: 'getUint32', 5122: 'getInt16', 5120: 'getInt8'}[a.componentType];
  for (let i = 0; i < a.count; i++) for (let k = 0; k < n; k++) out[i * n + k] = src[get](base + i * stride + k * bytes, true);
  return {array: out, itemSize: n, normalized: !!a.normalized};
}
async function loadImage(j, bin, texIdx) {
  const img = j.images[j.textures[texIdx].source], v = j.bufferViews[img.bufferView];
  const blob = new Blob([bin.slice(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength)], {type: img.mimeType || 'image/png'});
  const bmp = await createImageBitmap(blob, {imageOrientation: 'none', premultiplyAlpha: 'none'});   // glTF 贴图不翻转（flipY = false）
  const t = new THREE.Texture(bmp); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.magFilter = THREE.NearestFilter; t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}

export async function loadGlb(url) {
  const res = await fetch(url); if (!res.ok) throw new Error('glb-lite：加载失败 ' + url + ' ' + res.status);
  const {json: j, bin} = parseGlb(await res.arrayBuffer());
  // 材质（只取 baseColorTexture 和 baseColorFactor；步兵是平涂贴图 + 不光滑）
  const materials = [];
  for (const m of j.materials || []) {
    const pbr = m.pbrMetallicRoughness || {}, mat = new THREE.MeshStandardMaterial({color: 0xffffff, roughness: 1, metalness: 0});
    if (pbr.baseColorTexture) mat.map = await loadImage(j, bin, pbr.baseColorTexture.index);
    if (pbr.baseColorFactor) mat.color.setRGB(pbr.baseColorFactor[0], pbr.baseColorFactor[1], pbr.baseColorFactor[2], THREE.LinearSRGBColorSpace);
    mat.name = m.name || ''; materials.push(mat);
  }
  const geoms = (j.meshes || []).map(m => m.primitives.map(p => {
    const g = new THREE.BufferGeometry();
    for (const [k, name] of [['POSITION', 'position'], ['NORMAL', 'normal'], ['TEXCOORD_0', 'uv'], ['COLOR_0', 'color']]) {
      if (p.attributes[k] === undefined) continue; const a = accessor(j, bin, p.attributes[k]); g.setAttribute(name, new THREE.BufferAttribute(a.array, a.itemSize, a.normalized));
    }
    if (p.attributes.JOINTS_0 !== undefined) { const a = accessor(j, bin, p.attributes.JOINTS_0); g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint16Array(a.array), 4)); }
    if (p.attributes.WEIGHTS_0 !== undefined) {
      const a = accessor(j, bin, p.attributes.WEIGHTS_0); let w = a.array;
      if (!(w instanceof Float32Array)) { const d = w instanceof Uint8Array ? 255 : 65535; w = Float32Array.from(w, x => x / d); }
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
    }
    if (p.indices !== undefined) { const a = accessor(j, bin, p.indices); g.setIndex(new THREE.BufferAttribute(a.array, 1)); }
    return {geometry: g, material: materials[p.material ?? 0]};
  }));
  // 节点树
  const boneSet = new Set(); for (const s of j.skins || []) for (const i of s.joints) boneSet.add(i);
  const objs = j.nodes.map((n, i) => {
    let o;
    if (boneSet.has(i)) o = new THREE.Bone();
    else if (n.mesh !== undefined) {
      const prims = geoms[n.mesh];
      const mk = ({geometry, material}) => n.skin !== undefined ? new THREE.SkinnedMesh(geometry, material) : new THREE.Mesh(geometry, material);
      if (prims.length === 1) o = mk(prims[0]); else { o = new THREE.Group(); for (const p of prims) o.add(mk(p)); }
    } else o = new THREE.Group();
    o.name = cleanName(n.name); o.userData.rawName = n.name;
    if (n.matrix) o.applyMatrix4(new THREE.Matrix4().fromArray(n.matrix));
    else { if (n.translation) o.position.fromArray(n.translation); if (n.rotation) o.quaternion.fromArray(n.rotation); if (n.scale) o.scale.fromArray(n.scale); }
    return o;
  });
  j.nodes.forEach((n, i) => { for (const c of n.children || []) objs[i].add(objs[c]); });
  const scene = new THREE.Group(); scene.name = 'glb'; for (const i of j.scenes[j.scene || 0].nodes) scene.add(objs[i]);
  scene.updateMatrixWorld(true);
  // 蒙皮
  j.nodes.forEach((n, i) => {
    if (n.skin === undefined) return;
    const s = j.skins[n.skin], bones = s.joints.map(k => objs[k]);
    const ibm = s.inverseBindMatrices !== undefined ? accessor(j, bin, s.inverseBindMatrices).array : null;
    const inv = bones.map((_, k) => ibm ? new THREE.Matrix4().fromArray(ibm, k * 16) : new THREE.Matrix4());
    // glTF 规范：蒙皮网格自己的节点变换被忽略，顶点完全由关节矩阵 × 逆绑定矩阵决定。素材里网格挂在旋转过的 Armature 下，
    // 所以绑定矩阵用单位阵（不能用 mesh.matrixWorld，否则顶点会先被 Armature 的 90° 旋转多转一道）；attached 模式下 three 会用网格当前的世界矩阵的逆把网格自身变换抵消掉。
    const apply = m => { if (m.isSkinnedMesh) m.bind(new THREE.Skeleton(bones, inv), new THREE.Matrix4()); };
    if (objs[i].isSkinnedMesh) apply(objs[i]); else objs[i].children.forEach(apply);
  });
  // 动画：只做 translation / rotation / scale 的线性（或阶梯）插值
  const clips = (j.animations || []).map(an => {
    const tracks = [];
    for (const ch of an.channels) {
      const smp = an.samplers[ch.sampler], node = objs[ch.target.node]; if (!node) continue;
      const times = accessor(j, bin, smp.input).array, vals = accessor(j, bin, smp.output).array, path = ch.target.path;
      const prop = {translation: 'position', rotation: 'quaternion', scale: 'scale'}[path]; if (!prop) continue;
      const T = path === 'rotation' ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
      const tr = new T(node.name + '.' + prop, Float32Array.from(times), Float32Array.from(vals));
      if (smp.interpolation === 'STEP') tr.setInterpolation(THREE.InterpolateDiscrete);
      tracks.push(tr);
    }
    return new THREE.AnimationClip(an.name, -1, tracks);
  });
  const stats = {tris: 0, bones: boneSet.size}; scene.traverse(o => { if (o.isMesh) stats.tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3; });
  return {scene, clips, materials, stats};
}

// 每个单位一份独立骨骼（几何 / 材质共用）。官方 SkeletonUtils.clone 的同一套做法：按遍历顺序一一对应
export function instantiate(asset) {
  const src = asset.scene, dst = src.clone(true), a = [], b = [];
  src.traverse(o => a.push(o)); dst.traverse(o => b.push(o));
  dst.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const so = a[b.indexOf(o)], sk = so.skeleton, bones = sk.bones.map(x => b[a.indexOf(x)]);
    o.skeleton = new THREE.Skeleton(bones, sk.boneInverses); o.bind(o.skeleton, new THREE.Matrix4());
  });
  return dst;
}

// 阵营贴图（独立 png，平涂调色板：最近邻采样、不生成 mipmap、不翻转）
export async function loadTexture(url) {
  const res = await fetch(url); if (!res.ok) throw new Error('glb-lite：贴图加载失败 ' + url);
  const bmp = await createImageBitmap(await res.blob(), {imageOrientation: 'none', premultiplyAlpha: 'none'});
  const tex = new THREE.Texture(bmp); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true; return tex;
}
