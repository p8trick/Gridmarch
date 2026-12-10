// 云影与战场天气（1.45 起；1.46 重做为随机天气）：只有影子，看不到云。
//  · 渲染：一张 128×128 程序噪声图（RGBA8，R / G 两层不同尺度、可平铺），着色器按世界坐标采样两次，对**最终颜色**做「压暗 + 偏冷」调色
//    （1.45 只压暗太阳直射，半球光不动，真机上几乎看不出，所以 1.47 改成调最终颜色）；注入所有受光材质（Standard / Lambert / Phong），插在 colorspace_fragment 之前。
//    不受光的（范围格 / 光圈 / 角标）天然不受影响。世界坐标由 vViewPosition 与主相机 matrixWorld 还原，镜头动云影钉在地上。
//  · 光束：宽尺度云层「很密」但细尺度云层「有缺口」的地方，不被压暗、略偏暖，和周围的云影一对比就像云缝里漏下的光束。
//  · 天气导演（weather）：每局开战随机一种天气（晴 / 少云 / 多云 / 阴），再随机风向、风速、云厚；之后所有参数都是时间的平滑函数
//    （覆盖率几分钟一个起伏、风向小幅摆动、风速轻微起伏），所以不会突变；云只会顺着风向漂，两层云速度和方向略有差别。
//    覆盖率经「分位数」换算成阈值，所以「覆盖 40%」就是画面里约 40% 的地方在云影里，不依赖噪声图的具体分布。
//  · 三档：关 / 自然（随机天气）/ 测试（参数固定、云影必现、移动较快，用来在真机上确认功能没坏）。
//  · 调试参数：&weather=clear|few|broken|overcast|test|off（强制天气），&wseed=数字（固定随机种子），&cloud=0.5（云影深度整体乘数）。
import * as THREE from 'three';

const qs = typeof location !== 'undefined' ? location.search : '';
const Q = k => (new RegExp('[?&]' + k + '=([\\w.]+)').exec(qs) || [])[1];
export const CLOUD_GAIN = Q('cloud') !== undefined ? +Q('cloud') : 1;   // 深度整体乘数（调试）
const SIZE = 128, SCALE_A = 1 / 44, SCALE_B = 1 / 18;                  // 两层云的世界周期：44 / 18 个世界单位（= 22 / 9 格）

function rng(seed) { let a = seed >>> 0; return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
function periodicField(seed) {   // 可平铺的分形噪声（格点值取模回绕，smoothstep 插值），拉伸到 0~1
  const R = rng(seed), out = new Float32Array(SIZE * SIZE), layers = [[4, .55], [8, .30], [16, .15]];
  for (const [n, w] of layers) {
    const g = new Float32Array(n * n); for (let i = 0; i < g.length; i++) g[i] = R();
    for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
      const fx = x / SIZE * n, fy = y / SIZE * n, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = g[(y0 % n) * n + (x0 % n)], b = g[(y0 % n) * n + ((x0 + 1) % n)], c = g[((y0 + 1) % n) * n + (x0 % n)], d = g[((y0 + 1) % n) * n + ((x0 + 1) % n)];
      out[y * SIZE + x] += w * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
    }
  }
  let lo = 1, hi = 0; for (const v of out) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < out.length; i++) out[i] = (out[i] - lo) / (hi - lo);
  return out;
}
let FIELDS = null;
function fields() {
  if (FIELDS) return FIELDS;
  const A = periodicField(1337), B = periodicField(7331), d = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) { d[i * 4] = Math.round(A[i] * 255); d[i * 4 + 1] = Math.round(B[i] * 255); d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
  const tex = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.colorSpace = THREE.NoColorSpace; tex.needsUpdate = true;
  // 组合密度 d = .6A + .4B 的分位表（4096 个随机采样）：覆盖率 c → 阈值 = 第 (1−c) 分位
  const R = rng(99), qs_ = new Float32Array(4096);
  for (let i = 0; i < qs_.length; i++) qs_[i] = .6 * A[Math.floor(R() * SIZE * SIZE)] + .4 * B[Math.floor(R() * SIZE * SIZE)];
  qs_.sort();
  FIELDS = {tex, A, B, thrFor: c => qs_[Math.max(0, Math.min(qs_.length - 1, Math.floor((1 - c) * (qs_.length - 1))))]};
  return FIELDS;
}

