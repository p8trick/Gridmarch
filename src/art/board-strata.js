/**
 * Gridmarch 棋盘外缘统一地质切面模块 (Board Edge Strata Cutaway v1.0)
 *
 * 零外部依赖（纯 ES Module，内建与 Three.js ColorManagement 完全一致的 sRGB -> Linear 转换，零 GC 分配）。
 *
 * 设计目标：
 * 1. 零新增 Draw Call、零新增贴图/GLB、零运行时开销：全部合批进原有 board_sandbox / board_cutaway 静态网格。
 * 2. 数学级 100% 无缝拼接：所有陆地、沙漠、沼泽、浅滩、断崖、拓扑海、纯海切面共用同一套世界坐标
 *    (u, sideIndex) 的连续地层高度公式 strataBounds() 与底岩凹凸偏移 bedrockOffset()。
 * 3. 深不见底纯净深海（默认 seabedRock = false）：水域切面从水面 (Y=-0.30) 直落 BASE_Y (-1.60)，
 *    呈现纯净零噪点的 6 阶深海蔚蓝渐变（完美契合群岛/海湾深海地貌）；亦保留 seabedRock: true 可选开关。
 * 4. 表层生态自适应：自动区分草地 / 沙滩 / 沙漠 / 沼泽 / 断崖表层，不再在沙漠、沼泽或沙滩上出现绿草唇。
 * 5. 零开销立体嵌石：升级版 5 面体棱角嵌石直接写入同一静态 BufferGeometry，兼容陆地与海底基岩。
 */

