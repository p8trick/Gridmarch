// 水面（1.34）：几何换成「每个水格一个四边形」，水色全部在着色器里实时算（现代·平滑 / 现代·卡通），经典风格退役。
//  · 先用地图生成出来的旧水面网格量出两样东西，再把旧网格丢掉：
//      ① 距离图（RGBA8，每世界单位 5 像素，R=离海岸 A=离河岸，0~3 单位）：岸线 = 旧网格里只被一个三角形用到的边（海里只认落在浅滩 / 断崖格里的）；
//      ② 流向图（RGBA16F）：河格连成图，河尾接海 / 浅滩 / 断崖 = 入海口，水往入海口流，没有入海口就从北往南流；R=沿河坐标 s（往下游增大），G=偏离河中线 n。
//    着色器按像素采样这两张图，所以水色和网格顶点完全无关。
//  · 海 / 浅滩 / 断崖：y = -0.3 的平面（旧网格本来就是整片平的），每个水格 2 个三角形；沙滩 / 崖壁在它上面，盖住伸到岸上的部分（用 polygonOffset 让共面处沙滩赢）。
//  · 河：river_surface 里「河面」三角形换成河格四边形，河岸墙（water_bank）原样保留。
//  · 沙滩（terrain_surface）的浅滩格顶点带 aBeach，低于潮位的部分变深（湿沙），潮位约 12 秒涨落。
//  · uStyle：1 现代·平滑，2 现代·卡通（默认）；uAct 只管湿沙（待机动画关时不涨落）。时间 uTime 由 world.js 的 waterTick / flowTick 喂（约 20 / 30 帧/秒）。
import * as THREE from 'three';
import {injectCloud} from './cloud-fx.js';

const MAXD = 3.0, RES = 5, BUCKET = 3.0;   // 距离图：每世界单位 5 像素，最远 3 个单位
const bkey = (ix, iz) => (ix + 512) * 1024 + (iz + 512);

