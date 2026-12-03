// 水面着色（1.31 经典动画 → 1.32 现代风格）：纯着色器，不动水面几何。
//  · 距离场：把「海岸线（浅滩 / 断崖）」和「河岸线」光栅化成一张小的 RGBA 距离图（R=离任意海岸 G=离浅滩岸 B=离断崖岸 A=离河岸，0~3 个世界单位），
//    着色器按像素采样，所以和水面网格的顶点密度无关（以后水面减面，水色也不会走样）。
//    岸线 = 水面网格里只被一个三角形用到的边；海里只认落在浅滩 / 断崖格里的边（海里没有假边界），河面整块水面三角形的边界都算河岸。
//  · 三种风格（uStyle）：0 经典 = 1.31 的样子（烤在顶点里的格子色 + 泡沫线闪烁 + 浅滩浪线 + 崖脚白沫）；1 现代·平滑；2 现代·卡通色阶。
//    现代风格完全不用顶点色：深浅渐变 / 色阶、滚动噪声的波纹 + 高光闪点、贴岸白沫、往岸边推的浪带；河更浅更亮、沿河强流向（沿河坐标 s 由 world.js 给）。
//  · 沙滩（terrain_surface）的浅滩格顶点带 aBeach，低于潮位的部分变深（湿沙），潮位约 12 秒涨落；三种风格都有。
//  · 所有经典动画量乘 uAct：「待机动画」关时经典画面与 1.30 完全一致（现代风格时间不走，停在一帧）。
import * as THREE from 'three';

const MAXD = 3.0, RES = 5, BUCKET = 3.0;   // 距离图：每世界单位 5 像素，最远 3 个单位
const bkey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

export const WATER_GLSL = `
uniform sampler2D uSdf; uniform vec4 uBox; uniform float uStyle; uniform float uWave;
const float WMAXD = ${MAXD.toFixed(1)};
float wHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(wHash(i), wHash(i + vec2(1., 0.)), f.x), mix(wHash(i + vec2(0., 1.)), wHash(i + vec2(1., 1.)), f.x), f.y); }
float wFbm(vec2 p){ return wNoise(p) * .6 + wNoise(p * 2.13 + 7.1) * .4; }
float wHeight(vec2 p, float t){ return wFbm(p * .55 + vec2(t * .30, t * .17)) * .6 + wFbm(p * 1.05 + vec2(-t * .22, t * .27) + 3.7) * .4; }
vec4 wSdf(vec2 p){ return texture2D(uSdf, (p - uBox.xy) / uBox.zw) * WMAXD; }   // x=离任意海岸 y=离浅滩岸 z=离断崖岸 w=离河岸
// 现代水色。river=1：河（s 沿河坐标往下游增大，n 偏离河中线）；river=0：海 / 浅滩 / 断崖水面
vec3 wModernS(vec2 p, float t, vec4 sd, float river, float s, float n){
  float cel = step(1.5, uStyle);
  vec3 c; vec3 foamC = vec3(.96, 1., 1.);
  if (river > .5) {
    float d = sd.w;
    vec3 edgeC = vec3(.70, .93, .93), midC = vec3(.46, .84, .93);
    vec3 base = cel > .5 ? mix(edgeC, midC, smoothstep(.17, .21, d)) : mix(edgeC, midC, smoothstep(.0, .5, d));
    // 强流向：两层顺流拉长的亮纹，往下游（s 增大）飞快地滑
    float lane1 = sin(n * 8.5 + sin(s * .8) * 1.4), env1 = sin(s * 1.5 - t * 3.2 + n * 1.6);
    float lane2 = sin(n * 13.0 - sin(s * 1.1 + 2.0) * 1.2), env2 = sin(s * 2.3 - t * 4.6 + n * 2.2);
    float st = smoothstep(.70, .97, lane1) * smoothstep(.05, .8, env1) + .75 * smoothstep(.78, .99, lane2) * smoothstep(.1, .85, env2);
    st = clamp(st, 0., 1.); if (cel > .5) st = step(.5, st);
    c = mix(base, vec3(.93, 1., 1.), st * (cel > .5 ? .8 : .55));
    // 河岸白沫：沿岸一圈，边缘随水流往下游抖动
    float wob = wNoise(vec2(s * 1.8 - t * 2.4, n * 4.)) * .12;
    float foam = smoothstep(.13 + wob, .02, d); if (cel > .5) foam = step(.5, foam);
    c = mix(c, foamC, foam * .9);
    return c;
  }
  float d = sd.x;
  float e = .07, h0 = wHeight(p, t), hx = wHeight(p + vec2(e, 0.), t) - h0, hz = wHeight(p + vec2(0., e), t) - h0;
  vec3 nn = normalize(vec3(-hx / e * .42, 1., -hz / e * .42));
  vec3 L = normalize(vec3(-.5, .8, -.4)), V = normalize(vec3(0., .82, .57));
  float shade = dot(nn, L) * .5 + .5, spec = pow(max(dot(reflect(-L, nn), V), 0.), 110.);
  vec3 sh = vec3(.36, .85, .87), mi = vec3(.16, .62, .88), dp = vec3(.08, .38, .75), base;
  if (cel > .5) { base = mix(sh, mi, smoothstep(.50, .56, d)); base = mix(base, dp, smoothstep(1.55, 1.61, d)); shade = floor(shade * 4. + .5) / 4.; }
  else base = mix(mix(sh, mi, smoothstep(0., .9, d)), dp, smoothstep(.8, 2.6, d));
  c = base * (.76 + .36 * shade);
  float sp = cel > .5 ? step(.6, spec) : smoothstep(.3, .95, spec);
  c += sp * .5 * vec3(1., .98, .9);
  float crest = smoothstep(.60, .72, h0) * smoothstep(.5, 1.2, d);                  // 深水处浪峰的淡淡亮纹
  c = mix(c, vec3(.78, .94, 1.), (cel > .5 ? step(.5, crest) * .22 : crest * .20));
  float wob = wNoise(p * 2.6 + vec2(t * .5, -t * .3)) * .14;
  float rim = smoothstep(.20 + wob, .03, d);                                         // 贴岸白沫
  float ph = fract(d * .85 + t * .16 + wNoise(p * 1.2) * .25);                       // 往岸边推的浪带
  float band = smoothstep(0., .07, ph) * smoothstep(.20, .09, ph) * smoothstep(1.7, .25, d) * (.55 + .45 * wNoise(p * 3. + t));
  float foam = clamp(rim + band * .85, 0., 1.); if (cel > .5) foam = step(.5, foam);
  c = mix(c, foamC, foam * .92);
  return c;
}
// 调色按 sRGB 直觉写，出口转成 three 的线性工作空间（否则整体发白）
vec3 wModern(vec2 p, float t, vec4 sd, float river, float s, float n){ return pow(clamp(wModernS(p, t, sd, river, s, n), 0., 1.), vec3(2.2)); }`;

