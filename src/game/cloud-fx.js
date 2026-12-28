// 云影与战场天气（1.45 起；1.46 重做为随机天气）：只有影子，看不到云。
//  · 渲染：一张 128×128 程序噪声图（RGBA8，R / G 两层不同尺度、可平铺），着色器按世界坐标采样两次，对**最终颜色**做「压暗 + 偏冷」调色
//    （1.45 只压暗太阳直射，半球光不动，真机上几乎看不出，所以 1.47 改成调最终颜色）；注入所有受光材质（Standard / Lambert / Phong），插在 colorspace_fragment 之前。
//    不受光的（范围格 / 光圈 / 角标）天然不受影响。世界坐标由 vViewPosition 与主相机 matrixWorld 还原，镜头动云影钉在地上。
//  · 1.50：云缝光束和暖色光斑删掉了（真机上像粒子特效、不自然），只保留云影。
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
//  uCloudA = (总开关 0~1, 云影深度, 云层 A 缩放, 云层 B 缩放)   uCloudB = (阈值, 边缘软度, —, —)
//  uCloudW = (A 层风向 cos, sin, B 层风向 cos, sin)             uCloudO = (A 层偏移 x, y, B 层偏移 x, y)  ——偏移由 CPU 按风速积分，风速变化时不会跳
export const CU = {
  uCloudTex: {value: null}, uCloudCam: {value: new THREE.Matrix4()},
  uCloudA: {value: new THREE.Vector4(0, 0, SCALE_A, SCALE_B)}, uCloudB: {value: new THREE.Vector4(.6, .14, 0, 0)},
  uCloudW: {value: new THREE.Vector4(1, 0, 1, 0)}, uCloudO: {value: new THREE.Vector4(0, 0, 0, 0)},
  uAoTex: {value: null}, uAoBox: {value: new THREE.Vector4(0, 0, 1, 1)}, uAoK: {value: 0}, uWet: {value: new THREE.Vector2(0, 0)},   // 1.63 雨天湿地面（x = 强度，y = 时间）
  uSnowMask: {value: null}, uSnowBox: {value: new THREE.Vector4(-67, -67, 1 / 132, 1 / 132)},   // 1.78 积雪许可图：每格一个像素（66×66，格号 -33..32），0 = 不积雪（沙漠 / 沼泽）
  uSnow: {value: new THREE.Vector2(0, 0)},   // 1.77 雪天积雪（x = 积雪量 0~1，y = 时间，闪点用）
  // 1.52 接触阴影（contact-fx.js 提供贴图）
};