// 所有注入过的着色器共用这组 uniform（引用同一个对象）
//  uCloudA = (总开关 0~1, 云影深度, 云层 A 缩放, 云层 B 缩放)   uCloudB = (阈值, 边缘软度, 光束强度, —)
//  uCloudW = (A 层风向 cos, sin, B 层风向 cos, sin)             uCloudO = (A 层偏移 x, y, B 层偏移 x, y)  ——偏移由 CPU 按风速积分，风速变化时不会跳
export const CU = {
  uCloudTex: {value: null}, uCloudCam: {value: new THREE.Matrix4()},
  uCloudA: {value: new THREE.Vector4(0, 0, SCALE_A, SCALE_B)}, uCloudB: {value: new THREE.Vector4(.6, .14, 0, 0)},
  uCloudW: {value: new THREE.Vector4(1, 0, 1, 0)}, uCloudO: {value: new THREE.Vector4(0, 0, 0, 0)},
};

const DECL = `uniform sampler2D uCloudTex; uniform mat4 uCloudCam; uniform vec4 uCloudA, uCloudB, uCloudW, uCloudO; uniform float uCloudK;
vec2 cloudShade(vec3 wp){
  vec2 p = wp.xz;
  vec2 pa = vec2(p.x * uCloudW.x + p.y * uCloudW.y, -p.x * uCloudW.y + p.y * uCloudW.x) * uCloudA.z - uCloudO.xy;
  vec2 pb = vec2(p.x * uCloudW.z + p.y * uCloudW.w, -p.x * uCloudW.w + p.y * uCloudW.z) * vec2(uCloudA.w * .62, uCloudA.w) - uCloudO.zw + vec2(.37, .61);
  float a = texture2D(uCloudTex, pa).r;
  float b = texture2D(uCloudTex, pb).g;
  float d = a * .6 + b * .4;
  float thr = uCloudB.x, soft = uCloudB.y;
  float sh = smoothstep(thr, thr + soft, d);
  float depth = mix(.80, 1.0, smoothstep(thr + soft * .5, thr + soft + .10, d));   // 云心比云边略厚（1.45 是 0.45→1，云影区域大部分只有一半深）
  float broad = smoothstep(thr - .10, thr + .12, a);                               // 宽尺度云层密的地方
  return vec2(sh * depth, broad * (1.0 - sh));                                     // (影子, 光束：密云区里的缺口)
}`;
const USE = `if (uCloudA.x > 0.0) {
  vec3 cwp = (uCloudCam * vec4(-vViewPosition, 1.0)).xyz; vec2 cs = cloudShade(cwp);
  float cs_s = clamp(uCloudA.x * uCloudA.y * uCloudK * cs.x, 0.0, 0.92);   // 云影深度（0~0.92）
  float cs_b = min(1.0, uCloudA.x * uCloudB.z * uCloudK * cs.y * 4.0);       // 云缝里的暖意
  vec3 cs_g = (1.0 - cs_s * 0.95) * mix(vec3(1.0), vec3(.80, .89, 1.12), min(1.0, cs_s * 1.7));   // 压暗并偏冷（蓝灰）
  cs_g *= mix(vec3(1.0), vec3(1.07, 1.02, .86), cs_b);                        // 光束处偏暖
  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * cs_g;                 // 先夹到 1：画面上看得到的颜色再压暗，所以一定看得出
}`;