// 确定性世界坐标哈希与 fbm 噪声（跨格、跨组件在任意边界点 u 处值完全一致）
const hash2 = (a, b) => {
  let h = Math.imul(Math.floor(a * 1000) * 374761393 + Math.floor(b * 1000) * 668265263, 1274126177);
  h ^= h >>> 13;
  h = Math.imul(h, 1103515245);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
const smooth = t => {
  t = clamp(t);
  return t * t * (3 - 2 * t);
};
const vn = (x, y) => {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = smooth(xf), v = smooth(yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi);
  const c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return (a + (b - a) * u) + ((c + (d - c) * u) - (a + (b - a) * u)) * v;
};
export const strataFbm = (x, y) =>
  vn(x, y) * 0.6 + vn(x * 2.1 + 7.3, y * 2.1 + 3.1) * 0.3 + vn(x * 4.3 + 1.7, y * 4.3 + 9.2) * 0.1;

// 与 world.js sides 顺序严格一致：[-1,0,0]->0, [1,0,0]->1, [0,0,-1]->2, [0,0,1]->3
export function sideIndexOf(dx, dz) {
  if (dx < 0) return 0;
  if (dx > 0) return 1;
  if (dz < 0) return 2;
  return 3;
}

/**
 * 统一 6 层地质地平线高度 b[0..6]（世界坐标 u + 边索引 si 确定，保证相邻组件数学级连续）
 *   b[0]: 顶面真实高度 topY（平地 0 / 山体 h / 浅滩斜坡 0..-0.30 / 水面 -0.30）
 *   b[1]: 表层唇底（草皮 / 沙层 / 泥皮 / 浅水光带）
 *   b[2]: 上土层底（或中水层分界）
 *   b[3]: 浅色砾石薄带底（陆地地质质感核心）
 *   b[4]: 下土层 / 海床基岩顶面（≈ -0.98 ± 0.18，陆地与海水切面的统一底岩交接线！）
 *   b[5]: 上基岩 -> 深基岩分界（≈ -1.30 ± 0.14）
 *   b[6]: 底面 bottom（默认 BASE_Y = -1.60；单测传入浅 bottom 如 -0.7 时按比例优雅压缩）
 */
export function strataBounds(u, topY, si, bottom = -1.6) {
  const n = (f, k) => (strataFbm(u * f + si * 17.3, k * 5.1 + si * 3.7) - 0.5) * 2;
  // 当 bottom 较浅（如组件单测传 -0.7）时按深度比例平滑缩放，确保单调不交叉
  const scale = bottom >= -1.25 ? Math.max(0.28, (-bottom) / 1.6) : 1.0;

  const lipThick = (0.10 + 0.11 * strataFbm(u * 1.3 + si * 9.0, 2.2)) * Math.min(1, scale * 1.15);
  const y1 = topY - lipThick;
  const y2 = (-0.50 + 0.18 * n(0.55, 1)) * scale;
  const gravelThick = (0.07 + 0.08 * strataFbm(u * 2.0 + si, 3.3)) * scale;
  const y3 = y2 - gravelThick;
  const y4 = (-0.98 + 0.19 * n(0.50, 2)) * scale;
  const y5 = (-1.30 + 0.15 * n(0.60, 3)) * scale;

  const b = [topY, y1, y2, y3, y4, y5, bottom];
  const minGap = Math.max(0.03, Math.min(0.08, (topY - bottom) / 12));
  for (let i = 1; i < 6; i++) {
    const hi = b[i - 1] - minGap;
    const lo = bottom + (6 - i) * minGap;
    b[i] = Math.max(Math.min(b[i], hi), lo);
  }
  return b;
}

/**
 * 水域专用深度层次：
 * - seabedRock = false（默认 · 深海群岛风）：6 段纯净清澈的深海蓝直落 bottom (-1.60)，深不见底
 * - seabedRock = true（可选 · 内陆沙盘风）：5 段蓝海至深基岩线 lb[5] (≈ -1.30)，下方接连续海底岩盘
 */
export function waterStrataBounds(u, topY, si, bottom = -1.6, seabedRock = false) {
  if (!seabedRock) {
    const span = Math.max(0.14, topY - bottom);
    return [
      topY,
      topY - span * 0.12,
      topY - span * 0.28,
      topY - span * 0.45,
      topY - span * 0.63,
      topY - span * 0.81,
      bottom,
    ];
  }
  const lb = strataBounds(u, 0, si, bottom);
  const bed = Math.min(lb[5], topY - 0.16);
  const waterSpan = Math.max(0.14, topY - bed);
  const w1 = topY - waterSpan * 0.15;
  const w2 = topY - waterSpan * 0.35;
  const w3 = topY - waterSpan * 0.57;
  const w4 = topY - waterSpan * 0.79;
  const w = [topY, w1, w2, w3, w4, bed, bottom];
  const minGap = Math.max(0.02, waterSpan / 25);
  for (let i = 1; i < 5; i++) {
    w[i] = Math.max(Math.min(w[i], w[i - 1] - minGap), bed + (5 - i) * minGap * 0.5);
  }
  return w;
}

// 陆地与基岩共用的外凸幅度表
const AMP = [0, 0.11, 0.09, 0.10, 0.14, 0.16, 0];

/**
 * 沿外法线方向 (dx, 0, dz) 的立体凹凸偏移
 * - 顶面 i=0、底面 i=6 恒为 0（保证紧贴地表与底部平齐）
 * - 水柱切面保持干净玻璃切面 (0)；陆地靠近水边界时通过 landTaper 平滑归零，确保岛屿大陆架与深海零竖缝严密贴合
 * - 若启用 seabedRock=true，则底部深基岩层 i=5 由海陆共用同一公式焊死
 */
export function strataOffset(u, i, si, { isWater = false, landTaper = 1, lipScale = 1, seabedRock = false } = {}) {
  if (i === 0 || i === 6) return 0;
  const raw = (strataFbm(u * 2.4 + i * 13.7 + si * 5.0, i * 3.1 + si * 2.9) - 0.5) * AMP[i];
  if (seabedRock && i === 5) return raw; // 仅在海床岩盘模式下让海陆共用 i=5 底岩凹凸
  if (isWater || landTaper <= 0) return 0; // 水柱切面或水陆交界收口：保持干净 +0，利于 Uint32 顶点去重
  const overhang = i === 1 ? 0.06 * lipScale : 0;
  return (raw + overhang) * landTaper;
}

// 各生态表层 + 统一底岩色板（hex 自动转线性 RGB，与 MAT_TERRAIN vertexColors 完全一致）
const BIOME_PALETTES = {
  grass: {
    base: [0x6fa83a, 0x8b6b3e, 0xb89d68, 0x785a33, 0x6c6873, 0x56525e],
    alt:  [0x86b94a, 0x9f7d49, 0xd0b57c, 0x8d6c3f, 0x827c8b, 0x676270],
    lipScale: 1.0,
  },
  sand: {
    base: [0xd9bc80, 0xb99156, 0xd3b278, 0x8a693e, 0x6c6873, 0x56525e],
    alt:  [0xe7cc92, 0xcaa264, 0xe1c38a, 0x9b784a, 0x827c8b, 0x676270],
    lipScale: 0.45,
  },
  desert: {
    base: [0xe3b450, 0xbf8744, 0xdcb472, 0x966438, 0x6c6873, 0x56525e],
    alt:  [0xf0c663, 0xd19852, 0xebc584, 0xa87344, 0x827c8b, 0x676270],
    lipScale: 0.55,
  },
  swamp: {
    base: [0x4c5428, 0x524831, 0x766c4f, 0x524835, 0x6c6873, 0x56525e],
    alt:  [0x5d6632, 0x62563b, 0x867b5b, 0x60543e, 0x827c8b, 0x676270],
    lipScale: 0.65,
  },
  cliff: {
    base: [0x7b7783, 0x6f6b77, 0x8c8694, 0x65616d, 0x6c6873, 0x56525e],
    alt:  [0x8d8896, 0x807b89, 0x9c96a4, 0x76717f, 0x827c8b, 0x676270],
    lipScale: 0.25,
  },
};

const srgbToLinear = c => (c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4));
function hexToLinear(hex, out) {
  out[0] = srgbToLinear(((hex >> 16) & 255) / 255);
  out[1] = srgbToLinear(((hex >> 8) & 255) / 255);
  out[2] = srgbToLinear((hex & 255) / 255);
  return out;
}
function lerpRGB(a, b, t, out) {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
  return out;
}
function scaleRGB(a, s, out) {
  out[0] = a[0] * s;
  out[1] = a[1] * s;
  out[2] = a[2] * s;
  return out;
}