const DECL = `uniform sampler2D uCloudTex; uniform mat4 uCloudCam; uniform vec4 uCloudA, uCloudB, uCloudW, uCloudO; uniform float uCloudK;
uniform sampler2D uAoTex; uniform vec4 uAoBox; uniform float uAoK;
uniform vec2 uWet; uniform float uNoPud; float gmWater = 0.0;
uniform vec2 uSnow; uniform float uSnowK; uniform sampler2D uSnowMask; uniform vec4 uSnowBox;
float gmH(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float gmRings(vec2 p, float cell, float t){
  vec2 g = p / cell, id = floor(g); float h = gmH(id), ph = fract(t * (1.8 + .9 * h) + h * 7.0);
  vec2 o = fract(g) - .5 - (vec2(gmH(id + 3.1), gmH(id + 7.7)) - .5) * .3;
  return smoothstep(.045, .0, abs(length(o) - .30 * ph)) * (1.0 - ph) * (1.0 - ph) * step(h, .55);
}

float cloudShade(vec3 wp){
  vec2 p = wp.xz;
  vec2 pa = vec2(p.x * uCloudW.x + p.y * uCloudW.y, -p.x * uCloudW.y + p.y * uCloudW.x) * uCloudA.z - uCloudO.xy;
  vec2 pb = vec2(p.x * uCloudW.z + p.y * uCloudW.w, -p.x * uCloudW.w + p.y * uCloudW.z) * vec2(uCloudA.w * .62, uCloudA.w) - uCloudO.zw + vec2(.37, .61);
  float a = texture2D(uCloudTex, pa).r;
  float b = texture2D(uCloudTex, pb).g;
  float d = a * .6 + b * .4;
  float thr = uCloudB.x, soft = uCloudB.y;
  float sh = smoothstep(thr, thr + soft, d);
  float depth = mix(.80, 1.0, smoothstep(thr + soft * .5, thr + soft + .10, d));   // 云心比云边略厚（1.45 是 0.45→1，云影区域大部分只有一半深）
  return sh * depth;
}`;
// 1.51：云影分两步。① 光照阶段：云挡的是太阳直射，和物体投影取「并集」（min），所以厚云下单位 / 建筑自身的影子被云影吞掉，不再叠出第二层；
// ② 出颜色前：再整体压暗偏冷一点（只靠 ① 的话，过曝的亮面看不出变化）。1.47–1.50 只有整体等比例压暗，影子和周围地面的反差原样保留。
const SHADE = `float gmCloudS = 0.0, gmCloudOcc = 0.0; vec3 gmSun = vec3(0.0);
if (uCloudA.x > 0.0) {
  float cs = cloudShade((uCloudCam * vec4(-vViewPosition, 1.0)).xyz);
  gmCloudS = clamp(uCloudA.x * uCloudA.y * uCloudK * cs, 0.0, 0.92);       // 云影深度（0~0.92）
  gmCloudOcc = clamp(gmCloudS * 1.6, 0.0, 1.0);                            // 挡掉的直射比例：云心 = 全挡，影子完全消失
}`;
const TONE = `if (gmCloudS > 0.0) {
  vec3 cs_g = (1.0 - gmCloudS * TONE_K) * mix(vec3(1.0), vec3(.80, .89, 1.12), min(1.0, gmCloudS * 1.7));   // 压暗并偏冷（蓝灰）
  gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * cs_g;
}`;
const TONE_K = .50;
// 1.52 接触阴影：按世界 xz 采样地面暗影贴图，离地越高越淡（地面和墙脚 / 树干底部压暗，屋顶树冠不受影响）
const AO = `if (uAoK > 0.0) {
  vec3 awp = (uCloudCam * vec4(-vViewPosition, 1.0)).xyz;
  float ao = texture2D(uAoTex, (awp.xz - uAoBox.xy) * uAoBox.zw).r * (1.0 - smoothstep(0.03, 0.5, awp.y)) * uAoK;
  if (ao > 0.002) gl_FragColor.rgb = min(gl_FragColor.rgb, vec3(1.0)) * mix(vec3(1.0), vec3(.34, .39, .50), ao);
}`;
// 1.63 雨天：整体湿暗偏冷；平地有积水（映灰蓝天光 + 雨点涟漪）；水面转灰、布满涟漪
const WET = `if (uWet.x > 0.0) {
  vec3 wp = (uCloudCam * vec4(-vViewPosition, 1.0)).xyz;
  vec3 col = min(gl_FragColor.rgb, vec3(1.0));
  float lum = dot(col, vec3(.2126, .7152, .0722));
  if (gmWater > .5) {
    col = mix(col, vec3(lum) * vec3(.78, .92, 1.08), .55) * .80;
    col += vec3(.10, .13, .17) * max(gmRings(wp.xz, .30, uWet.y), gmRings(wp.xz + 13.37, .41, uWet.y * .9));
  } else {
    float up = smoothstep(.75, .95, normalize((uCloudCam * vec4(normal, 0.0)).xyz).y);
    col = mix(vec3(lum), col, .92) * mix(.95, .86, up) * vec3(.93, .97, 1.04);          // 湿了：变暗，颜色更沉
    float low = up * (1.0 - smoothstep(.07, .22, wp.y)) * (1.0 - uNoPud);
    if (low > 0.0) {                                                                    // 积水：贴在地里，比地面深，不做凸起高光
      float grass = smoothstep(1.12, 1.45, col.g / max(max(col.r, col.b), .001));        // 草地吸水：只有零星小洼；公路 / 泥地明显
      float n = texture2D(uCloudTex, wp.xz / 12.0).r * .86 + texture2D(uCloudTex, wp.xz / 4.5 + .31).g * .14;   // 以大形状为主，轮廓圆润
      float th = mix(.637, .68, grass);
      float sand = smoothstep(1.3, 1.7, col.r / max(col.b, .001)) * step(col.g, col.r);      // 沙地渗水快：不积水，只整片变深
      low *= (1.0 - sand) * step(gmWater, .1);                                            // 沙滩同样不积水
      float pud = smoothstep(th, th + .03, n) * low;
      col *= 1.0 - .11 * smoothstep(th - .06, th, n) * low;                              // 外圈只是更湿一点，慢慢过渡
      float sky = smoothstep(.38, .66, texture2D(uCloudTex, wp.xz / 5.5 + .63).r);
      col = mix(col, col * .52 + mix(vec3(.008, .018, .036), vec3(.090, .135, .200), sky), pud);
      col += vec3(.09, .12, .16) * gmRings(wp.xz, .26, uWet.y) * pud;
    }
    if (up > 0.0 && wp.y < .4) {                                                        // 干地上的雨点：一闪即逝的小白点
      vec2 g = wp.xz / .34, id = floor(g); float h = gmH(id), ph = fract(uWet.y * (1.6 + h) + h * 9.0), cyc = floor(uWet.y * (1.6 + h) + h * 9.0);
      vec2 o = fract(g) - .2 - .6 * vec2(gmH(id + mod(cyc, 37.0)), gmH(id + 5.0 + mod(cyc, 41.0)));
      col += vec3(.09, .12, .16) * smoothstep(.10, .02, length(o)) * step(ph, .16) * up;
    }
  }
  gl_FragColor.rgb = mix(gl_FragColor.rgb, col, uWet.x);
}`;
// 1.77 雪天积雪：直接改**底色**（diffuseColor），所以光照 / 影子 / 云影 / 接触阴影都照常作用在雪上，不会像贴了一层白。插在 normal_fragment_maps 之后（此时有世界法线、gmWater 已按水面写好）。
// 1.78 改：平原几乎整片盖满（雪天全军行动力下降，地面要一眼是雪地），格子感改用「雪面棋盘明暗 + 细格线」表现；沙漠 / 沼泽整格不积雪（uSnowMask 按世界坐标查格子，连站在那些格上的树 / 石头也不积）；
// 树冠每棵都有（绿色 + 离地高 → 加成，用细噪声让每棵形状随机）；屋顶按「能挂住雪的斜度」放宽（陡屋面也积），公路薄一层。单位材质 userData.noSnow = true 不参与（队色要看得清）。
const SNOWD = `if (uSnow.x > 0.0 && uSnowK > 0.0 && gmWater < .5) {
  vec3 swp = (uCloudCam * vec4(-vViewPosition, 1.0)).xyz;
  vec2 mk = (swp.xz - uSnowBox.xy) * uSnowBox.zw;
  float allow = (mk.x > 0.0 && mk.x < 1.0 && mk.y > 0.0 && mk.y < 1.0) ? texture2D(uSnowMask, mk).r : 1.0;
  float aw = clamp(fwidth(allow), .02, .2); allow = smoothstep(.5 - aw, .5 + aw, allow);
  vec3 swn = normalize((uCloudCam * vec4(normal, 0.0)).xyz);
  vec3 al = diffuseColor.rgb;
  float mx = max(al.r, max(al.g, al.b)), mn = min(al.r, min(al.g, al.b)), sat = (mx - mn) / max(mx, .001), lum = dot(al, vec3(.2126, .7152, .0722));
  float elev = smoothstep(.20, 1.3, swp.y);
  float up = mix(smoothstep(.50, .86, swn.y), smoothstep(.18, .50, swn.y), elev);
  float green = smoothstep(1.06, 1.25, al.g / max(max(al.r, al.b), .001));
  float road = (1.0 - smoothstep(.07, .20, sat)) * (1.0 - smoothstep(.20, .40, lum)) * (1.0 - elev);
  float canopy = green * smoothstep(.30, .75, swp.y);
  float base = mix(SNOW_GROUND, SNOW_ROAD, road);
  float cover = clamp(uSnow.x * (base + SNOW_ELEV * elev) + canopy * .5, 0.0, 1.0) * up;
  if (cover > .004 && allow > .0) {
    float n = texture2D(uCloudTex, swp.xz / 10.0 + .13).r * .5 + texture2D(uCloudTex, swp.xz / mix(3.3, 1.25, canopy) + .41).g * .5;
    float sn = smoothstep(1.0 - cover - .06, 1.0 - cover + .06, n * .85 + .15) * step(.004, cover) * allow;
    vec2 cc = swp.xz * .5 + .5, cf = fract(cc);
    float par = mod(floor(cc.x) + floor(cc.y), 2.0), edge = 1.0 - smoothstep(.0, .035, min(min(cf.x, 1.0 - cf.x), min(cf.y, 1.0 - cf.y)));
    vec3 snowCol = vec3(SNOW_ALB) * (1.0 - (1.0 - elev) * (SNOW_CHECK * par + SNOW_LINE * edge));   // 格子感：雪面棋盘明暗 + 细格线（只在地面，屋顶 / 树冠上不画）
    diffuseColor.rgb = mix(al, snowCol, sn);
    vec2 g = swp.xz / .17, id = floor(g); float h = gmH(id), tw = step(.80, h) * smoothstep(.45, .0, abs(fract(uSnow.y * (.5 + h) + h * 11.0) - .5)) * smoothstep(.10, .02, length(fract(g) - .5));
    totalEmissiveRadiance += vec3(SNOW_LIFT) * sn * (.35 + .65 * elev);                       // 背阴面的雪垫一点底光：屋顶 / 树冠 / 山的背光面不至于灰蓝得看不出是雪
    totalEmissiveRadiance += vec3(.16, .18, .22) * tw * sn * up;                  // 偶尔一闪的雪面反光，很轻
  }
}`;
// three 的光照片段里只有一盏平行光（太阳）：记下它投影前的颜色，投影之后再和云的遮挡取 min
function sunChunk() {
  const c = THREE.ShaderChunk.lights_fragment_begin, info = 'getDirectionalLightInfo( directionalLight, directLight );';
  const i = c.indexOf(info), j = c.indexOf('RE_Direct( directLight', i);
  if (i < 0 || j < 0) throw new Error('cloud-fx：three 的光照片段变了');
  return c.slice(0, i + info.length) + '\n gmSun = directLight.color;' + c.slice(i + info.length, j) + 'directLight.color = min( directLight.color, gmSun * ( 1.0 - gmCloudOcc ) );\n  ' + c.slice(j);
}

