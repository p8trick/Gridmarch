// 1.45 云影：只让「太阳直射」那部分光按世界坐标随时间忽明忽暗，不画云本体、不动环境光（半球光）。
//  · 一张 128×128 的程序噪声图（RGBA8，R / G 两层不同尺度、可平铺），着色器里按世界坐标采样两次、缓慢漂移，smoothstep 出软边；
//  · 注入进所有「受光」材质（MeshStandard / Lambert / Phong 的 lights_fragment_end 之后）：reflectedLight.directDiffuse / directSpecular × (1 − 强度 × 云影)；
//    不受光的（范围格 / 光圈 / 角标，MeshBasic 和自写着色器）天然不受影响，所以蓝色范围格始终清晰；
//  · 世界坐标由 vViewPosition 和主相机的 matrixWorld 还原（uCloudCam），镜头平移 / 缩放 / 旋转时云影钉在地上；
//  · 兵工厂转台 / 详细面板用同一套材质画别的相机：world.cloudBegin / cloudEnd 只在主画面那一次 render 前后打开，其余时候强度为 0（着色器里 if (uCloudA.x > 0.) 直接跳过）；
//  · 单个材质的响应系数：material.userData.cloudK（默认 1）。水面材质自己有 onBeforeCompile，要手动调 injectCloud（见 water-fx.js）。
import * as THREE from 'three';

const q = (/[?&]cloud=([\d.]+)/.exec(typeof location !== 'undefined' ? location.search : '') || [])[1];
export const CLOUD_STRENGTH = q !== undefined ? +q : 0.28;   // 云影最深处把太阳直射压暗的比例（调试：?cloud=0.5）
const SIZE = 128, SCALE_A = 1 / 44, SCALE_B = 1 / 18;       // 两层云的世界周期：44 / 18 个世界单位（= 22 / 9 格）；每层内部再叠 4 / 8 / 16 格点的倍频（最大的云块约 5 格）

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
function makeTexture() {
  const A = periodicField(1337), B = periodicField(7331), d = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) { d[i * 4] = Math.round(A[i] * 255); d[i * 4 + 1] = Math.round(B[i] * 255); d[i * 4 + 2] = 0; d[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(d, SIZE, SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = t.minFilter = THREE.LinearFilter; t.colorSpace = THREE.NoColorSpace; t.needsUpdate = true; return t;
}

// 所有注入过的着色器共用这组 uniform（引用同一个对象）：uCloudA = (强度, 时间秒, 云层 A 缩放, 云层 B 缩放)
export const CU = {uCloudTex: {value: null}, uCloudCam: {value: new THREE.Matrix4()}, uCloudA: {value: new THREE.Vector4(0, 0, SCALE_A, SCALE_B)}};

const DECL = `uniform sampler2D uCloudTex; uniform mat4 uCloudCam; uniform vec4 uCloudA; uniform float uCloudK;
float cloudShade(vec3 wp){
  vec2 p = wp.xz; float t = uCloudA.y;
  float a = texture2D(uCloudTex, p * uCloudA.z + vec2(.0128, .0046) * t).r;
  float b = texture2D(uCloudTex, p * uCloudA.w + vec2(.0243, -.0063) * t + vec2(.37, .61)).g;
  return smoothstep(.54, .74, a * .6 + b * .4);
}`;
const USE = `if (uCloudA.x > 0.0) { vec3 cwp = (uCloudCam * vec4(-vViewPosition, 1.0)).xyz; float cs = uCloudA.x * uCloudK * cloudShade(cwp); reflectedLight.directDiffuse *= 1.0 - cs; reflectedLight.directSpecular *= 1.0 - cs; }`;

export function injectCloud(shader, k = 1) {
  const f = shader.fragmentShader;
  if (!f.includes('#include <lights_fragment_end>') || f.includes('uCloudTex')) return;   // 不受光的材质 / 已经注入过
  if (!CU.uCloudTex.value) CU.uCloudTex.value = makeTexture();
  shader.uniforms.uCloudTex = CU.uCloudTex; shader.uniforms.uCloudCam = CU.uCloudCam; shader.uniforms.uCloudA = CU.uCloudA; shader.uniforms.uCloudK = {value: k};
  shader.fragmentShader = f.replace('#include <common>', '#include <common>\n' + DECL).replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n' + USE);
}

let installed = false;
// 必须在任何材质第一次编译之前调用（world.js 顶层）：给所有没有自己 onBeforeCompile 的材质一个默认注入；自己覆盖了的（水面）手动 injectCloud，链着 prev 的（变灰）会自动带上
export function installCloud() {
  if (installed) return; installed = true;
  THREE.Material.prototype.onBeforeCompile = function (shader) { injectCloud(shader, this.userData && this.userData.cloudK != null ? this.userData.cloudK : 1); };
}