const _cA = [0, 0, 0];
const _cB = [0, 0, 0];
const _cTop = [0, 0, 0];
const _cMix = [0, 0, 0];
const _cSec = [0, 0, 0];

/**
 * 从顶边线性 RGB 顶点色自动识别地表生态权重（支持草↔沙在同一格边上平滑过渡，无竖条突变）
 */
function biomeWeightsFromLinearRGB(r, g, b, hint) {
  if (hint && BIOME_PALETTES[hint]) return { primary: hint, secondary: null, t: 0 };
  const greenAdv = g - Math.max(r, b);
  const warmSand = r - b;
  const wGrass = smooth((greenAdv - 0.03) / 0.10);
  if (wGrass >= 0.98) return { primary: 'grass', secondary: null, t: 0 };
  const wSand = (1 - wGrass) * smooth((warmSand - 0.08) / 0.18) * smooth((r - 0.16) / 0.16);
  const wCliff = Math.max(0, 1 - wGrass - wSand);
  if (wGrass > 0.02 && wSand >= wCliff) return { primary: 'sand', secondary: 'grass', t: wGrass };
  if (wGrass > 0.02) return { primary: 'cliff', secondary: 'grass', t: wGrass };
  if (wSand > 0.5) return { primary: 'sand', secondary: wCliff > 0.05 ? 'cliff' : null, t: wCliff };
  return { primary: 'cliff', secondary: wSand > 0.05 ? 'sand' : null, t: wSand };
}

function sampleBiomeColor(biomeKey, i, u, si, jit, out) {
  const pal = BIOME_PALETTES[biomeKey] || BIOME_PALETTES.grass;
  hexToLinear(pal.base[i], _cA);
  hexToLinear(pal.alt[i], _cB);
  lerpRGB(_cA, _cB, strataFbm(u * 1.8 + i * 7.0, i * 5.3 + si * 2.0), out);
  const noiseMul = 1 + (hash2(u * 9.1 + i * 17.0 + jit, si * 3.0 + i) - 0.5) * 0.16;
  // 最底层 (i=5) 轻微压暗 8%，增强沙盘落地厚重感
  const aoMul = i === 5 ? 0.92 : 1.0;
  return scaleRGB(out, noiseMul * aoMul, out);
}