const SNOW_CONST = {SNOW_GROUND: '.97', SNOW_ROAD: '.22', SNOW_ELEV: '1.0', SNOW_CHECK: '.075', SNOW_LINE: '.06', SNOW_LIFT: '.16, .18, .22', SNOW_ALB: '.86, .91, 1.0'};
export function injectCloud(shader, k = 1, noPud = 0, mat = null) {
  const f = shader.fragmentShader;
  if (!f.includes('#include <lights_fragment_begin>') || !f.includes('#include <colorspace_fragment>') || f.includes('uCloudTex')) return;   // 不受光的材质 / 已经注入过
  CU.uCloudTex.value = fields().tex;
  for (const n of ['uCloudTex', 'uCloudCam', 'uCloudA', 'uCloudB', 'uCloudW', 'uCloudO', 'uAoTex', 'uAoBox', 'uAoK', 'uWet', 'uSnow', 'uSnowMask', 'uSnowBox']) shader.uniforms[n] = CU[n];
  shader.uniforms.uCloudK = {value: k}; shader.uniforms.uNoPud = {value: noPud}; shader.uniforms.uSnowK = {get value() { return mat && mat.userData && mat.userData.noSnow ? 0 : 1; }};   // 1.79 活读：材质的 noSnow 标记在编译之后才补上也生效（单位的材质有的是后来才建的）
  shader.fragmentShader = f.replace('#include <common>', '#include <common>\n' + DECL)
    .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SNOWD.replace(/SNOW_[A-Z]+/g, m => SNOW_CONST[m]))
    .replace('#include <lights_fragment_begin>', SHADE + '\n' + sunChunk())
    .replace('#include <colorspace_fragment>', TONE.replace('TONE_K', TONE_K.toFixed(2)) + '\n' + AO + '\n' + WET + '\n#include <colorspace_fragment>');
}
let installed = false;
// 必须在任何材质第一次编译之前调用（world.js 顶层）：给所有没有自己 onBeforeCompile 的材质一个默认注入；自己覆盖了的（水面）手动 injectCloud，链着 prev 的（变灰）会自动带上
export function installCloud() {
  if (installed) return; installed = true;
  THREE.Material.prototype.onBeforeCompile = function (shader) { injectCloud(shader, this.userData && this.userData.cloudK != null ? this.userData.cloudK : 1, this.userData && this.userData.noPud ? 1 : 0, this); };
}