export const WATER_GLSL = `
uniform sampler2D uSdf; uniform sampler2D uFlow; uniform vec4 uBox; uniform float uStyle;
const float WMAXD = ${MAXD.toFixed(1)};
float wHash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float wNoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(wHash(i), wHash(i + vec2(1., 0.)), f.x), mix(wHash(i + vec2(0., 1.)), wHash(i + vec2(1., 1.)), f.x), f.y); }
float wFbm(vec2 p){ return wNoise(p) * .6 + wNoise(p * 2.13 + 7.1) * .4; }
float wHeight(vec2 p, float t){ return wFbm(p * .55 + vec2(t * .30, t * .17)) * .6 + wFbm(p * 1.05 + vec2(-t * .22, t * .27) + 3.7) * .4; }
vec2 wUv(vec2 p){ return (p - uBox.xy) / uBox.zw; }
vec2 wSdf(vec2 p){ vec4 v = texture2D(uSdf, wUv(p)) * WMAXD; return vec2(v.x, v.w); }   // x=离海岸 y=离河岸（世界单位）
vec2 wFlowSN(vec2 p){ return texture2D(uFlow, wUv(p)).rg; }                                // x=沿河坐标 s  y=偏离河中线 n
// 现代水色。river=1：河（s 沿河坐标往下游增大，n 偏离河中线）；river=0：海 / 浅滩 / 断崖水面。调色按 sRGB 写，出口转线性
vec3 wModernS(vec2 p, float t, vec2 sd, float river, float s, float n){
  float cel = step(1.5, uStyle);
  vec3 c; vec3 foamC = vec3(.96, 1., 1.);
  if (river > .5) {
    float d = sd.y;
    vec3 edgeC = vec3(.62, .83, .96), midC = vec3(.34, .66, .93);   // 和海同一个蓝，只是更浅（不带青绿）
    float dr = d + (wNoise(vec2(s * .9 - t * .6, n * 3.)) - .5) * .14;
    vec3 base = cel > .5 ? mix(edgeC, midC, smoothstep(.17, .21, dr)) : mix(edgeC, midC, smoothstep(.0, .5, dr));
    // 强流向：两层顺流拉长的亮纹，往下游（s 增大）飞快地滑
    float lane1 = sin(n * 8.5 + sin(s * .8) * 1.4), env1 = sin(s * 1.5 - t * 3.2 + n * 1.6);
    float lane2 = sin(n * 13.0 - sin(s * 1.1 + 2.0) * 1.2), env2 = sin(s * 2.3 - t * 4.6 + n * 2.2);
    float st = smoothstep(.70, .97, lane1) * smoothstep(.05, .8, env1) + .75 * smoothstep(.78, .99, lane2) * smoothstep(.1, .85, env2);
    st = clamp(st, 0., 1.); if (cel > .5) st = step(.5, st);
    c = mix(base, vec3(.92, .97, 1.), st * (cel > .5 ? .8 : .55));
    // 河岸白沫：沿岸一圈，边缘随水流往下游抖动
    float wob = wNoise(vec2(s * 1.8 - t * 2.4, n * 4.)) * .12;
    float foam = smoothstep(.13 + wob, .02, d); if (cel > .5) foam = step(.5, foam);
    return mix(c, foamC, foam * .9);
  }
  float d = sd.x;
  float e = .07, h0 = wHeight(p, t), hx = wHeight(p + vec2(e, 0.), t) - h0, hz = wHeight(p + vec2(0., e), t) - h0;
  vec3 nn = normalize(vec3(-hx / e * .42, 1., -hz / e * .42));
  vec3 L = normalize(vec3(-.5, .8, -.4)), V = normalize(vec3(0., .82, .57));
  float shade = dot(nn, L) * .5 + .5, spec = pow(max(dot(reflect(-L, nn), V), 0.), 110.);
  vec3 sh = vec3(.36, .85, .87), mi = vec3(.16, .62, .88), dp = vec3(.08, .38, .75), base;
  // 深浅交界不是海岸线的平行等高线：先用两层慢慢飘动的噪声把距离「扭」一下再分层（卡通 = 四层色阶，层间边缘较窄）
  float dw = d + (wNoise(p * .9 + vec2(t * .03, -t * .02)) - .5) * .95 + (wNoise(p * 2.3 - vec2(t * .05, t * .03)) - .5) * .28;
  vec3 sm = vec3(.26, .74, .88);
  if (cel > .5) {
    base = mix(sh, sm, smoothstep(.40, .45, dw)); base = mix(base, mi, smoothstep(.95, 1.0, dw)); base = mix(base, dp, smoothstep(1.65, 1.70, dw));
    shade = floor(shade * 4. + .5) / 4.;
  } else base = mix(mix(sh, mi, smoothstep(0., .9, dw)), dp, smoothstep(.8, 2.6, dw));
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
  return mix(c, foamC, foam * .92);
}
// 1.59 海面阳光闪光（只用于海 / 浅滩 / 断崖水面）：又小又硬的星芒，各自快速亮灭、原地不漂。返回 0~1 的覆盖度。
// 1.58 的大片柔光 + 慢速短纹叠在蓝上发紫发白，真机评价像肥皂泡，别加回来。
float wStar(vec2 p, float t, float d){
  vec2 right = normalize(vec2(viewMatrix[0][0], viewMatrix[2][0])), q = vec2(dot(p, right), dot(p, vec2(-right.y, right.x)));   // 星芒始终横平竖直
  float area = smoothstep(.42, .72, wNoise(p * .30 + vec2(t * .03, -t * .02)));   // 阳光照到的那几片水面最密
  float g = 0.0;
  for (int k = 0; k < 2; k++) {                                                    // 两层错开的格子，避免排成行列
    vec2 gq = q / .34 + float(k) * vec2(.5, .37), id = floor(gq) + float(k) * 71.0, f = fract(gq) - .5;
    float h = wHash(id), h2 = wHash(id + 19.3);
    if (h > .05 + .62 * area) continue;
    float tw = pow(max(sin(t * (2.2 + 2.6 * h2) + h2 * 40.0 + h * 17.0), 0.0), 10.0);   // 短促一闪
    vec2 o = (f - (vec2(h2, wHash(id + 5.7)) - .5) * .28) * .34;                   // 世界单位下相对星芒中心
    float sz = (.55 + .45 * wHash(id + 3.1)) * (.55 + .45 * tw);
    float core = smoothstep(.052 * sz, .022 * sz, length(o));
    float rayH = smoothstep(.017, .005, abs(o.y)) * smoothstep(.15 * sz, .0, abs(o.x));
    float rayV = smoothstep(.017, .005, abs(o.x)) * smoothstep(.105 * sz, .0, abs(o.y));
    g = max(g, max(core, max(rayH, rayV)) * smoothstep(.04, .45, tw));
  }
  return g * smoothstep(.2, .6, d);   // 贴岸白沫处不加
}
// 1.60 碎光：横向短亮线(约 70%)、碎点簇(25%)、少量星芒(5%)；只在浪峰朝阳面出现；每一轮换位置，短线先拉长再从中间断开。
float wSeg(vec2 o, float len, float th, float aa){ float k = clamp(abs(o.x) / max(len, .001), 0., 1.), h = th * (1. - .65 * k * k); return smoothstep(h + aa, h - aa, abs(o.y)) * step(abs(o.x), len); }
float wDot(vec2 o, float r, float aa){ return smoothstep(r + aa, r - aa, length(o)); }
float wShards(vec2 p, float t, float d){
  vec2 right = normalize(vec2(viewMatrix[0][0], viewMatrix[2][0])), up = vec2(-right.y, right.x), q = vec2(dot(p, right), dot(p, up));
  vec2 sun = normalize(vec2(-.5, -.4)), C = vec2(.50, .30);
  float area = smoothstep(.40, .70, wNoise(p * .30 + vec2(t * .03, -t * .02)));
  float aa = clamp(fwidth(q.y) * .7, .003, .012), g = 0.0;
  for (int k = 0; k < 2; k++) {
    vec2 gq = q / C + float(k) * vec2(.5, .47), id = floor(gq) + float(k) * 71.0, f = (fract(gq) - .5) * C;
    float h = wHash(id), clock = t * (.45 + .35 * wHash(id + 19.3)) + h * 7.0, cyc = floor(clock), a = fract(clock) / .55;
    vec2 sid = id + mod(cyc, 61.0) * vec2(17.3, 5.9);
    if (a >= 1.0 || wHash(sid) > .16 + .80 * area) continue;
    vec2 j = (vec2(wHash(sid + 2.1), wHash(sid + 8.4)) - .5) * vec2(.10, .04), o = f - j;
    float life = smoothstep(0., .18, a) * smoothstep(1., .72, a), type = wHash(sid + 3.3), v = wHash(sid + 5.7), s = 0.0;
    if (type < .70) {
      if (length(o) > .21) continue;
      vec2 w0 = (floor(gq) + .5 - float(k) * vec2(.5, .47)) * C + j, m = right * w0.x + up * w0.y;
      float hm = wHeight(m, t);
      vec2 gr = vec2(wHeight(m + right * .12, t) - hm, wHeight(m + up * .12, t) - hm);   // 浪面坡向（屏幕坐标）
      float crest = atan(-gr.x, gr.y); crest -= 3.14159265 * floor(crest / 3.14159265 + .5);   // 等高线走向，折到 ±90°
      float ang = clamp(crest * .7 + (wHash(sid + 6.6) - .5) * .9, -.70, .70), ca = cos(ang), sa = sin(ang);
      o = vec2(ca * o.x + sa * o.y, ca * o.y - sa * o.x);
      o.y += (wHash(sid + 11.2) - .5) * 1.8 * o.x * o.x;                                 // 弯一点
      float len = (.070 + .100 * v) * (.45 + .55 * smoothstep(0., .5, a));
      s = wSeg(o, len, max(.016 + .012 * wHash(sid + 7.7), aa), aa);
      float gap = len * max(a - .55, 0.) * 1.5;                                    // 后半段从中间断成两截
      s *= smoothstep(gap - aa, gap + aa, abs(o.x - (v - .5) * len * .5));
    } else if (type < .95) {
      for (int i = 0; i < 4; i++) {
        float fi = float(i);
        vec2 c = (vec2(wHash(sid + fi * 4.7), wHash(sid + fi * 9.1)) - .5) * vec2(.22, .11);
        float on = step(fi * .12, a) * step(a, .62 + fi * .12);
        s = max(s, on * wDot(o - c, max(.017 + .017 * wHash(sid + fi), aa), aa));
      }
    } else {
      s = max(wDot(o, .030, aa), max(wSeg(o, .13, .011, aa), wSeg(o.yx, .085, .011, aa)));
    }
    if (s * life <= g) continue;                                                   // 浪高只在画得到的像素上算
    vec2 wc = (floor(gq) + .5 - float(k) * vec2(.5, .47)) * C + j, cp = right * wc.x + up * wc.y;
    float h0 = wHeight(cp, t), face = h0 - wHeight(cp + sun * .18, t);
    g = max(g, s * life * smoothstep(-.004, .016, face) * smoothstep(.40, .52, h0));
  }
  return g * smoothstep(.2, .6, d);
}
vec3 wModern(vec2 p, float t, vec2 sd, float river, float s, float n){ return pow(clamp(wModernS(p, t, sd, river, s, n), 0., 1.), vec3(2.2)); }`;