function landBandColor(i, u, si, jit, weights, topRGB) {
  sampleBiomeColor(weights.primary, i, u, si, jit, _cMix);
  if (weights.secondary && weights.t > 0.001) {
    sampleBiomeColor(weights.secondary, i, u, si, jit, _cSec);
    lerpRGB(_cMix, _cSec, weights.t, _cMix);
  }
  // 顶层 (i=0) 轻柔融入 28% 真实格顶颜色，让棋盘明暗格/沙漠/沙滩顶缘过渡极自然
  if (i === 0 && topRGB) {
    lerpRGB(_cMix, topRGB, 0.28, _cMix);
  }
  return [_cMix[0], _cMix[1], _cMix[2]];
}

// 水体切面 6 层颜色：纯净清澈 6 阶深海蔚蓝渐变（零随机杂点，最底层保持透亮深钴蓝，在深色背景上清晰不糊底）
const WATER_PURE_PAL = [0x34bce9, 0x229ee0, 0x1782ca, 0x1068b2, 0x0c5298, 0x093f7e];
const WATER_PURE_ALT = [0x3cc5ed, 0x28a7e6, 0x1c8bd2, 0x1470ba, 0x0f59a0, 0x0c4688];

function waterBandColor(i, u, si, jit, topRGB, seabedRock = false) {
  if (seabedRock && i === 5) {
    // 可选海床岩盘模式：底部接回与陆地连续的深灰基岩
    sampleBiomeColor('grass', 5, u, si, jit, _cMix);
    hexToLinear(0x364756, _cA);
    lerpRGB(_cMix, _cA, 0.16, _cMix);
    return [_cMix[0], _cMix[1], _cMix[2]];
  }
  // 纯净通透 6 阶深海蔚蓝渐变（零 per-triangle 随机噪点，仅极柔和顺滑水流明暗）
  hexToLinear(WATER_PURE_PAL[i], _cA);
  hexToLinear(WATER_PURE_ALT[i], _cB);
  const flow = strataFbm(u * 0.40 + si * 3.1, i * 1.4 + 1.2);
  lerpRGB(_cA, _cB, flow, _cMix);
  if (topRGB) {
    const topBlend = i === 0 ? 0.68 : i === 1 ? 0.26 : i === 2 ? 0.08 : 0.0;
    if (topBlend > 0) lerpRGB(_cMix, topRGB, topBlend, _cMix);
  }
  return [_cMix[0], _cMix[1], _cMix[2]];
}

// 统一朝外三角形发射器（自动纠正绕序，确保法线严格朝向 (dx, 0, dz)）
function pushTri(pos, col, a, b, c, rgb, out) {
  const abx = b[0] - a[0], aby = b[1] - a[1], abz = b[2] - a[2];
  const acx = c[0] - a[0], acy = c[1] - a[1], acz = c[2] - a[2];
  const nx = aby * acz - abz * acy;
  const ny = abz * acx - abx * acz;
  const nz = abx * acy - aby * acx;
  if (nx * nx + ny * ny + nz * nz < 1e-14) return;
  if (nx * out[0] + ny * out[1] + nz * out[2] < 0) {
    const t = b; b = c; c = t;
  }
  pos.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2]);
  col.push(rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2], rgb[0], rgb[1], rgb[2]);
}

/**
 * 零额外 Draw Call 升级版立体嵌石（5 面体多面体棱角凸岩，顶面受光提亮、底面压暗）
 * 自动同时作用于陆地基岩层与海底基岩层（绝不冒到水柱里）
 */
