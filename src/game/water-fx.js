// 1.31 海水动画（纯着色器，不动几何）：
//  · 海：烤在顶点色里的白色泡沫线慢慢明暗闪烁（每处相位不同、带漂移）+ 几片柔和的亮斑缓缓漂移
//  · 浅滩：一道浪线从海里推向岸边、到岸边化开（周期约 7 秒，沿岸错开相位）+ 沙滩上一条「湿沙带」随潮位慢慢上下（周期约 12 秒）
//  · 断崖：崖脚一圈白沫轻轻起伏
//  · 海浪推进（画质菜单开关，默认关）：远离岸边的海面上有斜向的浪峰线缓缓推进
// 做法：水面网格（名叫 water）的顶点加属性 aWf = (到最近浅滩岸线的距离, 到最近断崖岸线的距离, 本格类型)；
// 岸线 = 水面网格只被一个三角形用到的边（只统计落在浅滩 / 断崖格里的，海里没有假边界）。沙滩（terrain_surface）的浅滩格顶点加 aBeach。
// 材质克隆后用 onBeforeCompile 注入，所有量都乘 uAct：uAct = 0（待机动画关）时画面和 1.30 完全一样。
import * as THREE from 'three';

const CAP = 1.0;          // 距离封顶（世界单位）；超过 1.0 就当作「离岸很远」
const BUCKET = 1.0;       // 岸线线段的空间桶大小
const bkey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