export function injectCloud(shader, k = 1) {
  const f = shader.fragmentShader;
  if (!f.includes('#include <lights_fragment_end>') || !f.includes('#include <colorspace_fragment>') || f.includes('uCloudTex')) return;   // 不受光的材质 / 已经注入过
  CU.uCloudTex.value = fields().tex;
  for (const n of ['uCloudTex', 'uCloudCam', 'uCloudA', 'uCloudB', 'uCloudW', 'uCloudO']) shader.uniforms[n] = CU[n];
  shader.uniforms.uCloudK = {value: k};
  shader.fragmentShader = f.replace('#include <common>', '#include <common>\n' + DECL).replace('#include <colorspace_fragment>', USE + '\n#include <colorspace_fragment>');   // 1.47：对最终颜色调色（插在颜色空间转换之前）
}
let installed = false;
// 必须在任何材质第一次编译之前调用（world.js 顶层）：给所有没有自己 onBeforeCompile 的材质一个默认注入；自己覆盖了的（水面）手动 injectCloud，链着 prev 的（变灰）会自动带上
export function installCloud() {
  if (installed) return; installed = true;
  THREE.Material.prototype.onBeforeCompile = function (shader) { injectCloud(shader, this.userData && this.userData.cloudK != null ? this.userData.cloudK : 1); };
}