// ───────── 天气导演 ─────────
const KINDS = [   // 名称、概率、覆盖率基准范围、云影深度范围（1.50 加深，接近测试档的 .72）
  {id: 'clear', p: .20, cov: [-.07, .03], depth: [.48, .56], amp: .6},   // 基准为负：大部分时间 0，偶尔飘过一点薄云
  {id: 'few', p: .30, cov: [.16, .30], depth: [.56, .64]},
  {id: 'broken', p: .30, cov: [.36, .50], depth: [.60, .68]},
  {id: 'overcast', p: .20, cov: [.52, .64], depth: [.58, .66]},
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
      kind: kind.id, covBase: lerp(kind.cov, R()), amp: kind.amp || 1, depthBase: lerp(kind.depth, R()),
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
    let cov, depth, speed, wind;
    if (this.mode === 'test') { cov = .50; depth = .72; speed = .40; wind = .45; }   // 测试：覆盖约一半地图、很深、较快、风向固定
    else {
      cov = Math.max(0, Math.min(.85, P.covBase + P.amp * (.10 * Math.sin(TAU * tSec / P.T1 + P.ph[0]) + .05 * Math.sin(TAU * tSec / P.T2 + P.ph[1]))));   // 覆盖率几分钟一个起伏
      depth = P.depthBase * (.92 + .08 * Math.sin(TAU * tSec / P.T3 + P.ph[2]));
      speed = P.speedBase * (1 + .22 * Math.sin(TAU * tSec / P.T3 + P.ph[3]));
      wind = P.wind + .20 * Math.sin(TAU * tSec / P.T4 + P.ph[2]);          // 风向小幅摆动 ±11°
    }
    this.cov = cov; this.depth = depth * CLOUD_GAIN; this.speed = speed; this.windNow = wind;
    this.master = smooth(.012, .06, cov);                                    // 几乎没云时平滑淡出，彻底没云（< 1.2%）就不用重画
    const F = fields(), windB = wind + (P.windB || .2);
    const spd = speed * 2, sA = spd, sB = spd * .78;                         // 世界单位 / 秒（1 格 = 2 个单位）；B 层慢一点
    this.offA[0] += sA * dt * SCALE_A; this.offB[0] += sB * dt * SCALE_B;     // 偏移沿各自旋转后的 x 轴（= 风向）积分
    CU.uCloudA.value.y = this.depth; CU.uCloudB.value.set(F.thrFor(cov), .07 + .03 * (1 - cov), 0, 0);   // 边缘软度 0.07~0.10（1.45 是 0.12~0.16，云影边缘太糊）
    CU.uCloudW.value.set(Math.cos(wind), Math.sin(wind), Math.cos(windB), Math.sin(windB)); CU.uCloudO.value.set(this.offA[0], this.offA[1], this.offB[0], this.offB[1]);
    return this.master > 0.004;
  },
  info() { return {mode: this.mode, kind: this.mode === 'test' ? 'test' : this.kind, cov: this.cov, depth: this.depth, speed: this.speed, master: this.master, seed: this.seed, wind: this.windNow || 0}; },
};