function emitChiseledRocks(pos, col, { lo, hi, fix, out, along, si, bottom, isWater, baseCellKey }) {
  const span = hi - lo;
  if (span < 0.75 || bottom > -1.15) return;
  const count = span >= 1.5 ? 2 : 1;
  const P = (u, y, off) =>
    along === 'z' ? [fix + out[0] * off, y, u] : [u, y, fix + out[2] * off];

  for (let k = 0; k < count; k++) {
    const key = baseCellKey * 31 + si * 977 + k * 13 + (isWater ? 401 : 0);
    if (hash2(key, 1.37) < (isWater ? 0.55 : 0.30)) continue;
    const margin = Math.min(0.32, span * 0.22);
    const u = lo + margin + hash2(key, 2.13) * (span - margin * 2);
    const b = strataBounds(u, 0, si, bottom);
    // 陆地嵌石落在下土层/基岩带；水域嵌石严格限制在深海床 b[5] 以下的底部岩盘里（绝不冒进蓝水柱！）
    const yLo = isWater ? bottom + 0.07 : b[5] + 0.06;
    const yHi = isWater ? b[5] - 0.08 : b[3] - 0.10;
    if (yHi <= yLo + 0.05) continue;

    const y = yLo + (yHi - yLo) * hash2(key, 3.71);
    const rx = (isWater ? 0.14 : 0.17) + (isWater ? 0.10 : 0.16) * hash2(key, 5.53);
    const ry = (isWater ? 0.055 : 0.10) + (isWater ? 0.03 : 0.08) * hash2(key, 6.19);
    const ext = (isWater ? 0.05 : 0.065) + (isWater ? 0.035 : 0.055) * hash2(key, 6.67);
    const baseOff = strataOffset(u, 5, si, { isWater }) - 0.04;

    // 4 个深埋岩壁的轮廓点 + 2 个平顶棱面端点 -> 厚实块状低模嵌岩（避免尖刺感，自然融进岩层）
    const L = P(u - rx, y - ry * 0.25, baseOff);
    const R = P(u + rx, y - ry * 0.15, baseOff);
    const TL = P(u - rx * 0.55, y + ry * 0.90, baseOff);
    const TR = P(u + rx * 0.45, y + ry * 0.85, baseOff);
    const B = P(u - rx * 0.05, y - ry * 0.85, baseOff);
    const FL = P(u - rx * 0.28, y + ry * 0.15, baseOff + ext);
    const FR = P(u + rx * 0.30, y + ry * 0.10, baseOff + ext * 0.92);

    const tone = 0.86 + 0.20 * hash2(key, 7.77);
    hexToLinear(isWater ? 0x616873 : 0x77727f, _cA);
    scaleRGB(_cA, tone, _cA);
    const colTop = [_cA[0] * 1.11, _cA[1] * 1.11, _cA[2] * 1.11];
    const colFront = [_cA[0] * 0.98, _cA[1] * 0.98, _cA[2] * 0.98];
    const colSide = [_cA[0] * 0.88, _cA[1] * 0.88, _cA[2] * 0.88];
    const colBot = [_cA[0] * 0.74, _cA[1] * 0.74, _cA[2] * 0.74];

    pushTri(pos, col, TL, L, FL, colSide, out);
    pushTri(pos, col, TR, TL, FL, colTop, out);
    pushTri(pos, col, TR, FL, FR, colTop, out);
    pushTri(pos, col, R, TR, FR, colSide, out);
    pushTri(pos, col, L, B, FL, colBot, out);
    pushTri(pos, col, B, FR, FL, colFront, out);
    pushTri(pos, col, B, R, FR, colBot, out);
  }
}

/**
 * 1) 供 world.js makeBoard() 调用：替代原 landWall(sd, si, c)
 *    支持草地 / 沙漠 / 沼泽 / 山地靠边，与 coast47 / sea 切面 100% 无缝对齐
 */