// 在世界坐标 (x, z) 处的云影 / 光束（和着色器 cloudShade 同公式，CPU 版；光束位置选取用）
function sampleField(arr, u, v) {
  const x = u * SIZE - .5, y = v * SIZE - .5, x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0, w = i => ((i % SIZE) + SIZE) % SIZE;
  const a = arr[w(y0) * SIZE + w(x0)], b = arr[w(y0) * SIZE + w(x0 + 1)], c = arr[w(y0 + 1) * SIZE + w(x0)], d = arr[w(y0 + 1) * SIZE + w(x0 + 1)];
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
const sstep = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export function cloudAt(x, z) {
  const F = fields(), W = CU.uCloudW.value, O = CU.uCloudO.value, A = CU.uCloudA.value, B = CU.uCloudB.value;
  const a = sampleField(F.A, (x * W.x + z * W.y) * A.z - O.x, (-x * W.y + z * W.x) * A.z - O.y);
  const b = sampleField(F.B, (x * W.z + z * W.w) * (A.w * .62) - O.z + .37, (-x * W.w + z * W.z) * A.w - O.w + .61);
  const d = a * .6 + b * .4, thr = B.x, soft = B.y, sh = sstep(thr, thr + soft, d), depth = .8 + .2 * sstep(thr + soft * .5, thr + soft + .10, d), broad = sstep(thr - .10, thr + .12, a);
  return {shade: sh * depth, beam: broad * (1 - sh)};
}

// ───────── 天气导演 ─────────
const KINDS = [   // 名称、概率、覆盖率基准范围、云影深度范围、光束强度
  {id: 'clear', p: .20, cov: [-.07, .03], depth: [.30, .38], beam: 0, amp: .6},   // 基准为负：大部分时间 0，偶尔飘过一点薄云
  {id: 'few', p: .30, cov: [.14, .28], depth: [.34, .44], beam: .08},
  {id: 'broken', p: .30, cov: [.36, .52], depth: [.44, .56], beam: .16},
  {id: 'overcast', p: .20, cov: [.58, .74], depth: [.52, .64], beam: .20},
];
const TAU = Math.PI * 2, smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export const weather = {
  mode: 'natural',   // 'off' | 'natural' | 'test'
  kind: 'broken', cov: 0, depth: 0, speed: 0, master: 0, params: null, lastT: null, offA: [0, 0], offB: [0, 0],
  get active() { return this.mode !== 'off' && this.master > 0.004; },
  // 新的一局：随机（或 &weather= / &wseed= 指定）一种天气
  reseed(seed) {
    const forced = Q('weather'), s = seed !== undefined ? seed : (Q('wseed') !== undefined ? +Q('wseed') : (Math.random() * 4294967296) >>> 0), R = rng(s);
    this.seed = s; this.lastT = null; this.offA = [R() * 50, R() * 50]; this.offB = [R() * 50, R() * 50];
    if (forced === 'off') this.mode = 'off'; else if (forced === 'test') this.mode = 'test';
    let kind = KINDS.find(k => k.id === forced);
    if (!kind) { let r = R(), acc = 0; kind = KINDS[KINDS.length - 1]; for (const k of KINDS) { acc += k.p; if (r < acc) { kind = k; break; } } }
    const lerp = (r, u) => r[0] + (r[1] - r[0]) * u;
    this.params = {
      kind: kind.id, covBase: lerp(kind.cov, R()), amp: kind.amp || 1, depthBase: lerp(kind.depth, R()), beamBase: kind.beam,
      wind: R() * TAU, windB: (R() < .5 ? -1 : 1) * (.18 + R() * .22),     // 风向（云漂去的方向）；B 层与 A 层夹角 10°~23°，一左一右随机
      speedBase: .10 + R() * .16,                                           // 格 / 秒（A 层；1.48 放慢：0.16~0.42 → 0.10~0.26）
      T1: 170 + R() * 130, T2: 60 + R() * 50, T3: 120 + R() * 120, T4: 90 + R() * 100, ph: [R() * TAU, R() * TAU, R() * TAU, R() * TAU],
    };
    this.kind = kind.id;
    return this;
  },
  setMode(m) { this.mode = m === 'test' ? 'test' : m === 'off' ? 'off' : 'natural'; if (this.mode === 'off') this.master = 0; },
  // 每次由主循环调用（约 9 次/秒）：推进时钟、积分偏移、写 uniform；返回「画面是否需要重画」
  tick(tSec) {
    if (this.mode === 'off') { this.master = 0; return false; }
    if (!this.params) this.reseed();
    const P = this.params, dt = this.lastT === null ? 0 : Math.max(0, Math.min(.5, tSec - this.lastT)); this.lastT = tSec;
    let cov, depth, beam, speed, wind;
    if (this.mode === 'test') { cov = .50; depth = .72; beam = .22; speed = .40; wind = .45; }   // 测试：覆盖约一半地图、很深、较快、风向固定
    else {
      cov = Math.max(0, Math.min(.85, P.covBase + P.amp * (.10 * Math.sin(TAU * tSec / P.T1 + P.ph[0]) + .05 * Math.sin(TAU * tSec / P.T2 + P.ph[1]))));   // 覆盖率几分钟一个起伏
      depth = P.depthBase * (.92 + .08 * Math.sin(TAU * tSec / P.T3 + P.ph[2]));
      beam = P.beamBase * smooth(.15, .4, cov);
      speed = P.speedBase * (1 + .22 * Math.sin(TAU * tSec / P.T3 + P.ph[3]));
      wind = P.wind + .20 * Math.sin(TAU * tSec / P.T4 + P.ph[2]);          // 风向小幅摆动 ±11°
    }
    this.cov = cov; this.depth = depth * CLOUD_GAIN; this.speed = speed; this.beam = beam; this.windNow = wind;
    this.master = smooth(.012, .06, cov);                                    // 几乎没云时平滑淡出，彻底没云（< 1.2%）就不用重画
    const F = fields(), windB = wind + (P.windB || .2);
    const spd = speed * 2, sA = spd, sB = spd * .78;                         // 世界单位 / 秒（1 格 = 2 个单位）；B 层慢一点
    this.offA[0] += sA * dt * SCALE_A; this.offB[0] += sB * dt * SCALE_B;     // 偏移沿各自旋转后的 x 轴（= 风向）积分
    CU.uCloudA.value.y = this.depth; CU.uCloudB.value.set(F.thrFor(cov), .07 + .03 * (1 - cov), beam, 0);   // 边缘软度 0.07~0.10（1.45 是 0.12~0.16，云影边缘太糊）
    CU.uCloudW.value.set(Math.cos(wind), Math.sin(wind), Math.cos(windB), Math.sin(windB)); CU.uCloudO.value.set(this.offA[0], this.offA[1], this.offB[0], this.offB[1]);
    return this.master > 0.004;
  },
  info() { return {mode: this.mode, kind: this.mode === 'test' ? 'test' : this.kind, cov: this.cov, depth: this.depth, speed: this.speed, master: this.master, seed: this.seed, beam: this.beam || 0, wind: this.windNow || 0}; },
};