export function createWaterFx(water) {
  const fx = {on: false, vis: true, boxes: [], mats: [], stats: null, u: {uTime: {value: 0}, uAct: {value: 0}, uWave: {value: 0}}};
  let wm = null, tm = null;
  water.group.traverse(o => { if (!o.isMesh) return; if (o.name === 'water') wm = o; else if (o.name === 'terrain_surface') tm = o; });
  if (!wm) return fx;
  const typeAt = (x, z) => water.typeAt(Math.round(x / 2), Math.round(z / 2));
  const P = wm.geometry.attributes.position, I = wm.geometry.index, n = P.count;

  // 1) 岸线：只被一个三角形用到的边（按位置去重），且中点在浅滩 / 断崖格里
  const q = v => Math.round(v * 1000), ids = new Map(), pts = [];
  const vid = i => { const k = q(P.getX(i)) + ',' + q(P.getY(i)) + ',' + q(P.getZ(i)); let v = ids.get(k); if (v === undefined) { v = pts.length; ids.set(k, v); pts.push([P.getX(i), P.getZ(i)]); } return v; };
  const edges = new Map(), nt = (I ? I.count : n) / 3;
  for (let t = 0; t < nt; t++) {
    const a = [0, 1, 2].map(k => vid(I ? I.getX(t * 3 + k) : t * 3 + k));
    for (let k = 0; k < 3; k++) { const A = a[k], B = a[(k + 1) % 3]; if (A === B) continue; const key = A < B ? A * 1048576 + B : B * 1048576 + A, e = edges.get(key); if (e) e.n++; else edges.set(key, {n: 1, A, B}); }
  }
  const segs = [], buckets = new Map();
  for (const e of edges.values()) {
    if (e.n !== 1) continue;
    const a = pts[e.A], b = pts[e.B], ty = typeAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), kind = ty === 'shoal' ? 0 : ty === 'cliff' ? 1 : -1;
    if (kind < 0) continue;
    const idx = segs.length; segs.push({ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], kind});
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]), steps = Math.max(1, Math.ceil(len / .3)), used = new Set();
    for (let s = 0; s <= steps; s++) { const x = a[0] + (b[0] - a[0]) * s / steps, z = a[1] + (b[1] - a[1]) * s / steps, k = bkey(Math.floor(x / BUCKET), Math.floor(z / BUCKET)); if (used.has(k)) continue; used.add(k); (buckets.get(k) || buckets.set(k, []).get(k)).push(idx); }
  }
  fx.stats = {segments: segs.length, shoal: segs.filter(s => s.kind === 0).length, cliff: segs.filter(s => s.kind === 1).length};
  if (!segs.length) return fx;

  // 2) 每个顶点到最近浅滩 / 断崖岸线的距离
  const dist = (x, z, g) => { const L = g.dx * g.dx + g.dz * g.dz, t = L ? Math.max(0, Math.min(1, ((x - g.ax) * g.dx + (z - g.az) * g.dz) / L)) : 0, qx = g.ax + t * g.dx - x, qz = g.az + t * g.dz - z; return Math.hypot(qx, qz); };
  const wf = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const x = P.getX(i), z = P.getZ(i), ix = Math.floor(x / BUCKET), iz = Math.floor(z / BUCKET);
    let d0 = CAP, d1 = CAP;
    for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
      const list = buckets.get(bkey(ix + dx, iz + dz)); if (!list) continue;
      for (const s of list) { const g = segs[s], d = dist(x, z, g); if (g.kind === 0) { if (d < d0) d0 = d; } else if (d < d1) d1 = d; }
    }
    const ty = typeAt(x, z);
    wf[i * 3] = d0; wf[i * 3 + 1] = d1; wf[i * 3 + 2] = ty === 'shoal' ? 1 : ty === 'cliff' ? 2 : 0;
  }
  wm.geometry.setAttribute('aWf', new THREE.BufferAttribute(wf, 3));

  const u = fx.u;
  const patch = (mat, key, vert, frag) => {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vert.decl).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert.main);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAct;\nuniform float uWave;\n' + frag.decl).replace('#include <color_fragment>', '#include <color_fragment>\n' + frag.main);
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  };

  // 3) 水面着色器
  const wmat = wm.material.clone();
  patch(wmat, 'waterfx1-water',
    {decl: 'attribute vec3 aWf;\nvarying vec3 vWf;\nvarying vec3 vWP;', main: 'vWf = aWf;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'},
    {decl: 'varying vec3 vWf;\nvarying vec3 vWP;', main: `
      {
        vec2 p = vWP.xz; float t = uTime, A = uAct;
        float ds = vWf.x, dc = vWf.y;
        // 泡沫线闪烁：烤在顶点色里的白色（红通道高）按位置错开相位明暗，并带一点漂移
        float foamK = smoothstep(.22, .72, diffuseColor.r);
        float tw = .5 + .5 * sin(t * 1.25 + p.x * 1.9 + p.y * 1.5 + sin(p.x * .8 - p.y * 1.1) * 2.0);
        vec3 dim = mix(diffuseColor.rgb, vec3(.04, .46, .78), .72);
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(dim, diffuseColor.rgb, clamp(.2 + .8 * tw, 0., 1.)), foamK * A);
        // 柔和亮斑缓缓漂移
        diffuseColor.rgb += A * .032 * sin(p.x * .9 + t * .35) * sin(p.y * .8 - t * .28);
        // 浅滩：浪线从海里推向岸边（锯齿相位，沿岸错开），到岸边化开；潮位慢慢涨落带动浪线终点
        float tide = .5 + .5 * sin(t * .52);
        float ph = fract(t / 7.0 + .16 * sin(p.x * 1.3 + p.y * 1.7) + .08 * sin(p.x * 3.1 - p.y * 2.3));
        float crest = .46 * (1. - ph) + .012 + .035 * tide;
        float life = smoothstep(.0, .14, ph) * (1. - smoothstep(.78, 1., ph));
        float line = smoothstep(.05, .0, abs(ds - crest)) + .35 * smoothstep(.13, .0, ds - crest) * step(crest, ds);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.94, 1., 1.), clamp(line * life, 0., 1.) * .62 * A * step(ds, .95));
        // 断崖：崖脚一圈白沫轻轻起伏
        float pulse = .62 + .38 * sin(t * 1.5 + p.x * 3.0 + p.y * 2.4);
        float cf = smoothstep(.17, .0, dc) * pulse + .5 * smoothstep(.03, .0, abs(dc - .13 - .035 * sin(t * 1.2 + p.x * 2.0)));
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.93, 1., 1.), clamp(cf, 0., 1.) * .5 * A * step(dc, .95));
        // 海浪推进（画质开关）：远离岸边的海面上斜向浪峰线
        float far = smoothstep(.12, .5, min(ds, dc));
        float bw = sin(dot(p, vec2(.7, .55)) * 1.35 - t * 1.1 + sin(dot(p, vec2(-.5, .8)) * .8) * 1.2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .96, 1.), smoothstep(.9, 1., bw) * .5 * far * uWave * A);
      }`});
  wm.material = wmat; fx.mats.push(wmat);
  wm.geometry.computeBoundingBox(); fx.boxes.push(wm.geometry.boundingBox.clone());

  // 4) 沙滩着色器：浅滩格的沙滩顶点带 aBeach，低于潮位的部分变深（湿沙），潮位约 12 秒涨落一次
  if (tm) {
    const TP = tm.geometry.attributes.position, nb = TP.count, bf = new Float32Array(nb);
    for (let i = 0; i < nb; i++) bf[i] = typeAt(TP.getX(i), TP.getZ(i)) === 'shoal' ? 1 : 0;
    tm.geometry.setAttribute('aBeach', new THREE.BufferAttribute(bf, 1));
    const tmat = tm.material.clone();
    patch(tmat, 'waterfx1-beach',
      {decl: 'attribute float aBeach;\nvarying float vBeach;\nvarying float vWY;', main: 'vBeach = aBeach;\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;'},
      {decl: 'varying float vBeach;\nvarying float vWY;', main: `
        if (vBeach > .5) {
          float lvl = -.3 + .02 + .07 * (.5 + .5 * sin(uTime * .52));
          float wet = 1. - smoothstep(lvl - .02, lvl + .02, vWY);
          diffuseColor.rgb *= 1. - .24 * wet * uAct;
        }`});
    tm.material = tmat; fx.mats.push(tmat);
  }
  fx.on = true;
  return fx;
}