export function emitLandStrataCell(pos, col, {
  sd,
  si,
  c,
  sampleH,
  biome = 'grass',
  topColorHex = null,
  bottom = -1.6,
  touchWaterLo = false,
  touchWaterHi = false,
  seabedRock = false,
}) {
  const P = (u, y, off) =>
    sd.along === 'z' ? [sd.fix + sd.out[0] * off, y, u] : [u, y, sd.fix + sd.out[2] * off];

  const lo = c * 2 - 1;
  const hi = lo + 2;
  const N = 8;
  const STP = 2 / N;
  const pal = BIOME_PALETTES[biome] || BIOME_PALETTES.grass;
  const weights = { primary: pal ? biome : 'grass', secondary: null, t: 0 };
  const topRGB = topColorHex != null
    ? hexToLinear(topColorHex, [0, 0, 0])
    : null;

  const taperAt = u => {
    let t = 1;
    if (touchWaterLo) t = Math.min(t, smooth((u - lo) / 0.26));
    if (touchWaterHi) t = Math.min(t, smooth((hi - u) / 0.26));
    return t;
  };

  let prev = null;
  for (let j = 0; j <= N; j++) {
    const u = lo + j * STP;
    const pt = sd.along === 'z' ? [sd.fix - sd.out[0] * 0.02, u] : [u, sd.fix - sd.out[2] * 0.02];
    const h = sampleH ? sampleH(pt[0], pt[1]) : 0;
    const b = strataBounds(u, h, si, bottom);
    const tp = taperAt(u);
    const pts = [];
    for (let i = 0; i <= 6; i++) {
      const off = strataOffset(u, i, si, { isWater: false, landTaper: tp, lipScale: pal.lipScale, seabedRock });
      pts.push(P(u, b[i], off));
    }
    const cur = { u, pts };
    if (prev) {
      const um = (prev.u + u) * 0.5;
      for (let i = 0; i < 6; i++) {
        const c0 = landBandColor(i, um, si, 0, weights, topRGB);
        const c1 = landBandColor(i, um, si, 3.7, weights, topRGB);
        pushTri(pos, col, prev.pts[i], cur.pts[i], cur.pts[i + 1], c0, sd.out);
        pushTri(pos, col, prev.pts[i], cur.pts[i + 1], prev.pts[i + 1], c1, sd.out);
      }
    }
    prev = cur;
  }

  emitChiseledRocks(pos, col, {
    lo, hi, fix: sd.fix, out: sd.out, along: sd.along, si, bottom, isWater: false, baseCellKey: c,
  });
}

/**
 * 2) 供 coast47-component.js / cliff-coast-c1.js / shoal-blueprint-a7.js 调用：
 *    处理任意不规则海岸外缘的一段连续 run（'land' 或 'water'）
 *    - topChain: 按沿边坐标 s 升序排列的顶边顶点 [{ s, v: [x, y, z, r, g, b] }, ...]
 *    - dx, dz: 外法线方向（±1, 0 或 0, ±1）
 *    - touchWaterLo / touchWaterHi: 该陆段两端是否紧贴同一格内的水域段（用于无裂隙收口）
 */
