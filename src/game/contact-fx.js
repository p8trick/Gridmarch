// 光影增强（1.52）：① 接触阴影 ② 冷暖对比光。只在主画面那一次 render 里生效（begin / end），兵工厂转台 / 详细面板不受影响。
//  · 建筑 / 树 / 山脚：按实际占地画进一张「地面暗影贴图」，受光材质按世界坐标采样（见 cloud-fx.js 的 AO 段），离地越高越淡；不加网格、不加绘制调用。
//    建筑缩放部件、树让位时贴图重画（最多约 3 次/秒检查一次）。
//  · 单位：会移动，用一个实例化软圆片（1 次绘制调用）跟着走；山 / 河 / 沼泽 / 涉水格不画。
import * as THREE from 'three';
import {CU} from './cloud-fx.js';

const PPU = 24;   // 贴图每个世界单位的像素数
export function createContactFx({scene, map, buildings, trees, hills, units, sun, hemi, noBlob}) {
  const x0 = map.x[0] * 2 - 1, z0 = map.z[0] * 2 - 1, w = (map.x[1] - map.x[0]) * 2 + 2, h = (map.z[1] - map.z[0]) * 2 + 2;
  const cv = document.createElement('canvas'); cv.width = Math.round(w * PPU); cv.height = Math.round(h * PPU);
  const g = cv.getContext('2d'), tex = new THREE.CanvasTexture(cv);
  tex.flipY = false; tex.colorSpace = THREE.NoColorSpace; tex.generateMipmaps = false; tex.minFilter = THREE.LinearFilter;
  CU.uAoTex.value = tex; CU.uAoBox.value.set(x0, z0, 1 / w, 1 / h);

  // 单位脚下软影
  const bc = document.createElement('canvas'); bc.width = bc.height = 64;
  { const c = bc.getContext('2d'), r = c.createRadialGradient(32, 32, 4, 32, 32, 32); r.addColorStop(0, '#fff'); r.addColorStop(.55, '#aaa'); r.addColorStop(1, '#000'); c.fillStyle = r; c.fillRect(0, 0, 64, 64); }
  const MAX = 96, blobs = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({color: 0x0c1422, alphaMap: new THREE.CanvasTexture(bc), transparent: true, opacity: .5, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2}), MAX);
  blobs.name = 'contact_blobs'; blobs.frustumCulled = false; blobs.raycast = () => {}; blobs.visible = false; blobs.count = 0; scene.add(blobs);

  const shown = o => { for (let p = o; p; p = p.parent) if (!p.visible) return false; return true; };
  let parts = null;
  const bldParts = () => parts || (parts = buildings.flatMap(b => { const a = []; b.visual.traverse(o => { if (o.isMesh && !o.isInstancedMesh) a.push(o); }); return a; }));
  // 只算落地且有高度的实体部件（地坪、道路、发光片、屋顶上转的东西都不算——它们动了不该触发重画）
  const grounded = m => {
    if (!shown(m) || m.material.transparent) return false;
    if (!m.geometry.boundingBox) m.geometry.computeBoundingBox();
    box.copy(m.geometry.boundingBox).applyMatrix4(m.matrixWorld);
    return box.min.y <= .25 && box.max.y - box.min.y >= .12;
  };
  const q = v => Math.round(v * 20);   // 量化到 .05：小幅微动不重画
  const signature = () => {
    let s = 0, i = 0;
    for (const m of bldParts()) { i++; if (!grounded(m)) continue; const e = m.matrixWorld.elements; s += i * (q(e[0]) * 3 + q(e[5]) * 5 + q(e[12]) * 7 + q(e[13]) * 11 + q(e[14]) * 13 + 1); }
    for (const t of trees) { i++; if (!t.hidden) s += i * (t.cx * 17 + t.cz * 19 + 1) * .01; }
    return Math.round(s);
  };
  const OFF = 4096, box = new THREE.Box3();
  // 画一个软边形状：形状本体画到画布外，只留它的投影（shadowBlur 在 iOS Safari 上可用，ctx.filter 不可用）
  const soft = (alpha, blur, m, draw) => {
    g.save(); g.shadowColor = `rgba(255,255,255,${alpha})`; g.shadowBlur = blur * PPU; g.shadowOffsetX = OFF;
    g.setTransform(m[0], m[1], m[2], m[3], m[4] - OFF, m[5]); g.fillStyle = '#fff'; g.beginPath(); draw(); g.fill(); g.restore();
  };
  const disc = (x, z, r, alpha, blur) => soft(alpha, blur, [PPU, 0, 0, PPU, -x0 * PPU, -z0 * PPU], () => g.arc(x, z, r, 0, Math.PI * 2));
  function paint() {
    g.setTransform(1, 0, 0, 1, 0, 0); g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, cv.width, cv.height);
    g.globalCompositeOperation = 'lighten';   // 重叠处取最深，不越叠越黑
    for (const m of bldParts()) {
      if (!grounded(m)) continue;
      const b = m.geometry.boundingBox, e = m.matrixWorld.elements;
      soft(.85, .34, [e[0] * PPU, e[2] * PPU, e[8] * PPU, e[10] * PPU, (e[12] - x0) * PPU, (e[14] - z0) * PPU], () => g.rect(b.min.x, b.min.z, b.max.x - b.min.x, b.max.z - b.min.z));
    }
    for (const t of trees) if (!t.hidden) disc(t.cx, t.cz, .26, .8, .42);
    for (const m of hills.values()) disc(m.hill.position.x, m.hill.position.z, .86, .7, .5);
    tex.needsUpdate = true; paints++;
  }

  const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = new THREE.Vector3(), S = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0);
  function placeBlobs() {
    let n = 0;
    for (const u of units) {
      if (n >= MAX || u.dying || !shown(u.holder) || noBlob(u)) continue;
      const p = u.holder.position;
      Q.setFromAxisAngle(UP, u.holder.rotation.y); P.set(p.x, p.y + .015, p.z); S.set((u.fw || 1) * 1.35, 1, (u.fl || 1) * 1.35);
      blobs.setMatrixAt(n++, M.compose(P, Q, S));
    }
    blobs.count = n; blobs.instanceMatrix.needsUpdate = true;
  }

  const base = {sun: sun.color.clone(), sky: hemi.color.clone(), ground: hemi.groundColor.clone()};
  const warm = {sun: new THREE.Color(0xffedca), sky: new THREE.Color(0xc2d6ff), ground: new THREE.Color(0x586a68)};
  let on = true, paints = 0, sig = null, last = -1e9, ki = null;
  return {
    setOn(v) { on = !!v; },
    begin(dim) {
      if (!on) return;
      const now = performance.now();
      if (now - last > 300) { last = now; scene.updateMatrixWorld(); const s = signature(); if (s !== sig) { sig = s; paint(); } }
      placeBlobs(); blobs.visible = true;
      CU.uAoK.value = .8 * dim;
      sun.color.copy(warm.sun); hemi.color.copy(warm.sky); hemi.groundColor.copy(warm.ground);
      ki = [sun.intensity, hemi.intensity]; sun.intensity *= 1.06; hemi.intensity *= .92;
    },
    end() {
      blobs.visible = false; CU.uAoK.value = 0;
      if (!ki) return;
      sun.color.copy(base.sun); hemi.color.copy(base.sky); hemi.groundColor.copy(base.ground); [sun.intensity, hemi.intensity] = ki; ki = null;
    },
    info: () => ({on, blobs: blobs.count, sig, paints}),
  };
}