export function createWaterFx(water) {
  const px = (data, w, h, fmt, type) => { const t = new THREE.DataTexture(data, w, h, fmt, type); t.magFilter = t.minFilter = THREE.LinearFilter; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping; t.generateMipmaps = false; t.needsUpdate = true; return t; };
  const dummy = px(new Uint8Array([255, 255, 255, 255]), 1, 1, THREE.RGBAFormat, THREE.UnsignedByteType);
  const u = {uTime: {value: 0}, uAct: {value: 0}, uStyle: {value: 2}, uGlintK: {value: 1}, uGlintStar: {value: 0}, uSdf: {value: dummy}, uFlow: {value: dummy}, uBox: {value: new THREE.Vector4(0, 0, 1, 1)}};
  const fx = {on: false, vis: true, boxes: [], riverOn: false, riverBoxes: [], mats: [], stats: null, u, glsl: WATER_GLSL};
  let wm = null, tm = null, rm = null;
  water.group.traverse(o => { if (!o.isMesh) return; if (o.name === 'water') wm = o; else if (o.name === 'terrain_surface') tm = o; else if (o.name === 'river_surface') rm = o; });
  const typeAt = (x, z) => water.typeAt(Math.round(x / 2), Math.round(z / 2));
  const cellsOf = pred => { const out = []; for (const [x, z] of water.board) if (pred(water.typeAt(x, z))) out.push([x, z]); return out; };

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
  const segs = [];   // kind: 0 海岸（浅滩 / 断崖岸） 1 河岸
  const wTri = wm ? (wm.geometry.index ? wm.geometry.index.count : wm.geometry.attributes.position.count) / 3 : 0;
  let shoalSegs = 0, cliffSegs = 0;
  for (const [a, b] of wm ? boundary(wm, 0, wTri) : []) { const ty = typeAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); if (ty !== 'shoal' && ty !== 'cliff') continue; segs.push({ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], kind: 0}); if (ty === 'shoal') shoalSegs++; else cliffSegs++; }
  let riverSrc = null, riverSegs = 0;
  if (rm) {
    const src = (rm.userData.coastSources || []).find(s => s.name === 'water_surface'), bank = (rm.userData.coastSources || []).find(s => s.name === 'water_bank');
    const tri0 = src ? src.firstTriangle : 0, triN = src ? src.triangles : (rm.geometry.attributes.position.count / 3);
    riverSrc = {tri0, triN, bankFirst: bank ? bank.firstTriangle : tri0 + triN, bankN: bank ? bank.triangles : 0};
    for (const [a, b] of boundary(rm, tri0, triN)) { segs.push({ax: a[0], az: a[1], dx: b[0] - a[0], dz: b[1] - a[1], kind: 1}); riverSegs++; }
  }
  fx.stats = {segments: segs.length, shoal: shoalSegs, cliff: cliffSegs, river: riverSegs};
  if (!segs.length) return fx;

  // 2) 距离图（R 离海岸 / A 离河岸；G B 留空），范围 = 棋盘四周各多 1.5 个单位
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
    const x = X0 + (i + .5) / RES, z = Z0 + (j + .5) / RES, ix = Math.floor(x / BUCKET), iz = Math.floor(z / BUCKET), dk = [MAXD, MAXD];
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      const list = buckets.get(bkey(ix + a, iz + b)); if (!list) continue;
      for (const si of list) {
        const g = segs[si], L = g.dx * g.dx + g.dz * g.dz, t = L ? Math.max(0, Math.min(1, ((x - g.ax) * g.dx + (z - g.az) * g.dz) / L)) : 0, d = Math.hypot(g.ax + t * g.dx - x, g.az + t * g.dz - z);
        if (d < dk[g.kind]) dk[g.kind] = d;
      }
    }
    const o = (j * TW + i) * 4; data[o] = enc(dk[0]); data[o + 1] = 255; data[o + 2] = 255; data[o + 3] = enc(dk[1]);
  }
  u.uSdf.value = px(data, TW, TH, THREE.RGBAFormat, THREE.UnsignedByteType); u.uBox.value.set(X0, Z0, TW / RES, TH / RES);
  fx.stats.tex = [TW, TH];

  // 3) 河的流向图：河格连成图 → 入海口（河尾接海 / 浅滩 / 断崖）= 下游，没有入海口就北→南；s 沿河（世界距离）往下游增大，n 偏离河中线
  const riverCells = cellsOf(t => t === 'river');
  if (rm && riverCells.length) {
    const key = (x, z) => x + ',' + z, cells = new Map(); for (const c of riverCells) cells.set(key(c[0], c[1]), c);
    const adj = new Map(); for (const k of cells.keys()) adj.set(k, []);
    const link = (a, b) => { adj.get(a).push(b); adj.get(b).push(a); };
    for (const [k, [x, z]] of cells) {
      if (cells.has(key(x + 1, z))) link(k, key(x + 1, z));
      if (cells.has(key(x, z + 1))) link(k, key(x, z + 1));
      for (const dx of [-1, 1]) { const kk = key(x + dx, z + 1); if (cells.has(kk) && !cells.has(key(x + dx, z)) && !cells.has(key(x, z + 1))) link(k, kk); }   // 斜接的河格（两侧都不是河）才连斜边
    }
    const flowSegs = [], seen = new Set(), WORLD = 2;
    const wetEnd = ([x, z]) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dz]) => { const t = water.typeAt(x + dx, z + dz); return t === 'sea' || t === 'shoal' || t === 'cliff'; });
    for (const k0 of cells.keys()) {
      if (seen.has(k0)) continue;
      const comp = [], st = [k0]; seen.add(k0);
      while (st.length) { const k = st.pop(); comp.push(k); for (const n of adj.get(k)) if (!seen.has(n)) { seen.add(n); st.push(n); } }
      const leaves = comp.filter(k => adj.get(k).length <= 1), ends = leaves.length ? leaves : [comp[0]];
      const hops = from => { const d = new Map([[from, 0]]), q = [from]; while (q.length) { const k = q.shift(); for (const n of adj.get(k)) if (!d.has(n)) { d.set(n, d.get(k) + 1); q.push(n); } } return d; };
      let source; const mouth = ends.find(k => wetEnd(cells.get(k)));
      if (mouth) { const d = hops(mouth); source = ends.reduce((a, b) => (d.get(b) > d.get(a) ? b : a)); }
      else source = ends.reduce((a, b) => { const A = cells.get(a), B = cells.get(b); return B[1] < A[1] || (B[1] === A[1] && B[0] < A[0]) ? b : a; });
      const dist = new Map([[source, 0]]), par = new Map(), todo = new Set([source]);
      while (todo.size) {
        let uu = null; for (const k of todo) if (uu === null || dist.get(k) < dist.get(uu)) uu = k; todo.delete(uu);
        const [ux, uz] = cells.get(uu);
        for (const n of adj.get(uu)) { const [nx, nz] = cells.get(n), nd = dist.get(uu) + Math.hypot(nx - ux, nz - uz) * WORLD; if (!dist.has(n) || nd < dist.get(n) - 1e-9) { dist.set(n, nd); par.set(n, uu); todo.add(n); } }
      }
      for (const [c, p] of par) { const [cx, cz] = cells.get(c), [px_, pz] = cells.get(p); flowSegs.push([px_ * WORLD, pz * WORLD, cx * WORLD, cz * WORLD, dist.get(p)]); }
      if (comp.length === 1) { const [x, z] = cells.get(comp[0]); flowSegs.push([x * WORLD, (z - 1) * WORLD, x * WORLD, (z + 1) * WORLD, 0]); }   // 单格河：按北→南
    }
    const S = flowSegs.map(([ax, az, bx, bz, d0]) => ({ax, az, dx: bx - ax, dz: bz - az, len: Math.hypot(bx - ax, bz - az), d0}));
    // 流向图：每个像素取最近的一段河中线（离河中线 2.2 个单位以内的像素都填，免得线性过滤时被没填的 0 污染）
    const fd = new Uint16Array(TW * TH * 4), H = THREE.DataUtils.toHalfFloat;
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) {
      const x = X0 + (i + .5) / RES, z = Z0 + (j + .5) / RES; let best = 4.84, bs = 0, bn = 0;
      for (const g of S) {
        const t = Math.max(0, Math.min(1, ((x - g.ax) * g.dx + (z - g.az) * g.dz) / (g.len * g.len))), qx = g.ax + t * g.dx - x, qz = g.az + t * g.dz - z, d2 = qx * qx + qz * qz;
        if (d2 < best) { best = d2; bs = g.d0 + t * g.len; bn = ((x - g.ax) * g.dz - (z - g.az) * g.dx) / g.len; }
      }
      const o = (j * TW + i) * 4; fd[o] = H(bs); fd[o + 1] = H(bn); fd[o + 2] = H(0); fd[o + 3] = H(1);
    }
    u.uFlow.value = px(fd, TW, TH, THREE.RGBAFormat, THREE.HalfFloatType);
    fx.stats.flowSegs = S.length;
  }

  // 4) 几何换成「每个水格一个四边形」
  const quads = (cells, y) => {
    const pos = new Float32Array(cells.length * 18);
    cells.forEach(([cx, cz], k) => {
      const x0 = cx * 2 - 1, x1 = cx * 2 + 1, z0 = cz * 2 - 1, z1 = cz * 2 + 1, o = k * 18;
      pos.set([x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0], o);   // 朝上（逆时针从上看），与旧网格同向
    });
    return pos;
  };
  const patch = (mat, key, vert, frag) => {
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vert.decl).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + vert.main);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uAct;\n' + WATER_GLSL + '\n' + frag.decl).replace('#include <color_fragment>', '#include <color_fragment>\n' + frag.main);
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\ngmWater = ' + (key.includes('river') ? 'step(.5, vRiver);' : key.includes('beach') ? '.3;' : '1.0;'));   // .3 = 沙滩，不积水
      injectCloud(sh, key.includes('beach') ? 1 : .6);   // 1.45 云影：水面只响应六成（亮度起伏、不要一块块黑），沙滩和地面一样
      if (key.includes('sea')) {   // 1.58 反光加在云影之后：云下熄灭
        const cloud = sh.fragmentShader.includes('gmCloudS') ? '(1.0 - clamp(gmCloudS * 4.0, 0.0, 1.0))' : '1.0';
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uGlintK; uniform float uGlintStar; float gmGlint = 0.0;')
          .replace('#include <colorspace_fragment>', 'gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0, 0.97, 0.82), gmGlint * uGlintK * ' + cloud + ');\n#include <colorspace_fragment>');
      }
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  };
  const bbox = geo => { geo.computeBoundingBox(); return geo.boundingBox.clone(); };
  const upN = n => { const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) a[i * 3 + 1] = 1; return a; };
  const white = n => new Float32Array(n * 3).fill(1);

  // 4a) 海 / 浅滩 / 断崖
  if (wm) {
    const wc = cellsOf(t => t === 'sea' || t === 'shoal' || t === 'cliff'), y = wm.geometry.attributes.position.getY(0), n = wc.length * 6;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(quads(wc, y), 3)); g.setAttribute('normal', new THREE.BufferAttribute(upN(n), 3)); g.setAttribute('color', new THREE.BufferAttribute(white(n), 3));
    fx.stats.seaTriOld = wTri; fx.stats.seaTri = wc.length * 2;
    wm.geometry.dispose(); wm.geometry = g;
    const wmat = wm.material.clone(); wmat.polygonOffset = true; wmat.polygonOffsetFactor = 1; wmat.polygonOffsetUnits = 1;   // 沙滩 / 崖壁和水面共面处让沙滩赢
    patch(wmat, 'waterfx3-sea',
      {decl: 'varying vec3 vWP;', main: 'vWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'},
      {decl: 'varying vec3 vWP;', main: '{ vec2 p = vWP.xz; vec2 sd = wSdf(p); diffuseColor.rgb = wModern(p, uTime, sd, 0., 0., 0.); gmGlint = uGlintStar > .5 ? wStar(p, uTime, sd.x) : wShards(p, uTime, sd.x); }'});
    wm.material = wmat; fx.mats.push(wmat); fx.boxes.push(bbox(g)); fx.on = true;
  }

  // 4b) 河：河面三角形换成河格四边形，河岸墙（water_bank）原样保留
  if (rm && riverSrc && riverCells.length) {
    const old = rm.geometry, P = old.attributes.position, N = old.attributes.normal, C = old.attributes.color, y = P.getY(riverSrc.tri0 * 3);
    const v0 = riverSrc.bankFirst * 3, vN = riverSrc.bankN * 3, qn = riverCells.length * 6, total = vN + qn;
    const pos = new Float32Array(total * 3), nor = new Float32Array(total * 3), col = new Float32Array(total * 3), isR = new Float32Array(total);
    for (let i = 0; i < vN; i++) { pos[i * 3] = P.getX(v0 + i); pos[i * 3 + 1] = P.getY(v0 + i); pos[i * 3 + 2] = P.getZ(v0 + i); if (N) { nor[i * 3] = N.getX(v0 + i); nor[i * 3 + 1] = N.getY(v0 + i); nor[i * 3 + 2] = N.getZ(v0 + i); } if (C) { col[i * 3] = C.getX(v0 + i); col[i * 3 + 1] = C.getY(v0 + i); col[i * 3 + 2] = C.getZ(v0 + i); } }
    pos.set(quads(riverCells, y), vN * 3); nor.set(upN(qn), vN * 3); col.set(white(qn), vN * 3); isR.fill(1, vN);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.BufferAttribute(col, 3)); g.setAttribute('aRiver', new THREE.BufferAttribute(isR, 1));
    fx.stats.riverTriOld = riverSrc.triN; fx.stats.riverTri = riverCells.length * 2;
    old.dispose(); rm.geometry = g; rm.userData.coastSources = [{name: 'water_bank', firstTriangle: 0, triangles: riverSrc.bankN}, {name: 'water_surface', firstTriangle: riverSrc.bankN, triangles: riverCells.length * 2}];
    const rmat = rm.material.clone();
    patch(rmat, 'waterfx3-river',
      {decl: 'attribute float aRiver;\nvarying float vRiver;\nvarying vec3 vWP;', main: 'vRiver = aRiver;\nvWP = (modelMatrix * vec4(transformed, 1.0)).xyz;'},
      {decl: 'varying float vRiver;\nvarying vec3 vWP;', main: 'if (vRiver > .5) { vec2 p = vWP.xz, sn = wFlowSN(p); diffuseColor.rgb = wModern(p, uTime, wSdf(p), 1., sn.x, sn.y); }'});
    rm.material = rmat; fx.mats.push(rmat); fx.riverBoxes.push(bbox(g)); fx.riverOn = true;
  }

  // 5) 沙滩着色器：浅滩格的沙滩顶点带 aBeach，低于潮位的部分变深（湿沙）
  if (tm) {
    const TP = tm.geometry.attributes.position, nb = TP.count, bf = new Float32Array(nb);
    for (let i = 0; i < nb; i++) bf[i] = typeAt(TP.getX(i), TP.getZ(i)) === 'shoal' ? 1 : 0;
    tm.geometry.setAttribute('aBeach', new THREE.BufferAttribute(bf, 1));
    const tmat = tm.material.clone();
    patch(tmat, 'waterfx3-beach',
      {decl: 'attribute float aBeach;\nvarying float vBeach;\nvarying float vWY;', main: 'vBeach = aBeach;\nvWY = (modelMatrix * vec4(transformed, 1.0)).y;'},
      {decl: 'varying float vBeach;\nvarying float vWY;', main: `
        if (vBeach > .5) {
          float lvl = -.3 + .02 + .07 * (.5 + .5 * sin(uTime * .52));
          float wet = 1. - smoothstep(lvl - .02, lvl + .02, vWY);
          diffuseColor.rgb *= 1. - .24 * wet * uAct;
        }`});
    tm.material = tmat; fx.mats.push(tmat);
  }
  return fx;
}