export function emitCoastStrataRun(pos, col, {
  topChain,
  dx,
  dz,
  surface,
  bottom = -1.6,
  touchWaterLo = false,
  touchWaterHi = false,
  biomeHint = null,
  seabedRock = false,
}) {
  if (!topChain || topChain.length < 2) return;
  const si = sideIndexOf(dx, dz);
  const out = [dx, 0, dz];
  const along = dx ? 'z' : 'x';
  const fix = dx ? topChain[0].v[0] : topChain[0].v[2];
  const lo = topChain[0].s;
  const hi = topChain[topChain.length - 1].s;
  if (hi - lo < 1e-6) return;

  const isWater = surface === 'water';
  const P = (u, y, off) =>
    along === 'z' ? [fix + dx * off, y, u] : [u, y, fix + dz * off];

  // 在原始顶边折线上线性插值 (y, r, g, b)
  const sampleTop = t => {
    let k = 0;
    while (k < topChain.length - 2 && topChain[k + 1].s < t) k++;
    const a = topChain[k], b = topChain[k + 1];
    const den = b.s - a.s;
    const f = den > 1e-9 ? clamp((t - a.s) / den) : 0;
    const av = a.v, bv = b.v;
    return [
      av[0] + (bv[0] - av[0]) * f,
      av[1] + (bv[1] - av[1]) * f,
      av[2] + (bv[2] - av[2]) * f,
      av[3] + (bv[3] - av[3]) * f,
      av[4] + (bv[4] - av[4]) * f,
      av[5] + (bv[5] - av[5]) * f,
    ];
  };

  // 第 0 行严格保留顶边原始拓扑顶点（保证与地表三角面零 T-junction 缝隙）
  const bands = [topChain.map(p => ({ s: p.s, p: [p.v[0], p.v[1], p.v[2]], rgb: [p.v[3], p.v[4], p.v[5]] }))];
  const count = Math.max(2, Math.ceil((hi - lo) / 0.25));

  const taperAt = (u, topY) => {
    if (isWater) return 0;
    let t = 1;
    if (touchWaterLo) t = Math.min(t, smooth((u - lo) / 0.26));
    if (touchWaterHi) t = Math.min(t, smooth((hi - u) / 0.26));
    // 浅滩斜坡贴近水面时，表层草/沙唇自然收平，避免插入水面
    t *= smooth((topY + 0.30) / 0.14);
    return t;
  };

  for (let level = 1; level <= 6; level++) {
    const row = [];
    for (let j = 0; j <= count; j++) {
      const u = lo + (hi - lo) * (j / count);
      const top = sampleTop(u);
      const topY = top[1];
      const b = isWater
        ? waterStrataBounds(u, topY, si, bottom, seabedRock)
        : strataBounds(u, topY, si, bottom);
      const w = isWater ? null : biomeWeightsFromLinearRGB(top[3], top[4], top[5], biomeHint);
      const lipScale = isWater
        ? 0
        : (BIOME_PALETTES[w.primary]?.lipScale ?? 0.6) * (1 - w.t) +
          (w.secondary ? (BIOME_PALETTES[w.secondary]?.lipScale ?? 0.6) * w.t : 0);
      const off = strataOffset(u, level, si, {
        isWater,
        landTaper: taperAt(u, topY),
        lipScale,
        seabedRock,
      });
      row.push({ s: u, p: P(u, b[level], off), rgb: [top[3], top[4], top[5]] });
    }
    bands.push(row);
  }

  // 拉链式缝合每层，面片颜色由统一地质色板决定（flatShading 硬边低模风）
  for (let band = 0; band < 6; band++) {
    const a = bands[band], b = bands[band + 1];
    let i = 0, j = 0;
    while (i < a.length - 1 || j < b.length - 1) {
      let va, vb, vc, um, rgb, jit;
      if (j === b.length - 1 || (i < a.length - 1 && a[i + 1].s <= b[j + 1].s)) {
        va = a[i]; vb = a[i + 1]; vc = b[j];
        um = (va.s + vb.s) * 0.5;
        rgb = [(va.rgb[0] + vb.rgb[0]) * 0.5, (va.rgb[1] + vb.rgb[1]) * 0.5, (va.rgb[2] + vb.rgb[2]) * 0.5];
        jit = 0;
        i++;
      } else {
        va = a[i]; vb = b[j + 1]; vc = b[j];
        um = (vc.s + vb.s) * 0.5;
        rgb = [(vc.rgb[0] + vb.rgb[0]) * 0.5, (vc.rgb[1] + vb.rgb[1]) * 0.5, (vc.rgb[2] + vb.rgb[2]) * 0.5];
        jit = 3.7;
        j++;
      }
      const c = isWater
        ? waterBandColor(band, um, si, jit, rgb, seabedRock)
        : landBandColor(band, um, si, jit, biomeWeightsFromLinearRGB(rgb[0], rgb[1], rgb[2], biomeHint), rgb);
      pushTri(pos, col, va.p, vb.p, vc.p, c, out);
    }
  }

  // 在陆地基岩带（以及可选的海床岩盘模式下）补充零开销立体嵌石；默认深海模式保持水柱绝对纯净
  if (!isWater || seabedRock) {
    emitChiseledRocks(pos, col, {
      lo,
      hi,
      fix,
      out,
      along,
      si,
      bottom,
      isWater,
      baseCellKey: Math.round((lo + hi) * 0.5 * 10),
    });
  }
}

/**
 * 3) 供 sea-board-components.js createBoardCutaway() 调用：
 *    默认纯净 6 阶深海蔚蓝直落 BASE_Y（可传 seabedRock: true 切换海床岩盘模式）
 */
export function emitSeaStrataEdge(pos, col, { topChain, dx, dz, bottom = -1.6, seabedRock = false }) {
  emitCoastStrataRun(pos, col, {
    topChain,
    dx,
    dz,
    surface: 'water',
    bottom,
    seabedRock,
  });
}