export function createWaterFx(water) {
  const dummy = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType); dummy.needsUpdate = true;
  const u = {uTime: {value: 0}, uAct: {value: 0}, uWave: {value: 0}, uStyle: {value: 0}, uSdf: {value: dummy}, uBox: {value: new THREE.Vector4(0, 0, 1, 1)}};
  const fx = {on: false, vis: true, boxes: [], mats: [], stats: null, u, glsl: WATER_GLSL};
  let wm = null, tm = null, rm = null;
  water.group.traverse(o => { if (!o.isMesh) return; if (o.name === 'water') wm = o; else if (o.name === 'terrain_surface') tm = o; else if (o.name === 'river_surface') rm = o; });
  const typeAt = (x, z) => water.typeAt(Math.round(x / 2), Math.round(z / 2));

  // 1) 岸线：网格里只被一个三角形用到的边
  const boundary = (mesh, tri0, triN) => {
    const P = mesh.geometry.attributes.position, I = mesh.geometry.index, q = v => Math.round(v * 1000), ids = new Map(), pts = [], edges = new Map();
    const vid = i => { const k = q(P.getX(i)) + ',' + q(P.getY(i)) + ',' + q(P.getZ(i)); let v = ids.get(k); if (v === undefined) { v = pts.length; ids.set(k, v); pts.push([P.getX(i), P.getZ(i)]); } return v; };
    for (let t = tri0; t < tri0 + triN; t++) {
      const a = [0, 1, 2].map(k => vid(I ? I.getX(t * 3 + k) : t * 3 + k));
      for (let k = 0; k < 3; k++) { const A = a[k], B = a[(k + 1) % 3]; if (A === B) continue; const key = A < B ? A * 4194304 + B : B * 4194304 + A, e = edges.get(key); if (e) e.n++; else edges.set(key, {n: 1, A, B}); }
    }
    const out = []; for (const e of edges.values()) if (e.n === 1) out.push([pts[e.A], pts[e.B]]); return out;
  };
  const segs = [];   // kind: 0 浅滩岸 1 断崖岸 2 河岸
  const wTri = wm ? (wm.geometry.index ? wm.geometry.index.count : wm.geometry.attributes.position.count) / 3 : 0;
  for (const [a, b] of wm ? boundary(wm, 0, wTri) : []) { const ty = typeAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), kind = ty === 'shoal' ? 0 : ty === 'cliff' ? 1 : -1; if (kind >= 0) segs.push({ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], kind}); }
  let riverSegs = 0;
  if (rm) {
    const src = (rm.userData.coastSources || []).find(s => s.name === 'water_surface'), tri0 = src ? src.firstTriangle : 0, triN = src ? src.triangles : (rm.geometry.attributes.position.count / 3);
    for (const [a, b] of boundary(rm, tri0, triN)) { segs.push({ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], kind: 2}); riverSegs++; }
  }
  fx.stats = {segments: segs.length, shoal: segs.filter(s => s.kind === 0).length, cliff: segs.filter(s => s.kind === 1).length, river: riverSegs};
  if (!segs.length) return fx;

  // 2) 光栅化成距离图（RGBA8：R 离任意海岸 / G 离浅滩岸 / B 离断崖岸 / A 离河岸，除以 MAXD 存成 0~255）
  let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
  for (const [x, z] of water.board) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
  const X0 = minx * 2 - 1.5, Z0 = minz * 2 - 1.5, WW = (maxx - minx) * 2 + 3, HH = (maxz - minz) * 2 + 3, TW = Math.ceil(WW * RES), TH = Math.ceil(HH * RES);
  const buckets = new Map();
  segs.forEach((g, idx) => {
    const len = Math.hypot(g.dx, g.dz), steps = Math.max(1, Math.ceil(len / 1.0)), used = new Set();
    for (let s = 0; s <= steps; s++) { const x = g.ax + g.dx * s / steps, z = g.az + g.dz * s / steps, k = bkey(Math.floor(x / BUCKET), Math.floor(z / BUCKET)); if (used.has(k)) continue; used.add(k); (buckets.get(k) || buckets.set(k, []).get(k)).push(idx); }
  });
  const data = new Uint8Array(TW * TH * 4), enc = d => Math.max(0, Math.min(255, Math.round(d / MAXD * 255)));
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
    const x = X0 + (i + .5) / RES, z = Z0 + (j + .5) / RES, ix = Math.floor(x / BUCKET), iz = Math.floor(z / BUCKET), dk = [MAXD, MAXD, MAXD];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = buckets.get(bkey(ix + a, iz + b)); if (!list) continue;
      for (const si of list) {
        const g = segs[si], L = g.dx * g.dx + g.dz * g.dz, t = L ? Math.max(0, Math.min(1, ((x - g.ax) * g.dx + (z - g.az) * g.dz) / L)) : 0, d = Math.hypot(g.ax + t * g.dx - x, g.az + t * g.dz - z);
        if (d < dk[g.kind]) dk[g.kind] = d;
      }
    }
    const o = (j * TW + i) * 4; data[o] = enc(Math.min(dk[0], dk[1])); data[o + 1] = enc(dk[0]); data[o + 2] = enc(dk[1]); data[o + 3] = enc(dk[2]);
  }
  const tex = new THREE.DataTexture(data, TW, TH, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.needsUpdate = true;
  u.uSdf.value = tex; u.uBox.value.set(X0, Z0, TW / RES, TH / RES);
  fx.stats.tex = [TW, TH];

  const patch = (mat, key, vert, frag) => {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vert.decl).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert.main);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAct;\n' + WATER_GLSL + '\n' + frag.decl).replace('#include <color_fragment>', '#include <color_fragment>\n' + frag.main);
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  };

  // 3) 海 / 浅滩 / 断崖水面
  if (wm) {
  const wmat = wm.material.clone();
  patch(wmat, 'waterfx2-water',
    {decl: 'varying vec3 vWP;', main: 'vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'},
    {decl: 'varying vec3 vWP;', main: `
      {
        vec2 p = vWP.xz; float t = uTime, A = uAct; vec4 sd = wSdf(p);
        if (uStyle > .5) {
          diffuseColor.rgb = wModern(p, t, sd, 0., 0., 0.);
          float far = smoothstep(.12, .5, sd.x);                                     // 海浪推进（画质开关）：远离岸边的斜向浪峰线
          float bw = sin(dot(p, vec2(.7, .55)) * 1.35 - t * 1.1 + sin(dot(p, vec2(-.5, .8)) * .8) * 1.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .96, 1.), smoothstep(.9, 1., bw) * .5 * far * uWave);
        } else {
          float ds = sd.y, dc = sd.z;
          // 泡沫线闪烁：烤在顶点色里的白色（红通道高）按位置错开相位明暗，并带一点漂移
          float foamK = smoothstep(.22, .72, diffuseColor.r);
          float tw = .5 + .5 * sin(t * 1.25 + p.x * 1.9 + p.y * 1.5 + sin(p.x * .8 - p.y * 1.1) * 2.0);
          vec3 dim = mix(diffuseColor.rgb, vec3(.04, .46, .78), .72);
          diffuseColor.rgb = mix(diffuseColor.rgb, mix(dim, diffuseColor.rgb, clamp(.2 + .8 * tw, 0., 1.)), foamK * A);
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
          float far = smoothstep(.12, .5, min(ds, dc));
          float bw = sin(dot(p, vec2(.7, .55)) * 1.35 - t * 1.1 + sin(dot(p, vec2(-.5, .8)) * .8) * 1.2);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.8, .96, 1.), smoothstep(.9, 1., bw) * .5 * far * uWave * A);
        }
      }`});
  wm.material = wmat; fx.mats.push(wmat);
  wm.geometry.computeBoundingBox(); fx.boxes.push(wm.geometry.boundingBox.clone());
  }

  // 4) 沙滩着色器：浅滩格的沙滩顶点带 aBeach，低于潮位的部分变深（湿沙）
  if (tm) {
    const TP = tm.geometry.attributes.position, nb = TP.count, bf = new Float32Array(nb);
    for (let i = 0; i < nb; i++) bf[i] = typeAt(TP.getX(i), TP.getZ(i)) === 'shoal' ? 1 : 0;
    tm.geometry.setAttribute('aBeach', new THREE.BufferAttribute(bf, 1));
    const tmat = tm.material.clone();
    patch(tmat, 'waterfx2-beach',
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