// 1.78 积雪许可图：blocked 是不许积雪的格子（'x,z' 字符串集合：沙漠、沼泽）；换关卡时重建。图外一律允许。
const SNOW_N = 66, SNOW_ORG = -33;
// softs = [{cells, field}]：这些格里 field <= 0 的部分是草边，照常积雪（所以图按每格 32×32 像素存，单通道）。
// 2.08：原来 8×8（每点 0.25）比草边（0.07–0.16）还粗，雪天沙漠 / 沼泽外缘露一圈绿；现在 1/16 一点，并让雪压过分界线 SNOW_LAP
export function setSnowMask(blocked, softs = []) {
  const K = 32, W = SNOW_N * K, d = new Uint8Array(W * W).fill(255), SNOW_LAP = .035, SPAN = .25;   // 2.12：草边格存「离分界线多远」（0.5 = 分界线），线性采样后边缘是平滑曲线
  for (const k of blocked) {
    const [x, z] = k.split(',').map(Number), i = x - SNOW_ORG, j = z - SNOW_ORG;
    if (!(i >= 0 && j >= 0 && i < SNOW_N && j < SNOW_N)) continue;
    const soft = softs.find(q => q.field && q.cells.has(k));
    for (let b = 0; b < K; b++) for (let a = 0; a < K; a++) {
      const v = soft ? .5 + (SNOW_LAP - soft.field(x * 2 - 1 + (a + .5) * 2 / K, z * 2 - 1 + (b + .5) * 2 / K)) / SPAN : 0;
      d[(j * K + b) * W + i * K + a] = Math.round(Math.max(0, Math.min(1, v)) * 255);
    }
  }
  if (CU.uSnowMask.value) CU.uSnowMask.value.dispose();
  const t = new THREE.DataTexture(d, W, W, THREE.RedFormat); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true;
  CU.uSnowMask.value = t;
}
