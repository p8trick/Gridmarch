import * as THREE from 'three';
import {createTank, createMLRSUnit, TRACK_GAUGE} from './units/tank-family.js';
import {createShellFx} from './shell-fx.js';
import {glbRocketMesh} from './units/infantry-glb-actors.js';
import {createArtillery} from '../art/units/artillery/artillery-performance.js';   // 自行火炮 V2.1.1 性能版（1.07）：静止外形同 V2.0，另带行进 / 开火动画，接口和坦克一致
import {patchGrayTree, setMatGray} from '../art/gray.js';
import {createInfantryActor, releaseInfantryActor, infantryTriCount, setInfantryLod, infantryLod} from './units/infantry-actors.js';
import {createMountainRegion, createRoadStraight, createRoadBend, createRoadT, createRoadCross, createRoadEnd} from '../art/terrain/terrain-nature.js';
// 六建筑 V1.6 R3 双版本 + P1 性能版 + D1 港口地形接入（性能版：同一建筑的多个部件合成少量 Mesh；直接改部件 Group 的位置 / 可见性后要 syncBuildingPerformance）
import {createBuildingDisplay, setBuildingDisplayState, setBuildingAccent, getBuildingAccessories, createAirport, createDockyard, setDockyardState, syncBuildingPerformance, createDockyardTerrainSampler, mountDockyardOnTerrain} from '../art/terrain/buildings-index.js';
import {pickTree, makeGlbTree, glbTreeMats, createFoliage, scaleTree} from './trees-glb.js';
import {createGlbMountains} from './mountains-glb.js';
import {createGlbSwamp} from './swamp-glb.js';
import {createGlbDesert} from './desert-glb.js';
import {swampSampler} from '../art/terrain/desert-swamp/expansion-terrain.js';
import {EXPANSION_SPEC} from '../art/terrain/desert-swamp/expansion-terrain.js';
import {glbHqReady, createGlbHq, layoutHqProps} from './hq-glb.js';
import {glbDockReady, createGlbDock, placeGlbDock, DOCK_BEACON, DOCK_UNIT_MAX} from './dock-glb.js';
import {glbAirportReady, createGlbAirport, AIRPORT_BEACON, AIRPORT_BACK, AIRPORT_STAND_Z} from './airport-glb.js';
import {PALETTE as P, MAT_TERRAIN, MAT_ACCENT} from 'palette';
import {PRESETS, createWaterWorld, boardGrass, validateLayout, bridgeCellsOf} from './map-builder.js';
import {createRiverBridgeRun, createSeaBridgeHead, createSeaBridgeModule, BRIDGE_SPEC, seaBridgeHeadHeight, getBridgeSurfaceY} from '../art/terrain/bridges/bridge-performance.js';
import {createDesertRegion, createSwampRegion} from '../art/terrain/desert-swamp/expansion-performance.js';
import {desertSampler} from '../art/terrain/desert-swamp/expansion-terrain.js';
import {createWaterFx, WATER_GLSL} from './water-fx.js';
import {collectGear, setGearLevel} from './vehicle-lod.js';
import {installCloud, CU as CLOUD_U, weather, setSnowMask} from './cloud-fx.js';
import {createPrecip} from './precip-fx.js';
installCloud();   // 1.45 云影：必须在任何材质第一次编译之前（见 cloud-fx.js）
import {mergeStaticGroup} from './static-merge.js';
import {createContactFx} from './contact-fx.js';
import {createSwampBubbles} from './swamp-bubbles.js';

// 方寸战线（Gridmarch）· 单位 × 地形 测试场景（无 DOM，可在 Node 里做结构检查）
export const S = 1.8 / 4.21;          // 备忘录里的统一缩放：步兵高 4.21 → 1.8
export const MTN_STAND = 0.61;        // 山格驻扎面高度（山定稿 A/B：驻扎顶面 Y=0.61，随山高系数缩放）
export const STAND_R = 0.8;           // 平地站位圈半径
export const ART_K = 0.88;            // 自行火炮相对统一缩放的系数：车体长/宽与轻坦对齐（轻坦车体 3.63×2.45，火炮 4.07×2.81）
export const CULL_R = 2.8;            // 单位级视锥剔除半径（备忘：阴影开时放宽到 2.8）
export const ART_GAUGE = 1.95;          // 自行火炮左右履带中心距（模型自身单位，差速转向用；坦克的在 tank-family 的 TRACK_GAUGE）
export const WHEEL_K = {scout: 1.1, apc: .82, mlrs: .85};   // 1.16 轮式车辆相对统一缩放的系数：侦察车比轻坦小一圈（车长 3.32 → 世界 1.56 格内），运输车车长 5.76 要缩到一格（2 单位）以内（→ 1.9）
export const ART_ELEV = 50;           // 火炮默认仰角（原模型默认 30°，上限 65°）

// 道路网：由相邻关系自动选件（直 / 弯 / T / 十字 / 终点）并旋转
const DIRS = {E: [1, 0], N: [0, -1], W: [-1, 0], S: [0, 1]}, SEQ = ['E', 'N', 'W', 'S'];
const rotDir = (d, k) => SEQ[(SEQ.indexOf(d) + k) % 4];           // rotation.y = k·90° 时 d 落到哪个方向
export function roadPieces(cells) {
  const set = new Set(cells.map(c => c.join(',')));
  return cells.map(([cx, cz]) => {
    const conn = SEQ.filter(d => set.has((cx + DIRS[d][0]) + ',' + (cz + DIRS[d][1])));
    const match = (def) => { for (let k = 0; k < 4; k++) { const r = def.map(d => rotDir(d, k)); if (r.length === conn.length && r.every(d => conn.includes(d))) return k; } return -1; };
    let kind, k;
    if (conn.length === 4) { kind = 'cross'; k = 0; }
    else if (conn.length === 3) { kind = 't'; k = match(['W', 'E', 'S']); }
    else if (conn.length === 2 && conn[0] !== rotDir(conn[1], 2)) { kind = 'bend'; k = match(['S', 'E']); }
    else if (conn.length === 2) { kind = 'straight'; k = match(['E', 'W']); }
    else { kind = 'end'; k = conn.length ? match(['S']) : 0; }
    return {cx, cz, kind, k, conn};
  });
}
const ROAD_MAKE = {straight: createRoadStraight, bend: createRoadBend, t: createRoadT, cross: createRoadCross, end: createRoadEnd};
// 布局（山 / 路 / 林 / 建筑 / 单位）随地图预设变化，由 buildWorld(map) 开头的 useLayout 装入；数据在 water/water-map.js 的 PRESETS[*].layout
let DESERT = [], SWAMP = [], MOUNTAIN = [], ROAD_NET = [], FOREST = {x: [0, -1], z: [0, -1]}, FOREST_EXTRA = [], BUILD_LIST = [], UNITS = [], FOREST_SET = new Set(), SAND_SET = new Set(), SWAMP_SET = new Set();
function useLayout(L) {
  ({mountain: MOUNTAIN, roads: ROAD_NET, forest: FOREST, forestExtra: FOREST_EXTRA, buildings: BUILD_LIST, units: UNITS} = L);
  DESERT = L.desert || []; SWAMP = L.swamp || [];   // 沙漠 / 沼泽：整格地块，连片的格子一次交给模型生成（沙丘、水洼才连续）
  SAND_SET = new Set(DESERT.map(c => c.join(','))); SWAMP_SET = new Set(SWAMP.map(c => c.join(',')));
  FOREST_SET = new Set(FOREST_EXTRA.map(c => c.join(',')));
  setSnowMask([...SAND_SET, ...SWAMP_SET]);   // 1.78 沙漠 / 沼泽不积雪
  for (let x = FOREST.x[0]; x <= FOREST.x[1]; x++) for (let z = FOREST.z[0]; z <= FOREST.z[1]; z++) FOREST_SET.add(x + ',' + z);
}
const isForest = (x, z) => FOREST_SET.has(x + ',' + z);
const forestNbrs = (x, z) => [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => isForest(x + dx, z + dz)).length;
const TRUNK_R = .14;                                                                 // 树干半径：挤开只避让树干，树冠可以盖到单位
export const MAP = {x: [-4, 3], z: [-5, 4]};                       // 可玩棋盘（格坐标，含端点）
const WATER_Y = -0.3, BASE_Y = -1.6;
const ACCENT_COL = {neutral: 0xc4c8cc, blue: 0x2368cb, red: 0xc4402f};
const OWNER_NEXT = {neutral: 'blue', blue: 'red', red: 'neutral'};
export const TREE_LABELS = ['树木:现状', '树木:挤开', '树木:透视'];
export const SIZE_LABELS = ['尺寸:原始比例', '尺寸:战棋比例'];
export const TANK_K = {light: .9, medium: .841, heavy: .807};   // 1.93 坦克车长（世界单位）：轻 1.65 / 中 1.85 / 重 2.05（一格 2.0）
export const CLS_DEFAULT = {inf: 1.3, light: 1.0, medium: .92, heavy: .8, art: 1.0, scout: 1.0, apc: 1.0, mlrs: 1.0};     // 战棋比例：各兵种独立缩放（不强求和坦克成比例）


function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export function triCount(obj) {
  let n = 0;
  obj.traverse(o => { if (o.isMesh) { const g = o.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } });
  return Math.round(n);
}

// 位置哈希噪声（确定性，边界处相邻段天然连续）
const hash2 = (a, b) => { let h = Math.imul(Math.floor(a * 1000) * 374761393 + Math.floor(b * 1000) * 668265263, 1274126177); h ^= h >>> 13; h = Math.imul(h, 1103515245); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
const smooth = t => t * t * (3 - 2 * t);
const vn = (x, y) => { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi, g = (i, j) => hash2(i, j) , u = smooth(xf), v = smooth(yf); const a = g(xi, yi), b = g(xi + 1, yi), c = g(xi, yi + 1), d = g(xi + 1, yi + 1); const t0 = a + (b - a) * u, t1 = c + (d - c) * u; return t0 + (t1 - t0) * v; };
const fbm = (x, y) => vn(x, y) * .6 + vn(x * 2.1 + 7.3, y * 2.1 + 3.1) * .3 + vn(x * 4.3 + 1.7, y * 4.3 + 9.2) * .1;

// 棋盘：连续草地 + 海 + 岸壁；沙盘模式再加"地层截面"边缘与底座
function makeBoard(sandbox, sampleH, floorTint, water) {
  const pos = [], col = [], c3 = new THREE.Color();
  const tri = (a, b, c, color, out) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], ac = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [ab[1] * ac[2] - ab[2] * ac[1], ab[2] * ac[0] - ab[0] * ac[2], ab[0] * ac[1] - ab[1] * ac[0]];
    if (n[0] * out[0] + n[1] * out[1] + n[2] * out[2] < 0) { const t = b; b = c; c = t; }
    pos.push(...a, ...b, ...c); c3.set(color); for (let i = 0; i < 3; i++) col.push(c3.r, c3.g, c3.b);
  };
  const quad = (p0, p1, p2, p3, color, out) => { tri(p0, p1, p2, color, out); tri(p0, p2, p3, color, out); };
  const UP = [0, 1, 0];
  const x0c = MAP.x[0], x1c = MAP.x[1], z0c = MAP.z[0], z1c = MAP.z[1];   // 棋盘只画到 MAP 范围（水域组件按棋盘占格生成外缘）
  for (let cz = z0c; cz <= z1c; cz++) for (let cx = x0c; cx <= x1c; cx++) {
    if (water.typeAt(cx, cz) !== 'land') continue;           // 海 / 浅滩 / 断崖 / 河格的地表由各自组件生成（草色由 water-map 按棋盘色块统一）
    if (SAND_SET.has(cx + ',' + cz) || SWAMP_SET.has(cx + ',' + cz)) continue;   // 沙漠 / 沼泽格：地表由 art/terrain/desert-swamp 的模型生成
    const xa = cx * 2 - 1, xb = cx * 2 + 1, za = cz * 2 - 1, zb = cz * 2 + 1;
    let gc = boardGrass(cx, cz);
    if (floorTint) {
      const inF = isForest(cx, cz), inB = BUILD_LIST.some(b => b.cell[0] === cx && b.cell[1] === cz);
      if (inF) gc = c3.set(gc).lerp(new THREE.Color(0x3f7a28), .62).getHex(); else if (inB) gc = c3.set(gc).lerp(new THREE.Color(0xb9b7a0), .55).getHex();
    }
    quad([xa, 0, za], [xa, 0, zb], [xb, 0, zb], [xb, 0, za], gc, UP);
  }
  if (sandbox) {
    const X0 = MAP.x[0] * 2 - 1, X1 = MAP.x[1] * 2 + 1, Z0 = MAP.z[0] * 2 - 1, Z1 = MAP.z[1] * 2 + 1, STEP = .5;
    const LAND = [[-.12, 0x6fa83a], [-.55, 0x8b6b3e], [-.95, 0x7a5c34], [-1.3, 0x6e6a74], [BASE_Y, 0x5a5662]];
    const sides = [
      {out: [-1, 0, 0], n: MAP.z, fix: X0, cells: cz => MAP.x[0] + ',' + cz, along: 'z', cellOf: cz => [MAP.x[0], cz]},
      {out: [1, 0, 0], n: MAP.z, fix: X1, along: 'z', cellOf: cz => [MAP.x[1], cz]},
      {out: [0, 0, -1], n: MAP.x, fix: Z0, along: 'x', cellOf: cx => [cx, MAP.z[0]]},
      {out: [0, 0, 1], n: MAP.x, fix: Z1, along: 'x', cellOf: cx => [cx, MAP.z[1]]},
    ];
    // —— 陆地侧壁：不规则地层（每层边界随位置起伏、厚度变化、层内色彩渐变、嵌石、壁面凹凸、草缘悬垂）——
    const LB_COL = [0x6fa83a, 0x8b6b3e, 0xb59a66, 0x7a5c34, 0x6e6a74, 0x5a5662];   // 草缘 / 土1 / 砾石薄层 / 土2 / 岩1 / 岩2
    const LB_ALT = [0x86b94a, 0x9f7d49, 0xcdb27a, 0x8f6d40, 0x857f8d, 0x6c6775];
    const AMP = [0, .13, .1, .11, .17, .2, 0];
    const altC = new THREE.Color();
    const bounds = (u, h, sd) => {
      const n = (f, k) => (fbm(u * f + sd * 17.3, k * 5.1 + sd * 3.7) - .5) * 2;
      const b = [h, h - (.1 + .13 * fbm(u * 1.3 + sd * 9, 2.2)), -.5 + .2 * n(.55, 1)];
      b.push(b[2] - (.06 + .07 * fbm(u * 2 + sd, 3.3)), -.98 + .22 * n(.5, 2), -1.3 + .18 * n(.6, 3), BASE_Y);
      for (let i = 1; i < 6; i++) b[i] = Math.max(Math.min(b[i], b[i - 1] - .1), BASE_Y + (6 - i) * .08);
      return b;
    };
    const landWall = (sd, si, c) => {
      const P = (u, y, off) => sd.along === 'z' ? [sd.fix + sd.out[0] * off, y, u] : [u, y, sd.fix + sd.out[2] * off];
      const V = (u, i, b) => { const off = i === 0 || i === 6 ? 0 : (fbm(u * 2.4 + i * 13.7 + si * 5, i * 3.1 + si * 2.9) - .5) * AMP[i] + (i === 1 ? .07 : 0); return P(u, b[i], off); };
      const colorOf = (i, u, jit) => { c3.set(LB_COL[i]); altC.set(LB_ALT[i]); c3.lerp(altC, fbm(u * 1.8 + i * 7, i * 5.3 + si * 2)); return c3.multiplyScalar(1 + (hash2(u * 9.1 + i * 17 + jit, si * 3 + i) - .5) * .17).getHex(); };
      const lo = c * 2 - 1, N = 8, STP = 2 / N;
      let prev = null;
      for (let j = 0; j <= N; j++) {
        const u = lo + j * STP, pt = sd.along === 'z' ? [sd.fix - sd.out[0] * .02, u] : [u, sd.fix - sd.out[2] * .02];
        const h = sampleH(...pt), b = bounds(u, h, si), cur = {u, b};
        if (prev) for (let i = 0; i < 6; i++) {
          const p0 = V(prev.u, i, prev.b), p1 = V(u, i, b), p2 = V(u, i + 1, b), p3 = V(prev.u, i + 1, prev.b), um = (prev.u + u) / 2;
          tri(p0, p1, p2, colorOf(i, um, 0), sd.out); tri(p0, p2, p3, colorOf(i, um, 3.7), sd.out);
        }
        prev = cur;
      }
      // 嵌石：贴在土2/岩层里向外微凸的小石块
      for (let k = 0; k < 2; k++) {
        const key = si * 977 + c * 31 + k;
        if (hash2(key, 1.3) < .35) continue;
        const u = lo + .25 + hash2(key, 2.1) * 1.5, h = sampleH(...(sd.along === 'z' ? [sd.fix - sd.out[0] * .02, u] : [u, sd.fix - sd.out[2] * .02])), b = bounds(u, h, si);
        const y = b[4] + (b[5] - b[4]) * (.15 + .7 * hash2(key, 3.7)) + (hash2(key, 4.4) < .5 ? (b[3] - b[4]) * .5 : 0), r = .12 + .15 * hash2(key, 5.5), e = .08 + .09 * hash2(key, 6.6);
        const A = P(u - r, y - .3 * r, 0), B = P(u + r, y - .2 * r, 0), C = P(u + .1 * r, y + .9 * r, 0), D = P(u, y, e);
        const rc = () => { c3.set(0x7d7883).multiplyScalar(.85 + .3 * hash2(key, 7.7 + Math.random() * 0)); return c3.getHex(); };
        const base = rc(); tri(A, B, D, base, sd.out); tri(B, C, D, base, sd.out); tri(C, A, D, base, sd.out);
      }
    };
    let seg = 0;
    for (let si = 0; si < sides.length; si++) { const sd = sides[si];
      for (let c = sd.n[0]; c <= sd.n[1]; c++) {
        const [cx, cz] = sd.cellOf(c);
        if (water.typeAt(cx, cz) === 'land') landWall(sd, si, c);   // 水 / 海岸 / 河格的棋盘外缘由水域组件自己的切面负责
      }
    }
    // 0.62：去掉了原来比棋盘大一圈的底座（外扩 0.2 的台阶 + 深色裙边）——棋盘四周的地层侧壁 / 深海切面直接落到 BASE_Y，像沙盘切出来的一块
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, MAT_TERRAIN); m.receiveShadow = true; m.name = sandbox ? 'board_sandbox' : 'board_flat';
  return m;
}

// 步兵 V6.7：一个骨架原型 + 每队着色 + 共享几何的实例（units/soldier-instance.js）
function createUnitModel(spec, idx) {
  if (spec.k === 'tank') return createTank(spec.type, {faction: spec.team});
  if (spec.k === 'art') return spec.type === 'mlrs' ? createMLRSUnit({faction: spec.team}) : createArtillery({faction: spec.team, paint: true});
  return null;   // 步兵走 createInfantryActor（需要动画句柄）
}

const BADGE = {light: '轻', medium: '中', heavy: '重', art: '炮', inf: '兵', at: '反', scout: '侦', apc: '运', mlrs: '箭'};
function makeBadge(label, team) {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  x.fillStyle = team === 'blue' ? '#2f5f9e' : '#a8403a'; x.strokeStyle = '#fff'; x.lineWidth = 6;
  x.beginPath(); x.roundRect(10, 10, 108, 108, 22); x.fill(); x.stroke();
  x.fillStyle = '#fff'; x.font = 'bold 76px -apple-system,PingFang SC,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
  x.fillText(label, 64, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, depthTest: false, transparent: true}));
  sp.scale.set(.62, .62, 1); sp.renderOrder = 20; return sp;
}

export function buildWorld({map = 'bay', preset = null} = {}) {
  const mapPreset = preset || PRESETS[map] || PRESETS.bay;   // preset：直接传入关卡预设（见 game/levels/）
  MAP.x = [...mapPreset.x]; MAP.z = [...mapPreset.z];        // 棋盘范围跟随预设（测试图都是 8×10，关卡可以更大）
  validateLayout(mapPreset); useLayout(mapPreset.layout);   // 先校验：建筑/林/山/路/单位不得与水或彼此重叠
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#26333c');
  const sun = new THREE.DirectionalLight(0xfff3d5, 3);
  sun.position.set(-8, 16, 9); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, {left: -18, right: 18, top: 18, bottom: -18, near: 1, far: 55});
  sun.shadow.bias = -.0003;
  const hemi = new THREE.HemisphereLight(0xe5efff, 0x67704f, 1.7); scene.add(sun, sun.target, hemi);   // 0.72：显示移动 / 攻击范围时整个场景压暗一点（格子本身不受光照影响），拉开范围格和普通地块的对比
  const SUN_OFF = [-8, 16, 9];
  // 阴影范围只有 ±18，大地图要让太阳跟着相机目标走；坐标取整到 1 个世界单位，避免阴影边缘随平移闪烁
  function setShadowRadius(r) { Object.assign(sun.shadow.camera, {left: -r, right: r, top: r, bottom: -r, far: 55 + (r - 18)}); sun.shadow.camera.updateProjectionMatrix(); }
  // 1.37 阴影相机贴合视野：半径 = 画面在地面上的外接圆 + 4 个单位余量（高物体的影子往右上方偏、目标点又按整数取整），按 2 一档取整，变了才更新投影；
  // 原来固定 ±33（视距 11 格的需要）——7 格时画面外接圆只有约 17，阴影那一遍白白画了 2 倍多的单位 / 地形。返回 true = 半径变了（阴影贴图要重画）
  let shadowR = 33;
  function fitShadow(halfW, halfH, pitchDeg) { const r = Math.max(12, Math.ceil((Math.hypot(halfW, halfH / Math.sin(pitchDeg * Math.PI / 180)) + 4) / 2) * 2); if (r === shadowR) return false; shadowR = r; setShadowRadius(r); return true; }
  function sunFollow(x, z) { const sx = Math.round(x), sz = Math.round(z); sun.target.position.set(sx, 0, sz); sun.position.set(sx + SUN_OFF[0], SUN_OFF[1], sz + SUN_OFF[2]); sun.target.updateMatrixWorld(); }

  const state = {infPose: 'idle', infGait: 'run', treeK: .86, mtnK: 1, unitK: 1, artK: ART_K, artElev: ART_ELEV, annexPush: true, rings: false, units: true, cull: true, idle: false, badges: false, selected: null, clsK: {...CLS_DEFAULT}, treeMode: 1, sizeMode: 0, floorTint: false, terrBadges: false, camA: 0, pitchDeg: 55, hpK: 1, hpTuck: .4, capStyle: 'bar', viewQuarter: 0, bldFollow: true, sandbox: true};

  const water = createWaterWorld(mapPreset, {cutaway: true}); scene.add(water.group);   // 海 / 浅滩 / 断崖 / 河（外缘切面随"沙盘边缘"开关）
  // 桥：A 型河桥（河格上）/ B 型跨海桥（两端桥头在海岸格里，中间在海格上）。桥是叠在水域上的附加模型，桥格对陆军可通行
  const bridgeGroup = new THREE.Group(); bridgeGroup.name = 'bridges'; scene.add(bridgeGroup);
  const bridgeInfo = new Map(), bridgeByCell = new Map();   // 桥格 → 备用站立高度；桥格 → 对应的桥梁 Group（用桥梁的 Height API 取真实桥面高度）
  for (const b of mapPreset.bridges || []) {
    if (b.type === 'A') { const g = createRiverBridgeRun({cells: b.cells, rotation: b.rotation}); bridgeGroup.add(g); for (const c of b.cells) { bridgeInfo.set(c.join(','), BRIDGE_SPEC.riverDeckY); bridgeByCell.set(c.join(','), g); } }
    else b.cells.forEach((c, i) => {
      const n = b.cells.length, head = i === 0 || i === n - 1;
      const g = head ? createSeaBridgeHead({cell: c, rotation: i === n - 1 ? (b.rotation + 2) % 4 : b.rotation}) : createSeaBridgeModule({cell: c, rotation: b.rotation});
      bridgeGroup.add(g); bridgeByCell.set(c.join(','), g);
      bridgeInfo.set(c.join(','), head ? seaBridgeHeadHeight(0) : BRIDGE_SPEC.seaDeckY);
    });
  }
  const roads = new THREE.Group(); roads.name = 'roads';
  for (const p of roadPieces([...ROAD_NET, ...bridgeCellsOf(mapPreset)]).filter(p => !bridgeInfo.has(p.cx + ',' + p.cz))) {   // 桥格参与相邻道路的连接判断，但自己的路面由桥模型负责
     const r = ROAD_MAKE[p.kind](); r.position.set(p.cx * 2, 0, p.cz * 2); r.rotation.y = p.k * Math.PI / 2; roads.add(r); }
  const roadMerge = roads.children.length ? mergeStaticGroup(roads, {castShadow: false, name: 'roads_merged'}) : null;   // 1.38 道路合成一个网格（原来每格一个，种子 1 有 52 个）；道路是贴地的薄片，不投影（还是接收阴影）
  scene.add(roads);

  // 山：不再做相邻格自动融合。每格从 8 个面（A 单峰 / B 双峰 × 4 朝向）里随机挑一个，尽量与已摆好的左、上邻格不同；
  // 每格再带一点点固定的山高抖动（±MTN_JIT），整体山高由滑条在 0.90–1.10 内微调
  const mountain = new THREE.Group(); mountain.name = 'mountains'; scene.add(mountain);
  const hills = new Map();
  const glbMtn = MOUNTAIN.length ? createGlbMountains(MOUNTAIN, hash2) : null;
  if (glbMtn) { mountain.add(glbMtn.group); for (const c of MOUNTAIN) hills.set(c.join(','), {hill: {position: new THREE.Vector3(c[0] * 2, 0, c[1] * 2)}}); }   // hill.position 给接触阴影用
  const mtnStand = k => glbMtn.standPoint(k);
  const applyMountainHeights = () => { glbMtn?.setHeight(state.mtnK); mountain.updateMatrixWorld(true); };
  // 驻扎：有单位停在（或正在走向）的山格切成驻扎顶面，其余恢复自然山顶
  const syncMountains = () => {
    const occ = new Set();
    for (const u of units) { if (u.path) for (const c of u.path) occ.add(c.join(',')); else occ.add(u.cell.join(',')); }
    swampGlb?.bend(units, 0, true);
    desertGlb?.push(units, 0, true);
    glbMtn?.setOccupied(occ);
  };
  // 山的细节档：Blender 山只有一档，这里只记档位
  let mtnLod = 0;
  const setMtnLod = L => { mtnLod = Math.max(0, Math.min(2, L | 0)); };
  const mtnSet = new Set(MOUNTAIN.map(c => c.join(',')));
  // 沙漠 / 沼泽：整格地块，自带地表（沙丘最高 0.35，沼泽有浅水洼和芦苇）。连片的格子一次传入，沙丘和水洼才连续；
  // 沙漠取"半高沙丘"，让单位站在上面不会被沙丘埋住。模型本身是性能版：按 3×3 格分区合批。
  const dSeed = mapPreset.seed ?? 7;
  // 沙漠 'varied'：每格一座沙丘，高度从 30% / 50% / 70% / 95% 里随机、朝向和长度各不相同，约三分之一的格子有仙人掌；整体再压到 60%（最高约 0.40）
  const SAND = {variant: 'varied', heightScale: .6};
  // 2.03 沙漠 / 沼泽柔边：公路、彼此相邻处两侧都是草缘，一律走自然边；只有挨着水和棋盘外缘保持直边（算进 contextCells）
  const straight = (x, z) => x < MAP.x[0] || x > MAP.x[1] || z < MAP.z[0] || z > MAP.z[1] || water.typeAt(x, z) !== 'land';
  const near = cells => cells.flatMap(([x, z]) => [[x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]]);
  const sandCtx = DESERT.concat(near(DESERT).filter(([x, z]) => straight(x, z)));
  const swampCtx = SWAMP.concat(near(SWAMP).filter(([x, z]) => !SWAMP_SET.has(x + ',' + z) && straight(x, z)));
  const swampOpts = {variant: 'standard', seed: dSeed, contextCells: swampCtx};
  const swamp = SWAMP.length ? swampSampler(SWAMP, swampOpts) : null;
  const sandOpts = {...SAND, seed: dSeed, contextCells: sandCtx};
  const desert = DESERT.length ? desertSampler(DESERT, sandOpts) : null, dunes = desert?.sample || null;
  setSnowMask([...SAND_SET, ...SWAMP_SET], [desert && {cells: SAND_SET, field: desert.edgeField}, swamp && {cells: SWAMP_SET, field: swamp.edgeField}].filter(Boolean));   // 草边照常积雪
  const desertGlb = DESERT.length ? createGlbDesert(DESERT, hash2, dunes) : null;
  if (desertGlb) scene.add(desertGlb.mesh);
  const sand = DESERT.length ? createDesertRegion(DESERT, {...sandOpts, props: false, grassColorOf: boardGrass}) : null;
  const dry = new Map();   // 沼泽和公路 / 地面可能共用材质，必须复制一份再打「不积水」标记
  const dryMat = m => { let c = dry.get(m); if (!c) { c = m.clone(); for (const k of ['onBeforeCompile', 'customProgramCacheKey']) if (Object.prototype.hasOwnProperty.call(m, k)) c[k] = m[k]; c.userData.noPud = 1; dry.set(m, c); } return c; };
  const marsh = SWAMP.length ? createSwampRegion(SWAMP, {...swampOpts, props: false, detail: 2, grassColorOf: boardGrass}) : null;
  marsh?.traverse(o => { if (o.material) o.material = Array.isArray(o.material) ? o.material.map(dryMat) : dryMat(o.material); });   // 1.65 沼泽本来就是水，雨天不再叠积水
  if (sand) { sand.name = 'desert'; scene.add(sand); }
  if (marsh) { marsh.name = 'swamp'; scene.add(marsh); }
  const swampGlb = SWAMP.length ? createGlbSwamp(SWAMP, swamp.field, EXPANSION_SPEC.swampWaterY, hash2) : null;
  if (swampGlb) scene.add(swampGlb.mesh);
  const sandH = dunes;
  // 沼泽站位：脚下是不透明的泥面，把单位往下放，沉进去的部分（靴子 / 履带下缘）就被地面遮住。每格深浅不同（0.02–0.09）；
  // 单位带有 mireTurns（在沼泽里停了几个回合）时再每回合多沉 MIRE.perTurn，封顶（MIRE.capInf / capVeh）—— 规则引擎接入后由它维护这个数，离开沼泽清零
  const MIRE = {inf: [.38, .52], veh: [.08, .13], perTurn: .03, capInf: .56, capVeh: .2};   // 1.76：深度按「身高比例」算。步兵 38–52%（约胯部，每格深浅不同），战车 8–13%（轮子 / 履带陷进去一截，当作「这里掉血」的警示）；mireTurns 每回合再加 3%，封顶 步兵 56%（腰）/ 战车 20%
  const mireDepth = (cx, cz, u) => { const inf = u?.spec?.k === 'inf', h = inf ? 1.8 : (u?.topOff || 1.5), [a, b] = inf ? MIRE.inf : MIRE.veh; return h * Math.min(inf ? MIRE.capInf : MIRE.capVeh, a + hash2(cx * 6.1 - cz * 2.7, 8.3) * (b - a) + (u?.mireTurns || 0) * MIRE.perTurn); };
  const bldMap = new Map(BUILD_LIST.map(b => [b.cell.join(','), b]));
  const rc = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
  const sampleH = (x, z) => { rc.set(new THREE.Vector3(x, 5, z), down); const h = rc.intersectObject(mountain, true)[0]; return h ? Math.max(0, h.point.y) : 0; };
  let ground = null, boardShadow = null, lastMtnK = -1, lastSand = null, lastTint = false;
  function rebuildBoard() {
    if (ground) { scene.remove(ground); ground.geometry.dispose(); }
    applyMountainHeights();
    ground = makeBoard(state.sandbox, sampleH, state.floorTint, water); scene.add(ground); lastTint = state.floorTint; water.setCutaway(state.sandbox);
    scene.background.set(state.sandbox ? '#1b2227' : '#26333c');
    lastMtnK = state.mtnK; lastSand = state.sandbox;
    // 0.62：去掉底座后，在棋盘底下垫一层很淡的软阴影（深色背景上让这块「切出来的沙盘」不至于悬空）
    if (boardShadow) { scene.remove(boardShadow); boardShadow.geometry.dispose(); boardShadow.material.map.dispose(); boardShadow.material.dispose(); boardShadow = null; }
    if (state.sandbox && typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128; const x = cv.getContext('2d'), gr = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      gr.addColorStop(0, 'rgba(0,0,0,.6)'); gr.addColorStop(.62, 'rgba(0,0,0,.35)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
      const tex = new THREE.CanvasTexture(cv), bw = (MAP.x[1] - MAP.x[0] + 1) * 2, bh = (MAP.z[1] - MAP.z[0] + 1) * 2;
      boardShadow = new THREE.Mesh(new THREE.PlaneGeometry(bw * 1.55 + 3, bh * 1.55 + 3), new THREE.MeshBasicMaterial({map: tex, transparent: true, depthWrite: false}));
      boardShadow.rotation.x = -Math.PI / 2; boardShadow.position.set((MAP.x[0] + MAP.x[1]), BASE_Y - .03, (MAP.z[0] + MAP.z[1])); boardShadow.renderOrder = -1; boardShadow.name = 'board_shadow'; scene.add(boardShadow);
    }
  }
  rebuildBoard();
  // 浅滩/断崖格：格内约 3/4 是陆地、其余是水。站位「尽量贴格心」：以 0.1 为间距把格内的点按离格心由近到远排好，逐个试，第一个合格的就是站位（通常第 1 个就合格，只采几个点）：
  //   断崖：合格 = 站得住（高于水面）且周围约 0.2–0.28 范围内也都站得住（脚边留一点，贴着崖边站；崖边离格心够远时就站正中）；
  //   浅滩：合格 = 沙面，或水面点但 0.3 内有沙面（涉水站着也不违和）。
  // 0.84 注意：water.surfaceAt 在水面上一次要 ~5ms（陆地才 ~0.5ms），所以必须「按需采样 + 缓存」，不能整格铺满采样（0.83 铺满采样，第一次点海岸附近的单位要卡好几秒）；
  // 全部海岸格在建场景时一次算好（见下面的预算循环），点击时只查缓存。高度取该点真实地表，不依赖美术组件的 groundAnchor（它按「最高处」挑点）。
  const coastOff = new Map(), coastY = new Map(), LAND_Y = -.28, G = .1, GN = 9;
  const GRID = []; for (let i = -GN; i <= GN; i++) for (let j = -GN; j <= GN; j++) GRID.push([i, j, Math.hypot(i, j)]);
  GRID.sort((p, q) => p[2] - q[2] || p[1] - q[1] || p[0] - q[0]);
  const CLIFF_RING = [[2, 0], [-2, 0], [0, 2], [0, -2], [2, 2], [2, -2], [-2, 2], [-2, -2]], WADE_RING = [[3, 0], [-3, 0], [0, 3], [0, -3], [2, 2], [2, -2], [-2, 2], [-2, -2]];
  const coastOffset = (cx, cz) => {
    const k = cx + ',' + cz; let o = coastOff.get(k);
    if (!o) {
      const cliff = water.typeAt(cx, cz) === 'cliff', memo = new Map();
      const H = (i, j) => { const m = i + ',' + j; let v = memo.get(m); if (v === undefined) { const h = water.surfaceAt(cx * 2 + i * G, cz * 2 + j * G); v = h ? h.y : -9; memo.set(m, v); } return v; };
      const dry = (i, j) => H(i, j) >= LAND_Y, wetWater = (i, j) => { const y = H(i, j); return y > -9 && y < LAND_Y; };
      let best = null, firstDry = null;
      for (const [i, j] of GRID) {
        if (dry(i, j)) {
          if (!firstDry) firstDry = [i, j];
          if (!cliff || CLIFF_RING.every(([a, b]) => dry(i + a, j + b))) { best = [i, j]; break; }
        } else if (!cliff && wetWater(i, j) && WADE_RING.some(([a, b]) => dry(i + a, j + b))) { best = [i, j]; break; }
      }
      best = best || firstDry;   // 窄岸 / 小岛：没有「脚边留空」的合格点，退而求其次取离格心最近的能站的点
      o = best ? [best[0] * G, best[1] * G] : [0, 0]; coastOff.set(k, o);
    }
    return o;
  };
  const isCoast = (cx, cz) => { const t = water.typeAt(cx, cz); return t === 'shoal' || t === 'cliff'; };
  for (let cx = MAP.x[0]; cx <= MAP.x[1]; cx++) for (let cz = MAP.z[0]; cz <= MAP.z[1]; cz++) if (isCoast(cx, cz)) coastOffset(cx, cz);   // 0.84：海岸格站位建场景时一次算好（放到点击时算会卡）
  const WADE_DEPTH = .27;   // 涉水深度定稿：水面落在身高 27% 处（膝盖）；再深不好看
  const groundY = (cx, cz, u) => {
    { const a = bldMap.get(cx + ',' + cz)?.dockAnchor; if (a) return a.y; }   // 2.06 船坞建在海岸格上：必须排在海岸涉水站位之前
    { const k = cx + ',' + cz; if (bridgeInfo.has(k)) return getBridgeSurfaceY(bridgeByCell.get(k), cx * 2, cz * 2) ?? bridgeInfo.get(k); }   // 桥面高度（必须最先判断：桥格底下是河，否则会被当成涉水而陷进水里）：静止时取格心处的实际桥面
    if (hills.has(cx + ',' + cz)) return mtnStand(cx + ',' + cz).y;
    if (sandH && SAND_SET.has(cx + ',' + cz)) return sandH(cx * 2, cz * 2);   // 沙漠：格心处的沙丘高度（每格不同）
    if (SWAMP_SET.has(cx + ',' + cz)) return -mireDepth(cx, cz, u);          // 沼泽：陷进泥里一点（每格深浅不同）
    if (water.typeAt(cx, cz) === 'river') return WATER_Y - WADE_DEPTH * (u?.topOff || 1.8);   // 河里没有河床几何：水面不透明，沉下去的下半身被水面遮住
    // 涉水站位（浅滩外沿的浅水点）：脚略沉进水面下，和河里涉水同理
    if (isCoast(cx, cz)) { const k = cx + ',' + cz; if (!coastY.has(k)) { const o = coastOffset(cx, cz); { const h = water.surfaceAt(cx * 2 + o[0], cz * 2 + o[1])?.y ?? water.anchorAt?.(cx, cz)?.[1] ?? 0; coastY.set(k, h < LAND_Y ? WATER_Y - .1 : h); } } return coastY.get(k); }
    { const bb = bldMap.get(cx + ',' + cz); if (bb?.dockAnchor) return bb.dockAnchor.y; return bb?.y || 0; }
  };

  // 树：连片林按抖动网格铺满；孤立林格（周围无林）随机 2–3 棵，避免"只有一棵"的寒酸感
  // 格子的地面高度：山体取山脚（groundY 对山体返回山顶站位点，那是摆单位用的；画格子光圈要贴在地面上，否则透视下会偏上）
  const baseY = (cx, cz) => hills.has(cx + ',' + cz) ? 0 : groundY(cx, cz);
  // 任意点的"可见表面高度"（画格子光圈用）：cx,cz 决定按哪种地形的规则取，x,z 是具体采样点（光圈四角、底色网格都会取）
  //   桥面 → 桥面高度；山体 → 山脚；沙漠 → 沙丘起伏；河 / 海 → 水面；海岸格 → 锚点高度；沼泽 → 0；其余 → 平地 / 建筑底面
  // 0.85：海 / 河格的水面高度。海是整格平的（-0.3）直接返回常数；河格里河道（-0.3）和两岸堤岸（≈0）高度不同，整格不平，
  // 但 water.surfaceAt 在水里一次要 ~3–5ms，黄框光圈要采 ~441 个点，逐点查 = 点一下河格卡 1.5 秒。所以每个水格只采一次 5×5 网格（偏移 ±0.9 / ±0.45 / 0，共 25 点），缓存，
  // 光圈的任意点用双线性插值；先采其中 9 个点（中心 + 四角 + 四边中点）判平整，平就不用采剩下的 16 个。
  const waterCache = new Map(), WG = [-.9, -.45, 0, .45, .9];
  const waterShape = (cx, cz) => {
    const k = cx + ',' + cz; let v = waterCache.get(k);
    if (v === undefined) {
      const ys = new Array(25), at = (i, j) => { const h = water.surfaceAt(cx * 2 + WG[i], cz * 2 + WG[j]); return h ? h.y : WATER_Y; };
      let mn = 9, mx = -9, sum = 0;
      for (const i of [0, 2, 4]) for (const j of [0, 2, 4]) { const y = at(i, j); ys[i * 5 + j] = y; mn = Math.min(mn, y); mx = Math.max(mx, y); sum += y; }
      if (mx - mn < .004) v = {flat: sum / 9};
      else { for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) if (ys[i * 5 + j] === undefined) ys[i * 5 + j] = at(i, j); v = {ys}; }
      waterCache.set(k, v);
    }
    return v;
  };
  const waterY = (cx, cz, x, z) => {
    const v = waterShape(cx, cz); if (v.flat !== undefined) return v.flat;
    const fx = Math.max(0, Math.min(3.9999, (x - cx * 2 + .9) / .45)), fz = Math.max(0, Math.min(3.9999, (z - cz * 2 + .9) / .45)), i = Math.floor(fx), j = Math.floor(fz), a = fx - i, c = fz - j, ys = v.ys;
    return ys[i * 5 + j] * (1 - a) * (1 - c) + ys[(i + 1) * 5 + j] * a * (1 - c) + ys[i * 5 + j + 1] * (1 - a) * c + ys[(i + 1) * 5 + j + 1] * a * c;
  };
  // （试过「进场景 2 秒后逐格预热」：每格在主线程上算 ~85ms，把开局几秒的动画拖慢了，不值；现在只在第一次点到某个水格时现算一次，之后命中缓存）
  const surfaceY = (cx, cz, x = cx * 2, z = cz * 2) => {
    const k = cx + ',' + cz;
    if (bridgeInfo.has(k)) return getBridgeSurfaceY(bridgeByCell.get(k), x, z) ?? bridgeInfo.get(k);
    if (hills.has(k)) return 0;
    if (sandH && SAND_SET.has(k)) return sandH(x, z);
    if (SWAMP_SET.has(k)) return 0;
    const t = water.typeAt(cx, cz);
    if (t === 'river' || t === 'sea') return waterY(cx, cz, x, z);   // 0.84：整格水面是平的就直接用常数（水里 surfaceAt 一次 ~5ms，黄框光圈要采 ~441 个点，点一下海水要卡好几秒）
    return groundY(cx, cz);
  };
  const trees = [], rand = rng(11);
  // 新树木：相连的树林格算一片，整片一个主题；靠海的片用伞松，其余针叶 / 阔叶轮换
  const themeAt = new Map();
  {
    let n = 0;
    const seen = new Set(), N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    for (let x = MAP.x[0]; x <= MAP.x[1]; x++) for (let z = MAP.z[0]; z <= MAP.z[1]; z++) {
      if (!isForest(x, z) || seen.has(x + ',' + z)) continue;
      const part = [], todo = [[x, z]]; let coast = false; seen.add(x + ',' + z);
      while (todo.length) {
        const [a, b] = todo.pop(); part.push(a + ',' + b);
        for (const [dx, dz] of N4) {
          const c = a + dx, e = b + dz;
          if (water.typeAt(c, e) === 'sea') coast = true;
          if (isForest(c, e) && !seen.has(c + ',' + e)) { seen.add(c + ',' + e); todo.push([c, e]); }
        }
      }
      const th = coast ? 'coast' : n++ % 2 ? 'broadleaf' : 'conifer';
      for (const k of part) themeAt.set(k, th);
    }
  }
  const addTree = (x, z) => {
    const v = Math.floor(rand() * 3), sd = Math.floor(rand() * 9999);
    const pine = rand() < .6, yaw = rand() * 6.28;
    const hcx = Math.round(x / 2), hcz = Math.round(z / 2);
    const sp = pickTree(themeAt.get(hcx + ',' + hcz) || 'conifer', sd + trees.length);
    const obj = makeGlbTree(sp);
    obj.position.set(x, 0, z); obj.rotation.y = yaw; obj.visible = false; scene.add(obj);
    trees.push({obj, sp, x, z, cx: x, cz: z, hcx, hcz, faded: false, hidden: false, kind: pine ? 'pine' : 'broad', v, sd, seed: sd + trees.length, yaw});
  };
  for (let x = MAP.x[0] * 2 - 1 + .4; x < MAP.x[1] * 2 + 1; x += .85) for (let z = MAP.z[0] * 2 - 1 + .4; z < MAP.z[1] * 2 + 1; z += .85) {
    const jx = x + (rand() - .5) * .35, jz = z + (rand() - .5) * .35, cx = Math.round(jx / 2), cz = Math.round(jz / 2);
    if (isForest(cx, cz) && forestNbrs(cx, cz) > 0) addTree(jx, jz);
  }
  for (const [cx, cz] of FOREST_EXTRA.concat([])) {
    if (forestNbrs(cx, cz) > 0) continue;
    const n = rand() < .5 ? 2 : 3, pts = [];
    for (let k = 0; k < 40 && pts.length < n; k++) {
      const px = cx * 2 + (rand() - .5) * 1.5, pz = cz * 2 + (rand() - .5) * 1.5;
      if (pts.every(q => Math.hypot(q[0] - px, q[1] - pz) > .8)) pts.push([px, pz]);
    }
    pts.forEach(q => addTree(q[0], q[1]));
  }

  const roadSet = new Set(ROAD_NET.map(c => c.join(','))), forestHas = isForest;

  // 建筑（按相机象限旋转；空置 = 完整街区，驻扎 = 主楼归位并露出站位锚点）
  const accentMats = {};
  const accentOf = o => accentMats[o] || (accentMats[o] = (m => (m.color.setHex(ACCENT_COL[o]), m))(MAT_ACCENT.clone()));
  // 主建筑正面（朝向系内 z 最大值）。驻军时主建筑会缩回，贴着正面的附件（台阶）要跟着缩
  const measureFront = display => {
    const body = display.getObjectByName('view_facing').getObjectByName('building'); body.updateMatrix();
    let zmax = -Infinity;
    body.traverse(o => {
      if (!o.isMesh) return;
      if (!o.geometry.boundingBox) o.geometry.computeBoundingBox();
      const m = new THREE.Matrix4(); for (let n = o; n && n !== body; n = n.parent) { n.updateMatrix(); m.premultiply(n.matrix); }
      m.premultiply(body.matrix);
      zmax = Math.max(zmax, o.geometry.boundingBox.clone().applyMatrix4(m).max.z);
    });
    return zmax;
  };
  const TRANSPORT_MAKE = {bld_airport: createAirport, bld_dockyard: createDockyard};
  const buildings = BUILD_LIST.map(b => {
    const tr = TRANSPORT_MAKE[b.type];
    let v, acc = [], dockAnchor = null;
    if (b.type === 'bld_dockyard' && glbDockReady()) {   // 2.04 Blender 船坞
      v = createGlbDock(b.owner);
      const seaDirs = [[0, 1], [1, 0], [0, -1], [-1, 0]].map(([dx, dz], q) => water.typeAt(b.cell[0] + dx, b.cell[1] + dz) === 'sea' ? q : -1).filter(q => q >= 0);
      dockAnchor = placeGlbDock(v, {cell: b.cell, seaDirs, sampleTerrain: createDockyardTerrainSampler(water.group), waterY: WATER_Y});
    }
    else if (b.type === 'bld_dockyard') {   // 船坞 D1：贴着实际海岸地形安装（自动找能放下水池的朝向）；根对象直接放进场景，不能套在带平移的父级下
      v = tr(); v.userData.transport = true; v.userData.dock = true;   // 注意：不能改根对象的 name，D1 用它识别是不是船坞
      let placement = null, lastErr = null; const sampler = createDockyardTerrainSampler(water.group);
      for (const q of (b.quarter !== undefined ? [b.quarter] : [0, 1, 2, 3])) { try { placement = mountDockyardOnTerrain(v, {cell: b.cell, quarter: q, landY: 0, waterY: WATER_Y, sampleTerrain: sampler, autoFit: true, maxBerthShift: .70, allowNeighborOverhang: true}); break; } catch (e) { lastErr = e; } }
      if (!placement) throw Error('船坞放不下 @ ' + b.cell + '：' + (lastErr?.message || '') );
      const g = placement.anchors.ground; dockAnchor = {x: g.x ?? g[0], y: g.y ?? g[1], z: g.z ?? g[2]};
    }
    else if (b.type === 'bld_airport' && glbAirportReady()) { v = createGlbAirport(b.owner); Object.assign(bldMap.get(b.cell[0] + ',' + b.cell[1]), {stand: [0, AIRPORT_STAND_Z], pad: true}); }   // 2.05 Blender 机场（随视角转向）
    else if (tr) { v = new THREE.Group(); v.name = b.type + '_display'; v.add(tr()); v.userData.transport = true; }
    else if ((b.type === 'bld_hq' || b.type === 'bld_factory' || b.type === 'bld_city_large' || b.type === 'bld_city_small') && glbHqReady()) {   // Blender 新建筑：总部 / 兵工厂 / 大小城市
      v = createGlbHq(b.owner, b.type.slice(4)); acc = v.userData.hqGlb.moving;
      for (const p of acc) p.userData.cur = [...p.userData.home], p.userData.tgt = [...p.userData.home];
    }
    else { v = createBuildingDisplay(b.type); acc = getBuildingAccessories(v); for (const p of acc) p.userData.cur = [p.position.x, p.position.z], p.userData.tgt = [p.position.x, p.position.z]; }
    if (dockAnchor) bldMap.get(b.cell[0] + ',' + b.cell[1]).dockAnchor = dockAnchor;   // 2.06 站位 / 高度查的是 bldMap，要挂上去（以前没挂，单位按普通建筑默认点站、还跟着视角转）
    if (!dockAnchor) v.position.set(b.cell[0] * 2, 0, b.cell[1] * 2);
    v.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } }); scene.add(v);
    return {...b, visual: v, acc, dockAnchor, front0: tr || v.userData.hqGlb ? 0 : measureFront(v)};
  });
  const bq = () => state.bldFollow ? state.viewQuarter : 0;
  const bTheta = b => b.follow === false ? 0 : bq() * Math.PI / 2;
  // 海岸格站位：尽量贴格心的合格点（coastOffset；0.83）；不再用 MT2 的 anchorAt（它偏向最高处、不居中）
  const standPos = (cx, cz) => {
    const b = bldMap.get(cx + ',' + cz), mh = hills.get(cx + ',' + cz);
    if (mh) { const p = mtnStand(cx + ',' + cz); return [p.x, p.z]; }   // 山格：驻扎锚点（随朝向旋转，偏离格心一点）
    if (!b) { if (isCoast(cx, cz) && !bridgeInfo.has(cx + ',' + cz)) { const o = coastOffset(cx, cz); return [cx * 2 + o[0], cz * 2 + o[1]]; } return [cx * 2, cz * 2]; }
    if (b.dockAnchor) return [b.dockAnchor.x, b.dockAnchor.z];   // 船坞：陆军站位用 D1 给的陆地锚点
    const th = bTheta(b), [lx, lz] = b.stand || [0, .45];
    return [cx * 2 + lx * Math.cos(th) + lz * Math.sin(th), cz * 2 - lx * Math.sin(th) + lz * Math.cos(th)];
  };

  // 单位
  const unitsGroup = new THREE.Group(); scene.add(unitsGroup);
  const rings = new THREE.Group(); rings.visible = false; scene.add(rings);
  // 1.44 车辆远景阴影（取代 1.42 的方盒替身）：远视距（vehLod ≥ 1）时车轮 / 履带板 / 负重轮不再投影（它们本来就藏在车身下面，
  // 占一辆车一半以上的三角形），车身 / 炮塔 / 炮管仍用真模型投影——影子形状和近处一致，没有额外网格、不多一次绘制调用。
  let vehLod = 0;
  const applyVehShadow = u => {
    if (!u.gear) return; const far = vehLod >= 1;
    setGearLevel(u.gear, vehLod);   // 1.43 行走部分（车轮 / 履带板 / 负重轮）远景简化：1 档 6 格网、2 档 4 格网（见 vehicle-lod.js）
    for (const g of u.gear) g.mesh.castShadow = !far;
  };
  const makeUnit = (spec, idx) => {   // 0.55：从 map 回调拆成函数，生产时也能在运行时加单位（api.addUnit）
    const actors = spec.k === 'inf' ? [createInfantryActor(spec.team, spec.type)].map(a => { a.phase = (idx * .31) % 1; return a; }) : null;
    const model = actors ? actors[0].root : createUnitModel(spec, idx);
    if (!actors && model.setAim && spec.type !== 'mlrs') { const sa = model.setAim.bind(model); model._aim = {yaw: 0, el: 0}; model.setAim = (y = 0, e = 0) => { model._aim.yaw = y; model._aim.el = e; return sa(y, e); }; }   // 1.21 记下炮塔现在的朝向 / 仰角，移动时好缓缓转回正前
    const lbox = new THREE.Box3().setFromObject(model), msz = lbox.getSize(new THREE.Vector3());   // 0.74：lbox 留着给血量角标按模型实际轮廓定位
    const holder = new THREE.Group(); holder.add(model); holder.rotation.y = spec.face; holder.name = spec.name;
    model.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; for (const m of [].concat(o.material)) if (m) m.userData.noSnow = true; } });   // 1.77 雪天积雪不落在单位身上（队色要看得清）
    unitsGroup.add(holder);
    const gear = actors ? null : collectGear(model);   // 车辆（非步兵）才有行走部分
    const ring = new THREE.Mesh(new THREE.RingGeometry(STAND_R - .02, STAND_R + .02, 48), new THREE.MeshBasicMaterial({color: 0xffeed0, side: THREE.DoubleSide}));
    ring.rotation.x = -Math.PI / 2; rings.add(ring);
    const grayMats = actors ? null : patchGrayTree(model);   // 0.78：已行动变灰——坦克 / 火炮材质是每个单位自己的，直接改 uniform；步兵走批量绘制的实例颜色（见 art/gray.js）
    const label = BADGE[spec.k === 'tank' || spec.type === 'at' || spec.type === 'mlrs' ? spec.type : spec.k];
    const badge = makeBadge(label, spec.team); if (badge) { badge.visible = false; scene.add(badge); }
    const unit = {spec, holder, model, ring, badge, actors, grayMats, gear, grayK: 0, grayT: 0, msz, lbox, fw: 1, fl: 1, tbadge: null, phase: idx * 1.7, baseY: 0, baseScale: 1, cell: [...spec.c], yaw: spec.face, path: null, dist: 0, curY: 0, topOff: 1.5, x: spec.c[0] * 2, z: spec.c[1] * 2, tris: triCount(model)};
    applyVehShadow(unit); return unit;
  };
  const units = UNITS.map(makeUnit);
  const setVehLod = L => { L = Math.max(0, Math.min(2, L | 0)); if (L === vehLod) return; vehLod = L; for (const u of units) applyVehShadow(u); };   // 1.42

  const ghostCache = new Map();
  const ghostOf = m => { let g = ghostCache.get(m); if (!g) { g = m.clone(); g.transparent = true; g.opacity = .5; g.depthWrite = false; ghostCache.set(m, g); } return g; };
  // 附楼规则（按建筑类型 × 附件类型）：attach = 驻军时跟着主建筑正面一起后缩（贴着楼不悬空），被单位挡住即可；sym = 左右对称向外挤，两侧位移相同；挤到极限仍压到单位就整对一起消失
  const ACC_RULES = {bld_hq: {steps: 'attach', wall: 'sym'}};
  function applyAccRules(b, fp) {
    const rules = ACC_RULES[b.type]; if (!rules || !fp) return;
    const R = [-fp[0] / 2 - .04, .45 - fp[1] / 2 - .04, fp[0] / 2 + .04, .45 + fp[1] / 2 + .04];   // 与 v1.6 排布一致的单位占地框（朝向系）
    const home = p => { p.position.set(p.userData.home[0], 0, p.userData.home[1]); p.rotation.y = 0; p.visible = true; };
    const rect = p => { const [w, d] = Math.abs(Math.sin(p.rotation.y)) > .5 ? [p.userData.size[1], p.userData.size[0]] : p.userData.size; return [p.position.x - w / 2, p.position.z - d / 2, p.position.x + w / 2, p.position.z + d / 2]; };
    const ov = (a, c) => a[0] < c[2] - .005 && a[2] > c[0] + .005 && a[1] < c[3] - .005 && a[3] > c[1] + .005;
    const fixed = [];
    const dz = measureFront(b.visual) - b.front0;          // 主建筑正面相对空置时的位移（驻军时为负）
    for (const p of b.acc) if (rules[p.userData.type] === 'attach') { home(p); p.position.z += dz; fixed.push(rect(p)); }
    const sym = b.acc.filter(p => rules[p.userData.type] === 'sym');
    if (sym.length) {
      let need = 0, room = Infinity;
      for (const p of sym) {
        home(p);
        const [w, d] = p.userData.size, hx = Math.abs(p.userData.home[0]), hz = p.userData.home[1];
        room = Math.min(room, .99 - (hx + w / 2));                                   // 向外还能挤多远（不出格）
        if (hz + d / 2 > R[1] && hz - d / 2 < R[3]) need = Math.max(need, R[2] - (hx - w / 2));   // 要完全让开单位占地框需要挤多远
      }
      const sft = Math.max(0, Math.min(need, room));
      for (const p of sym) p.position.x += (Math.sign(p.userData.home[0]) || 1) * sft;
      // 兜底：挤到极限仍压到单位占地框时，该对镜像围墙一起消失（左右同时，保持对称）
      const pairs = new Map(); for (const p of sym) { const k = Math.abs(p.userData.home[0]).toFixed(3) + '|' + p.userData.home[1].toFixed(3); (pairs.get(k) || pairs.set(k, []).get(k)).push(p); }
      for (const ps of pairs.values()) { const hit = ps.some(p => ov(rect(p), R)); for (const p of ps) { p.visible = !hit; if (!hit) fixed.push(rect(p)); } }
    }
    for (const p of b.acc) if (!rules[p.userData.type] && p.visible) { const r = rect(p); if (fixed.some(f => ov(r, f))) p.visible = false; }   // 树 / 灌木若压到保留件就隐藏
  }
  function refreshBuildings() {
    syncMountains();   // 1.75：单位出生 / 开始走 / 到达 / 被消灭 / 撤销移动 都会走到这里，山格的驻扎顶面要同步切换（原来只在转相机 apply() 里同步，镜头不动时单位站在没切驻扎的自然山顶上，靴子埋进山里，转一下镜头才好）
    for (const u of units) {   // 2.06 船坞 / 2.07 机场上的车太长会插进建筑：进驻期间临时缩小，离开即恢复
      if (!u.normScale || u.dying) continue;
      const bb = !u.path && bldMap.get(u.cell[0] + ',' + u.cell[1]);
      const s = (bb?.dockAnchor || bb?.pad) && !u.actors ? Math.min(u.normScale, DOCK_UNIT_MAX / u.msz.z) : u.normScale;
      if (s !== u.baseScale) { u.baseScale = s; u.holder.scale.setScalar(s); u.fw = u.msz.x * s; u.fl = u.msz.z * s; }
    }
    for (const b of buildings) {
      const ou = units.find(u => !u.path && u.cell[0] === b.cell[0] && u.cell[1] === b.cell[1]), occ = !!ou;
      const hq = b.visual.userData.hqGlb;
      if (!hq) setBuildingAccent(b.visual, b.capMat || accentOf(b.owner));   // 0.77：占领中的建筑用渐变色的专属材质
      if (hq) {   // 新总部：整栋换阵营贴图；占领进度只看头顶条
        hq.setOwner(b.owner); b.visual.rotation.y = hq.fixedYaw ?? bTheta(b);
        if (hq.kind === 'air') b.visual.position.set(b.cell[0] * 2 - AIRPORT_BACK * Math.sin(bTheta(b)), 0, b.cell[1] * 2 - AIRPORT_BACK * Math.cos(bTheta(b)));
        const was = hq.moving.map(p => [p.position.x, p.position.z]);
        layoutHqProps(b.visual, occ, state.annexPush && !!ou?.actors);
        hq.moving.forEach((p, i) => { const d = p.userData; d.tgt = [p.position.x, p.position.z]; d.cur = was[i]; if (p.visible) p.position.set(was[i][0], 0, was[i][1]); else d.cur = [...d.tgt]; });
      } else if (b.visual.userData.transport) {
        if (b.type === 'bld_airport') b.visual.rotation.y = bTheta(b);
        else setDockyardState(b.visual.userData.dock ? b.visual : b.visual.children[0], {landOccupied: occ});
      } else {
        const th = bTheta(b);
        let fp;
        if (occ && state.annexPush) {   // 单位占地（相对建筑朝向的外接矩形），量化到 0.05 防止每帧重排
          const psi = ou.yaw - th, cp = Math.abs(Math.cos(psi)), sp = Math.abs(Math.sin(psi));
          const q = v => Math.min(2.6, Math.ceil(v / .05) * .05);
          fp = [q(ou.fw * cp + ou.fl * sp), q(ou.fw * sp + ou.fl * cp)];
        }
        const prevKey = b.visual.userData.accessoryLayoutKey;
        setBuildingDisplayState(b.visual, {occupied: occ, viewQuarter: bq(), ...(fp ? {unitFootprint: fp} : {})});
        const grpA = b.visual.getObjectByName('vacant_annexes');
        if (state.annexPush) {
          grpA.visible = true;
          if (b.visual.userData.accessoryLayoutKey !== prevKey) { applyAccRules(b, fp); for (const p of b.acc) { const d = p.userData; d.tgt = [p.position.x, p.position.z]; p.position.set(d.cur[0], 0, d.cur[1]); } syncBuildingPerformance(b.visual); }
        } else {   // 不挤开：驻军时整组附楼隐藏，空置时归位
          let ch = grpA.visible !== !occ; grpA.visible = !occ;
          for (const p of b.acc) { const d = p.userData; d.cur = [p.userData.home[0], p.userData.home[1]]; d.tgt = [d.cur[0], d.cur[1]]; if (p.position.x !== d.cur[0] || p.position.z !== d.cur[1] || p.rotation.y !== 0 || !p.visible) ch = true; p.position.set(d.cur[0], 0, d.cur[1]); p.rotation.y = 0; p.visible = true; }
          b.visual.userData.accessoryLayoutKey = undefined;
          if (ch) syncBuildingPerformance(b.visual);
        }
      }
      const ghost = state.treeMode === 2 && occ;
      b.visual.traverse(o => {
        if (!o.isMesh) return;
        if (o.name === 'accent' || o.name === 'tower_flag_accent') o.userData.orig = o.material; else o.userData.orig = o.userData.orig || o.material;
        o.material = ghost ? ghostOf(o.userData.orig) : o.userData.orig;
      });
    }
  }
  // 步兵测试接口：姿态（idle / aim / kneel）与开火。有选中的步兵就只作用于它，否则作用于全部不在移动中的步兵
  const infTargets = () => { const sel = state.selected; const L = sel && sel.actors ? [sel] : units.filter(u => u.actors); return L.filter(u => !u.path); };
  const restMode = u => u.threat ? 'aim' : state.infPose;   // 1.21 步兵的「平时姿势」：邻格有敌军时保持站立瞄准
  function setInfPose(name) { state.infPose = name; for (const u of infTargets()) for (const a of u.actors) a.setMode(name); }
  // 炮塔转向最近的敌人：setAim 的偏航是相对车体的度数，正向 = 绕 +Y 逆时针（与 holder.rotation.y 同向）
  function aimAtNearestEnemy(u) {
    let best = null, bd = 1e9;
    for (const e of units) { if (e.spec.team === u.spec.team) continue; const d = Math.hypot(e.x - u.x, e.z - u.z); if (d < bd) { bd = d; best = e; } }
    if (!best) return;
    let yaw = Math.atan2(best.x - u.x, best.z - u.z) - u.yaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    u.model.setAim(yaw * 180 / Math.PI, 2); u.aimLock = true;
  }
  const fireTargets = () => { const sel = state.selected; const L = sel ? [sel] : units; return L.filter(u => !u.path); };
  function fireInfantry(shots = 3) {   // 名字沿用：现在对步兵、坦克都开火。有选中就只作用于它，否则作用于全部不在移动中的单位
    for (const u of fireTargets()) {
      if (u.actors) u.actors.forEach((a, i) => { if (a.mode === 'idle') a.setMode(state.infPose === 'kneel' ? 'kneel' : 'aim'); a.shoot(shots, i * .07); });
      else if (u.spec.k === 'tank') { aimAtNearestEnemy(u); u.fireQ = (u.fireQ | 0) + shots; }
    }
  }
  function cycleOwner(cell) { const b = bldMap.get(cell[0] + ',' + cell[1]); if (!b) return null; const real = buildings.find(x => x.cell[0] === b.cell[0] && x.cell[1] === b.cell[1]); real.owner = OWNER_NEXT[real.owner]; refreshBuildings(); return real; }
  // ── 0.77 占领表现 / 0.78 四种样式可选 ──────────────────────────────────
  // state.capStyle：'ring' 脚下进度环（0.77）｜'bar' 头顶进度条｜'wipe' 地块 + 建筑按进度从左到右染成占领方颜色｜'combo' 条 + 染色（默认）
  // 共同点：灯带颜色按进度渐变；占满 = 闪白换色 + 冲击波；表现一直留到单位走开 / 被打死 / 占完（setCaptureMarks 按引擎状态同步）。
  // 头顶条：动画时先「弹大」→ 在大尺寸下从旧进度灌到新进度 → 缩回常驻尺寸（不会小到看不清）；
  // 染色：一道裁剪面沿屏幕左→右推进（随镜头旋转），裁剪面以左的地板罩一层占领方颜色，建筑的可见网格复制一份染色后同样裁剪，边缘一条亮线扫过。
  const capVis = new Map(), capFx = [], CAP_R0 = .78, CAP_R1 = 1.0, _cc = new THREE.Color(), _cw = new THREE.Color(0xffffff);
  const CAP_PRE = .22, CAP_FILL = .75, CAP_POST = .3, CAP_DONE = .7, CAP_POP = 2.0;   // 弹大 / 灌条 / 缩回 / 占满后的闪光 + 冲击波（秒）；弹大倍数
  const capHas = k => state.capStyle === 'combo' ? (k === 'bar' || k === 'wipe') : state.capStyle === k;
  const hexCss = h => '#' + _cc.setHex(h).getHexString();
  const capB = cell => { const k = bldMap.get(cell[0] + ',' + cell[1]); return k && buildings.find(x => x.cell[0] === k.cell[0] && x.cell[1] === k.cell[1]); };
  const capArcGeo = f => new THREE.RingGeometry(CAP_R0, CAP_R1, 72, 1, Math.PI / 2, Math.max(.03, Math.PI * 2 * Math.min(1, f))).rotateX(-Math.PI / 2);
  const capMatOf = team => new THREE.MeshBasicMaterial({color: ACCENT_COL[team], transparent: true, opacity: .95, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4});
  function capVisOf(b, team) {
    let v = capVis.get(b); if (v) return v;
    v = {b, team, f: 0, cap: 0, need: 20, pop: 1, fade: 1, pulse: 0}; capVis.set(b, v);
    const cx = b.cell[0] * 2, cz = b.cell[1] * 2, gy = groundY(b.cell[0], b.cell[1]); v.cx = cx; v.cz = cz; v.gy = gy;
    if (capHas('ring')) { const m = new THREE.Mesh(capArcGeo(0), capMatOf(team)); m.name = 'capRing'; m.renderOrder = 8; m.position.set(cx, gy + .12, cz); scene.add(m); v.ring = m; }
    if (capHas('bar') && typeof document !== 'undefined') {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64; const tex = new THREE.CanvasTexture(cv); tex.colorSpace = THREE.SRGBColorSpace;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tex, depthTest: false, transparent: true})); sp.name = 'capBar'; sp.renderOrder = 22; scene.add(sp); v.bar = {cv, tex, sp, key: ''};
    }
    if (capHas('wipe')) {
      const plane = new THREE.Plane(), pm = {transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3};
      const ov = new THREE.Mesh(new THREE.PlaneGeometry(1.96, 1.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({...pm, color: ACCENT_COL[team], opacity: .45, clippingPlanes: [plane]})); ov.name = 'capWipe'; ov.renderOrder = 6; ov.position.set(cx, gy + .08, cz); scene.add(ov);
      const edge = new THREE.Mesh(new THREE.PlaneGeometry(.22, 1.96).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({...pm, color: 0xffffff, opacity: .9})); edge.renderOrder = 9; edge.position.set(cx, gy + .14, cz); scene.add(edge);
      const ghosts = []; b.visual.updateWorldMatrix(true, true);
      b.visual.traverse(o => {   // 建筑真正在画的网格（性能层把零件合并成了 2 块）：复制一份，染色 + 同一个裁剪面
        if (!o.isMesh || o.isInstancedMesh) return; for (let p = o; p; p = p.parent) if (!p.visible) return;
        const m = o.material.clone(); m.userData = {}; m.clippingPlanes = [plane]; m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -2;
        const g = new THREE.Mesh(o.geometry, m); g.matrixAutoUpdate = false; g.matrix.copy(o.matrixWorld); g.renderOrder = o.renderOrder; g.userData.base = o.material.color.clone(); scene.add(g); ghosts.push(g);
      });
      v.wipe = {plane, ov, edge, ghosts};
    }
    return v;
  }
  function capDrawBar(v) {
    const bar = v.bar; if (!bar) return;
    const f = Math.max(0, Math.min(1, v.f)), num = Math.round(f * v.need), key = num + '|' + v.team + '|' + Math.round(f * 230);
    if (bar.key !== key) {
      bar.key = key; const c = bar.cv.getContext('2d'), col = hexCss(ACCENT_COL[v.team]), lite = '#' + _cc.setHex(ACCENT_COL[v.team]).lerp(_cw, .4).getHexString();
      c.clearRect(0, 0, 256, 64); c.fillStyle = 'rgba(8,20,42,.95)'; c.strokeStyle = '#fff'; c.lineWidth = 5; c.beginPath(); c.roundRect(5, 6, 246, 52, 17); c.fill(); c.stroke();
      c.save(); c.beginPath(); c.roundRect(13, 14, 230, 36, 11); c.clip(); c.fillStyle = 'rgba(255,255,255,.14)'; c.fillRect(13, 14, 230, 36);
      if (f > 0) { const g = c.createLinearGradient(0, 14, 0, 50); g.addColorStop(0, lite); g.addColorStop(1, col); c.fillStyle = g; c.fillRect(13, 14, 230 * f, 36); c.fillStyle = 'rgba(255,255,255,.3)'; c.fillRect(13, 14, 230 * f, 9); }
      c.restore();
      const t = num + '/' + v.need; c.font = '900 28px -apple-system,PingFang SC,sans-serif'; c.textAlign = 'left'; c.textBaseline = 'alphabetic'; c.lineJoin = 'round';
      const m = c.measureText(t), tx = 128 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, ty = 32 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
      c.lineWidth = 6; c.strokeStyle = 'rgba(8,20,42,.9)'; c.strokeText(t, tx, ty); c.fillStyle = '#fff'; c.fillText(t, tx, ty); bar.tex.needsUpdate = true;
    }
    const k = state.hpK * v.pop;   // 视距拉远时和血量角标一样按 hpK 放大，屏幕上不变小
    // 0.79：常驻宽度 ≈ 一格（1.8 < 格宽 2），连排的城市里相邻的条不会挤在一起
    bar.sp.scale.set(1.8 * k, .45 * k, 1); bar.sp.position.set(v.cx, v.gy + 2.4 * Math.max(1, state.hpK * .85), v.cz); bar.sp.material.opacity = v.fade;
  }
  function capWipe(v) {
    const w = v.wipe; if (!w) return;
    const a = state.camA, rx = Math.cos(a), rz = -Math.sin(a), f = Math.max(0, Math.min(1, v.f)), s = -1 + 2 * f;   // 擦除线在本格 [-1, 1] 上的位置（沿屏幕向右）
    w.plane.normal.set(-rx, 0, -rz); w.plane.constant = rx * v.cx + rz * v.cz + s;
    w.edge.position.set(v.cx + rx * s, v.gy + .14, v.cz + rz * s); w.edge.rotation.y = a; w.edge.visible = f > .01 && f < .995 && v.fade > .5;
    w.edge.material.opacity = (.55 + .45 * v.pulse) * v.fade; w.ov.material.color.setHex(ACCENT_COL[v.team]); w.ov.material.opacity = (.5 + .2 * v.pulse) * v.fade;
    for (const g of w.ghosts) { g.material.color.copy(g.userData.base).lerp(_cc.setHex(ACCENT_COL[v.team]), .72); g.visible = v.fade > .02; }
  }
  function capRender(v) {
    if (v.ring) { v.ring.geometry.dispose(); v.ring.geometry = capArcGeo(v.f); v.ring.material.color.setHex(ACCENT_COL[v.team]); }
    capDrawBar(v); capWipe(v);
  }
  function capTint(b, from, to, f) {
    if (!b.capMat) b.capMat = accentOf('neutral').clone();
    b.capMat.color.setHex(ACCENT_COL[from]).lerp(_cc.setHex(ACCENT_COL[to]), f); if (!b.visual.userData.hqGlb) setBuildingAccent(b.visual, b.capMat);
  }
  function capClear(b) {
    const v = capVis.get(b);
    if (v) {
      if (v.ring) { scene.remove(v.ring); v.ring.geometry.dispose(); v.ring.material.dispose(); }
      if (v.bar) { scene.remove(v.bar.sp); v.bar.tex.dispose(); v.bar.sp.material.dispose(); }
      if (v.wipe) { for (const o of [v.wipe.ov, v.wipe.edge]) { scene.remove(o); o.geometry.dispose(); o.material.dispose(); } for (const g of v.wipe.ghosts) { scene.remove(g); g.material.dispose(); } }
      capVis.delete(b);
    }
    b.capMat = null; const hq = b.visual.userData.hqGlb; if (hq) hq.setOwner(b.owner); else setBuildingAccent(b.visual, accentOf(b.owner));
  }
  function setCapStyle(st) { if (state.capStyle === st) return; state.capStyle = st; for (const b of [...capVis.keys()]) capClear(b); }   // 换样式：全部清掉，调用方再 setCaptureMarks 重建
  function setBuildingOwner(cell, owner) { const b = capB(cell); if (!b) return false; b.owner = owner; if (!capFx.some(e => e.b === b)) capClear(b); refreshBuildings(); return true; }
  function setCaptureMarks(list) {   // list：[{cell, f（0–1 进度）, cap, need, team（占领方）, from（原归属）}]，没在 list 里的建筑一律恢复本色
    const keep = new Set();
    for (const m of list) {
      const b = capB(m.cell); if (!b || capFx.some(e => e.b === b)) continue; keep.add(b);
      const v = capVisOf(b, m.team); Object.assign(v, {team: m.team, f: m.f, cap: m.cap, need: m.need, pop: 1, fade: 1, pulse: 0}); capRender(v); capTint(b, m.from, m.team, m.f);
    }
    for (const b of [...capVis.keys()]) if (!keep.has(b) && !capFx.some(e => e.b === b)) capClear(b);
    for (const b of buildings) if (b.capMat && !keep.has(b) && !capFx.some(e => e.b === b)) capClear(b);
  }
  function playCapture(cell, o, onDone) {   // o = {team, from, f0, f1, need, done}
    const b = capB(cell); if (!b) { if (onDone) onDone(); return; }
    const v = capVisOf(b, o.team); Object.assign(v, {team: o.team, f: o.f0, need: o.need || 20, pop: 1, fade: 1, pulse: 0}); capRender(v); capTint(b, o.from, o.team, o.f0);
    capFx.push({b, v, o, t: 0, onDone, shock: null});
  }
  const easeOut = k => 1 - Math.pow(1 - k, 3);
  function updateCaptureFx(dt) {
    const fin = [];
    for (const e of capFx) {
      e.t += dt; const {b, v, o} = e, pre = v.bar ? CAP_PRE : 0, k1 = Math.min(1, Math.max(0, (e.t - pre) / CAP_FILL)), f = o.f0 + (o.f1 - o.f0) * easeOut(k1), tEnd = pre + CAP_FILL;
      v.f = f; v.pulse = .5 + .5 * Math.sin(e.t * 22);
      if (v.bar) v.pop = e.t < pre ? 1 + (CAP_POP - 1) * easeOut(e.t / pre) : (o.done || e.t < tEnd) ? CAP_POP : CAP_POP - (CAP_POP - 1) * easeOut(Math.min(1, (e.t - tEnd) / CAP_POST));
      capTint(b, o.from, o.team, f);
      if (!o.done) { capRender(v); if (e.t >= tEnd + (v.bar ? CAP_POST : .2)) { v.pulse = 0; capRender(v); fin.push(e); } continue; }
      if (e.t < tEnd) { capRender(v); continue; }
      if (!e.shock) { e.shock = new THREE.Mesh(new THREE.RingGeometry(.9, 1.02, 72).rotateX(-Math.PI / 2), capMatOf(o.team)); e.shock.renderOrder = 8; e.shock.position.set(v.cx, v.gy + .1, v.cz); scene.add(e.shock); b.owner = o.team; b.visual.userData.hqGlb?.setOwner(o.team); }
      const k2 = Math.min(1, (e.t - tEnd) / CAP_DONE);
      b.capMat.color.copy(_cw).lerp(_cc.setHex(ACCENT_COL[o.team]), Math.min(1, k2 * 1.6));   // 灯带：白 → 新主人色
      e.shock.scale.setScalar(1 + 1.4 * easeOut(k2)); e.shock.material.opacity = (1 - k2) * .9;
      v.fade = 1 - k2 * k2; v.pulse = 1 - k2; if (v.ring) v.ring.material.opacity = (1 - k2) * .95; capRender(v);
      if (k2 >= 1) fin.push(e);
    }
    for (const e of fin) {
      capFx.splice(capFx.indexOf(e), 1);
      if (e.shock) { scene.remove(e.shock); e.shock.geometry.dispose(); e.shock.material.dispose(); }
      if (e.o.done) capClear(e.b); refreshBuildings();
      if (e.onDone) e.onDone();
    }
    return capFx.length > 0;
  }
  // 2.11 炮口朝着建筑时车身沿建筑正面方向往外让一点（只挪画面，不改朝向和逻辑位置），少插进墙里。
  const BACK_MAX = .35, BACK_LIMIT = .85;   // 最多让多少 / 车体中心离格心最远多少（再远车尾探出格子太多）
  const barrelTip = u => {   // 模型最靠前的点（炮口 / 车头）：离车心多远、多高、偏左右多少（模型坐标）
    if (u.tip) return u.tip;
    const h = u.holder, keep = [h.position.clone(), h.rotation.clone(), h.scale.clone()], v = new THREE.Vector3(), pts = [];
    h.position.set(0, 0, 0); h.rotation.set(0, 0, 0); h.scale.setScalar(1); h.updateMatrixWorld(true);
    u.model.traverse(o => { const a = o.isMesh && o.geometry.attributes.position; if (a) for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); if (v.z > u.lbox.max.z - .06) pts.push([v.x, v.y, v.z]); } });
    h.position.copy(keep[0]); h.rotation.copy(keep[1]); h.scale.copy(keep[2]); h.updateMatrixWorld(true);
    const avg = i => pts.reduce((t, q) => t + q[i], 0) / (pts.length || 1);
    return (u.tip = pts.length ? {x: avg(0), y: avg(1), z: u.lbox.max.z} : {x: 0, y: u.lbox.max.y * .6, z: u.lbox.max.z});
  };
  const backRay = new THREE.Raycaster();
  function backTarget(u) {
    if (u.actors || u.path || u.dying) return [0, 0];
    const b = buildings.find(o => o.cell[0] === u.cell[0] && o.cell[1] === u.cell[1]);
    if (!b) return [0, 0];
    const th = b.visual.userData.hqGlb ? (b.visual.userData.hqGlb.fixedYaw ?? bTheta(b)) : bTheta(b), nx = Math.sin(th), nz = Math.cos(th);   // 建筑正面方向
    const aim = u.aimLock && u.model._aim ? u.model._aim.yaw * Math.PI / 180 : 0, dir = u.yaw + aim, dx = Math.sin(dir), dz = Math.cos(dir);
    const k = u.baseScale, key = [b.cell, th.toFixed(2), dir.toFixed(2), k.toFixed(2), u.x.toFixed(2), u.z.toFixed(2)].join();
    if (u.backKey === key) return u.backTgt;
    u.backKey = key; u.backTgt = [0, 0];
    const into = -(dx * nx + dz * nz);
    if (into < .2) return u.backTgt;   // 炮口朝外 / 平行于墙：不用让
    const tip = barrelTip(u), y = groundY(u.cell[0], u.cell[1], u) + tip.y * k, reach = tip.z * k;
    b.visual.updateMatrixWorld(true);
    let near = Infinity;
    for (const side of [-.12, 0, .12]) {
      const o = tip.x * k + side;
      backRay.set(new THREE.Vector3(u.x + dz * o, y, u.z - dx * o), new THREE.Vector3(dx, 0, dz)); backRay.far = reach;
      const hit = backRay.intersectObject(b.visual, true).find(h => { for (let q = h.object; q; q = q.parent) if (!q.visible) return false; return true; });
      if (hit) near = Math.min(near, hit.distance);
    }
    if (near === Infinity) return u.backTgt;
    const out = (u.x - b.cell[0] * 2) * nx + (u.z - b.cell[1] * 2) * nz;
    const d = Math.max(0, Math.min((reach - near + .04) * into, BACK_MAX, BACK_LIMIT - out));
    return (u.backTgt = [nx * d, nz * d]);
  }
  function syncUnit(u) {
    const y = u.path ? u.curY : groundY(u.cell[0], u.cell[1], u);
    u.holder.position.set(u.x + (u.bx || 0), y, u.z + (u.bz || 0)); u.holder.rotation.y = u.yaw;
    const ry = !u.path && SWAMP_SET.has(u.cell[0] + ',' + u.cell[1]) ? 0 : y;   // 1.76：沼泽里单位陷得深，脚下的环 / 标记留在泥面上，不跟着沉
    u.ring.position.set(u.x, ry + .05, u.z);
    if (u.badge) u.badge.position.set(u.x, y + u.topOff + .45, u.z);
    if (state.selected === u) selRing.position.set(u.x, ry + .07, u.z);
    syncTerrainBadge(u, y); syncHpBadge(u, y);
    if (u.amark) u.amark.position.set(u.x, ry + .06, u.z);
  }
  const TLABEL = {forest: '林', desert: '漠', swamp: '沼', mountain: '山', building: '城', shoal: '滩', cliff: '崖', river: '河', bridge: '桥'}, tbTex = {};
  function terrainBadgeSprite(label) {
    if (typeof document === 'undefined') return null;
    if (!tbTex[label]) {
      const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d');
      x.fillStyle = 'rgba(30,40,46,.88)'; x.strokeStyle = '#ffe9a8'; x.lineWidth = 5; x.beginPath(); x.roundRect(8, 8, 80, 80, 18); x.fill(); x.stroke();
      x.fillStyle = '#ffe9a8'; x.font = 'bold 54px -apple-system,PingFang SC,sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(label, 48, 52);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; tbTex[label] = t;
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: tbTex[label], depthTest: false, transparent: true})); sp.scale.set(.42, .42, 1); sp.renderOrder = 19; return sp;
  }
  function syncTerrainBadge(u, y) {
    const label = TLABEL[terrainAt(u.cell[0], u.cell[1])];
    if (!state.terrBadges || !label || !state.units) { if (u.tbadge) u.tbadge.visible = false; return; }
    if (!u.tbadge || u.tbadge.userData.label !== label) { if (u.tbadge) scene.remove(u.tbadge); u.tbadge = terrainBadgeSprite(label); if (!u.tbadge) return; u.tbadge.userData.label = label; scene.add(u.tbadge); }
    const a = state.camA, rx = Math.cos(a), rz = -Math.sin(a), cx = Math.sin(a), cz = Math.cos(a);
    u.tbadge.visible = true; u.tbadge.position.set(u.x + rx * .95 + cx * .35, y + .3, u.z + rz * .95 + cz * .35);
  }
  // 0.73 血量角标（高战式）：显示血量 < 10 的单位右下角挂一块数字牌（1–9），满血不显示；颜色三档（7–9 白 / 4–6 黄 / 1–3 红），底牌深蓝、描边同色，所以在任何地形上都醒目。
  // 做成场景里的精灵：跟着单位走、随缩放变大变小、随镜头旋转。引擎血量 → setHp(id, 显示血量)
  // 0.74：① 数字按字形实际包围盒在底牌里居中（以前用 textBaseline=middle 再手动下移 7px，数字偏下、"1" 偏左）；
  //       ② 位置不再是固定偏移，而是贴着【模型实际轮廓】的右下角（屏幕意义上的右下），再夹在本格内：模型窄（步兵）就贴着身体，模型把格子塞满就适度压在模型上，不会跑到邻格
  const hpTex = {};
  function hpSprite(n) {
    if (typeof document === 'undefined') return null;
    if (!hpTex[n]) {
      const col = n >= 7 ? '#ffffff' : n >= 4 ? '#ffd45a' : '#ff6a5a';
      const c = document.createElement('canvas'); c.width = c.height = 96; const x = c.getContext('2d');
      x.fillStyle = 'rgba(8,20,42,.93)'; x.strokeStyle = col; x.lineWidth = 7; x.beginPath(); x.roundRect(6, 6, 84, 84, 20); x.fill(); x.stroke();
      x.fillStyle = col; x.font = '900 68px -apple-system,PingFang SC,sans-serif'; x.textAlign = 'left'; x.textBaseline = 'alphabetic';
      const s = String(n), m = x.measureText(s);
      if (m.actualBoundingBoxAscent !== undefined) x.fillText(s, 48 - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, 48 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
      else { x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText(s, 48, 52); }
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; hpTex[n] = t;
    }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({map: hpTex[n], depthTest: false, transparent: true})); sp.scale.set(HP_SIZE * state.hpK, HP_SIZE * state.hpK, 1); sp.renderOrder = 21; return sp;
  }
  const HP_SIZE = .62, HP_HALF = .30, HP_PAD = .03;   // 牌边长 / 牌半宽（含描边）/ 离格线余量（均为 1× 时；视距拉远时整体乘 state.hpK，让牌在屏幕上不变小）
  // 0.75：state.hpK = 牌的放大倍数（战场里 = max(1, 视距格数/9)：9 格以内牌随模型一起缩放，超过 9 格牌在屏幕上保持 9 格时的大小，只是模型变小）；state.hpTuck = 牌左边压进模型的量（占牌宽的比例，默认 .4，菜单里可调 0 / 25 / 40 / 50%）
  function hpPlace(u, y) {
    const a = state.camA, rx = Math.cos(a), rz = -Math.sin(a), cx = Math.sin(a), cz = Math.cos(a);   // 屏幕右 / 朝向相机（地面方向）
    const e = state.pitchDeg * Math.PI / 180, ce = Math.cos(e), se = Math.sin(e), k = u.baseScale, ya = u.yaw, cy = Math.cos(ya), sy = Math.sin(ya), bx = u.lbox;
    let pr = 0, pv = 0, best = -1e9, inf = u.spec.k === 'inf';   // 包围盒 8 个角里屏幕上「最右下」的那一个（相对单位脚下那一点；屏幕纵向 v = 高度·cos俯角 − 朝相机距离·sin俯角）。取真正的角而不是外接矩形，模型斜着停时角标才不会飘在空处
    // 0.82：步兵的包围盒带背包 / 枪，朝左朝右时右下角离身体和腿的距离不一样（背包在身后）。步兵改用「与朝向无关」的圆柱：半径 = 身体宽度的一半（取 x 方向，不含背包前后），
    // 圆在屏幕右下方向上的最远点离脚下的位置只和相机有关，转向时不会变
    if (inf) { const R = (bx.max.x - bx.min.x) * k / 2, q = Math.sqrt(1 + se * se); pr = R / q; pv = bx.min.y * k * ce - R * se * se / q; }
    for (let i = 0; i < (inf ? 0 : 8); i++) {
      const lx = (i & 1 ? bx.max.x : bx.min.x) * k, ly = (i & 2 ? bx.max.y : bx.min.y) * k, lz = (i & 4 ? bx.max.z : bx.min.z) * k;
      const dx = lx * cy + lz * sy, dz = -lx * sy + lz * cy, r = dx * rx + dz * rz, v = ly * ce - (dx * cx + dz * cz) * se;
      if (r - v > best) { best = r - v; pr = r; pv = v; }
    }
    const hh = HP_HALF * state.hpK, pad = HP_PAD * state.hpK;
    let cr = pr + hh * (1 - 2 * state.hpTuck), cv = pv + hh;   // 牌左边 = 模型右边 − 牌宽×hpTuck   // 角标左下贴着模型右下角
    const gx = u.path ? u.x : u.cell[0] * 2, gz = u.path ? u.z : u.cell[1] * 2, ox = u.x - gx, oz = u.z - gz;   // 本格中心（走动中跟着单位自己）
    cr = Math.min(cr, 1 - (ox * rx + oz * rz) - hh - pad);                 // 右边不越过本格右线
    cv = Math.max(cv, ((ox * cx + oz * cz) - 1) * se + hh + pad);           // 下边不越过本格前线
    return [u.x + (u.bx || 0) + rx * cr, y + cv / ce, u.z + (u.bz || 0) + rz * cr];
  }
  function syncHpBadge(u, y) {
    const n = u.hpN | 0;
    if (!n || n >= 10 || !state.units || u.dying) { if (u.hpBadge) u.hpBadge.visible = false; return; }
    if (!u.hpBadge || u.hpBadge.userData.n !== n) { if (u.hpBadge) scene.remove(u.hpBadge); u.hpBadge = hpSprite(n); if (!u.hpBadge) return; u.hpBadge.userData.n = n; scene.add(u.hpBadge); }
    u.hpBadge.visible = true; u.hpBadge.scale.set(HP_SIZE * state.hpK, HP_SIZE * state.hpK, 1); u.hpBadge.position.set(...hpPlace(u, y));
  }
  function setHpView(o) {   // 0.75：改角标放大倍数 k / 左移量 tuck 后，把所有已显示的角标重新摆一遍
    if (o.k !== undefined) state.hpK = o.k; if (o.tuck !== undefined) state.hpTuck = o.tuck;
    for (const u of units) if (u.hpBadge && u.hpBadge.visible) syncHpBadge(u, u.path ? u.curY : groundY(u.cell[0], u.cell[1], u));
    if (typeof capVis !== 'undefined') for (const v of capVis.values()) capDrawBar(v);   // 0.78：头顶占领条也跟着视距放大
  }
  function setHp(id, n) { const u = units.find(o => o.spec.id === id && !o.dying); if (!u || u.hpN === n) return; u.hpN = n; syncUnit(u); }
  // 0.66：「已行动」标记 = 脚下一圈深灰环（0.65 的头顶「休」牌你不喜欢，已去掉）。引擎 acted → setActed(id, on)
  const actedGeo = new THREE.RingGeometry(STAND_R - .12, STAND_R + .02, 48).rotateX(-Math.PI / 2);
  const actedMat = new THREE.MeshBasicMaterial({color: 0x26303c, transparent: true, opacity: .78, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2});
  function setActed(id, on) {
    const u = units.find(o => o.spec.id === id); if (!u) return false;
    on = !!on; if (!!u.acted === on) return true;
    u.acted = on; u.grayT = on ? 1 : 0;   // 0.78：已行动 → 部队慢慢变灰（高战式）
    // 0.79：脚下深灰环去掉了，只靠变灰区分已行动（amark 不再创建）
    syncUnit(u); return true;
  }
  function applyUnits() {
    for (const u of units) {
      u.baseScale = S * state.unitK * (u.spec.k === 'art' && !u.spec.type ? state.artK : 1) * (WHEEL_K[u.spec.type] || 1) * (state.sizeMode === 1 ? state.clsK[tkey(u)] : u.spec.k === 'tank' ? TANK_K[tkey(u)] || 1 : 1);
      u.normScale = u.baseScale; u.fw = u.msz.x * u.baseScale; u.fl = u.msz.z * u.baseScale;
      if (!u.path) { [u.x, u.z] = standPos(u.cell[0], u.cell[1]); }
      u.baseY = u.path ? u.curY : groundY(u.cell[0], u.cell[1], u);
      u.holder.scale.setScalar(u.baseScale);
      u.holder.rotation.set(0, u.yaw, 0);
      if (u.spec.k === 'art') { if (!u.aimLock) u.model.setAim(0, state.artElev); } else if (u.spec.k === 'tank' && !u.aimLock) u.model.setAim(0, 0);   // 瞄准锁定期间（开火后到下次移动前）保持炮塔朝向，否则每次重绘会把炮塔拉回正前
      u.holder.position.set(u.x, u.baseY, u.z); u.holder.updateMatrixWorld(true);
      u.topOff = new THREE.Box3().setFromObject(u.holder).max.y - u.baseY;
      syncUnit(u);
      if (u.badge) u.badge.visible = state.badges && state.units;
      if (u.amark) u.amark.visible = !!u.acted && state.units;
    }
    unitsGroup.visible = state.units;
    refreshBuildings();
    if (state.selected) { if (state.selected.rangeCells) showRange(state.selected.rangeCells, state.selected); else showHighlights(state.selected); }
  }

  // ───────── 选中 / 移动范围 / 移动 ─────────
  const MOVE = {inf: 3, light: 6, medium: 5, heavy: 4, art: 4, scout: 8, apc: 6, mlrs: 5};       // 移动力（点数）
  const SPEED = {inf: 5.4, light: 9.0, medium: 7.9, heavy: 6.5, art: 6.8, scout: 10.5, apc: 7.4, mlrs: 6.8};  // 动画速度（单位/秒；原来 3.0 / 5.0 / 4.4 / 3.6 / 3.8，0.85 提速 1.5 倍、0.86 提到 1.8 倍：步兵 5.4，机械同比例）
  const tkey = u => u.spec.k === 'tank' || u.spec.type === 'mlrs' ? u.spec.type : u.spec.k;
  const terrainAt = (cx, cz) => bridgeInfo.has(cx + ',' + cz) ? 'bridge' : bldMap.get(cx + ',' + cz)?.type === 'bld_dockyard' ? 'building' : water.typeAt(cx, cz) !== 'land' ? water.typeAt(cx, cz) : bldMap.has(cx + ',' + cz) ? 'building' : mtnSet.has(cx + ',' + cz) ? 'mountain' : SAND_SET.has(cx + ',' + cz) ? 'desert' : SWAMP_SET.has(cx + ',' + cz) ? 'swamp' : forestHas(cx, cz) ? 'forest' : roadSet.has(cx + ',' + cz) ? 'road' : 'plain';
  // 暂定：步兵涉水代价 2（同上山），其余兵种不可进河
  // 水域通行：海、河对陆军不可进（渡河/桥未接入）；浅滩、断崖格对陆军可进，按平地计价
  const costOf = (tk, cx, cz) => { const t = terrainAt(cx, cz); if (t === 'sea') return Infinity; if (t === 'river') return tk === 'inf' ? 2 : Infinity; if (t === 'mountain') return tk === 'inf' ? 2 : Infinity; if (t === 'forest') return tk === 'inf' ? 1 : 2; if (t === 'desert') return tk === 'inf' ? 1 : 2; if (t === 'swamp') return tk === 'inf' ? 2 : 3; return 1; };   // 沙漠 / 沼泽：暂定的减速（沼泽结束回合掉血等规则属于引擎）
  const key = (x, z) => x + ',' + z;
  function reachable(u) {
    const tk = tkey(u), pts = MOVE[tk], start = key(...u.cell);
    const dist = new Map([[start, 0]]), prev = new Map(), occ = new Map();
    for (const o of units) if (o !== u) occ.set(key(...o.cell), o);
    const pq = [[0, u.cell[0], u.cell[1]]];
    while (pq.length) {
      pq.sort((a, b) => a[0] - b[0]); const [d, x, z] = pq.shift(); if (d > dist.get(key(x, z))) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx, nz = z + dz;
        if (nx < MAP.x[0] || nx > MAP.x[1] || nz < MAP.z[0] || nz > MAP.z[1]) continue;
        const c = costOf(tk, nx, nz); if (!isFinite(c)) continue;
        const o = occ.get(key(nx, nz)); if (o && o.spec.team !== u.spec.team) continue;   // 敌人挡路，友军可穿过
        const nd = d + c, k = key(nx, nz); if (nd > pts) continue;
        if (nd < (dist.get(k) ?? Infinity)) { dist.set(k, nd); prev.set(k, [x, z]); pq.push([nd, nx, nz]); }
      }
    }
    return {dist, prev, occ, start, pts};
  }
  const hl = new THREE.Group(); scene.add(hl);
  const hlGeo = new THREE.PlaneGeometry(1.84, 1.84).rotateX(-Math.PI / 2), hlGeoSmall = new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2);
  // 0.73 格子特效：定稿「涟漪」（流光已删）。蓝格 / 红格 / 轮廓线共用一个着色器，时间、起点是共享的 uniform（所有格子一起动，不用逐格更新）。
  // 填充：饱和的蓝紫色（红格：红）；动态效果是白光：以单位（红格：攻击方）为圆心向外扩散的白色水波；每格内缘一圈淡白。
  // 整片范围的外轮廓是白色粗边。显示范围时整个场景压暗（见 pulseRange），范围格本身不受光照影响，所以和普通地块的对比更强。
  // 颜色按 sRGB 直接写进 uniform（ShaderMaterial 不做色彩空间转换，所见即所得）。
  const tileU = {uTime: {value: 0}, uOrigin: {value: new THREE.Vector2()}};
  const rgb = hex => new THREE.Vector3((hex >> 16 & 255) / 255, (hex >> 8 & 255) / 255, (hex & 255) / 255);
  const TILE_VS = 'varying vec3 vW; varying vec2 vUv; void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }';
  const TILE_FS = `precision highp float; varying vec3 vW; varying vec2 vUv; uniform float uTime, uAdd; uniform vec2 uOrigin; uniform vec3 uColor;
    void main(){
      float d = distance(vW.xz, uOrigin), w = .5 + .5 * sin(d * 2.6 - uTime * 3.4), glow = w * w * w;
      vec2 e = min(vUv, 1. - vUv); float edge = 1. - smoothstep(0., .06, min(e.x, e.y));
      gl_FragColor = vec4(mix(uColor, vec3(1.), glow * .62 + edge * .18), .55 + uAdd + glow * .20 + edge * .10);
    }`;
  const EDGE_FS = 'precision highp float; uniform float uTime; uniform vec3 uColor; void main(){ gl_FragColor = vec4(uColor, .92 + .08 * sin(uTime * 5.2)); }';
  const mkTileMat = (hex, add) => { const m = new THREE.ShaderMaterial({uniforms: {...tileU, uColor: {value: rgb(hex)}, uAdd: {value: add}}, vertexShader: TILE_VS, fragmentShader: TILE_FS, transparent: true, depthWrite: false}); m.userData.hex = hex; return m; };
  const mkEdgeMat = hex => { const m = new THREE.ShaderMaterial({uniforms: {uTime: tileU.uTime, uColor: {value: rgb(hex)}}, vertexShader: TILE_VS, fragmentShader: EDGE_FS, transparent: true, depthWrite: false}); m.userData.hex = hex; return m; };
  const hlMat = mkTileMat(0x6a4dff, 0), hlRed = mkTileMat(0xff3b30, .05), edgeBlue = mkEdgeMat(0xffffff), edgeRed = mkEdgeMat(0xfff0ec);
  const edgeGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const selRing = new THREE.Mesh(new THREE.RingGeometry(.86, .98, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0xffe08a, depthWrite: false}));
  selRing.visible = false; scene.add(selRing);
  function clearHighlights() { for (const o of [...hl.children]) hl.remove(o); }
  function showHighlights(u) {
    clearHighlights(); const R = reachable(u); u.reach = R;
    for (const [k, d] of R.dist) {
      if (k === R.start || R.occ.has(k)) continue;
      const [x, z] = k.split(',').map(Number), mtn = terrainAt(x, z) === 'mountain';
      const m = new THREE.Mesh(mtn ? hlGeoSmall : hlGeo, hlMat); m.position.set(x * 2, groundY(x, z) + (mtn ? .06 : .07), z * 2); m.renderOrder = 5; hl.add(m);
    }
    selRing.visible = true; syncUnit(u);
  }
  function select(u) { if (units.some(o => o.path)) return false; state.selected = u; showHighlights(u); return true; }
  function deselect() { state.selected = null; clearHighlights(); selRing.visible = false; }
  // 0.67：移动范围 / 走位由引擎说了算（rules/engine 的 reachable / pathOf），这里只管画蓝格和播放走位动画
  const unitById = id => units.find(o => o.spec.id === id && !o.dying) || null;
  const busy = () => capFx.length > 0 || units.some(o => o.path || o.atk || o.dying || o.doorAnim || o.walk);
  // 一片格子 = 逐格填充 + 范围外轮廓（只在「邻格不在范围里」的那一侧画一条细亮边）；skip = 起点格：不填充，但算范围内（它周围不描边，脚下有选中圈）
  // 1.14 地面不平 / 会盖住格子的地形（山、海岸浅滩 / 峭壁、河 / 海水面、沙丘、沼泽）：格子底色和边条一样关深度测试，画在固定高度（山 / 沙 / 沼泽贴地、水面格贴水面），
  // 整格填满。以前山格的色块是缩小的一块埋在山体里，河里的色块沉在不透明的水面下面，浅滩一半被斜坡的陆地盖住。代价：这几种格子上站着的单位 / 树会被淡淡罩上一层色。
  const GRID_Y = .1;   // 1.15 范围格子的「虚拟地面」：所有格子的底色和轮廓都画在这一个高度的平面上（桥面例外，跟桥面走）。以前每种地形各用各的高度（水面 -.24、山 .12、沙丘随起伏……），底色和自己的轮廓、和邻格都对不齐。
  const isRough = (x, z) => { if (bridgeInfo.has(x + ',' + z)) return false; const wt = water.typeAt(x, z); return terrainAt(x, z) === 'mountain' || isCoast(x, z) || wt === 'river' || wt === 'sea' || (sandH && SAND_SET.has(x + ',' + z)) || SWAMP_SET.has(x + ',' + z); };
  const fillMats = new Map();
  function noDepth(map, mat) {   // clone 会复制 uniform，要把共享的时间 / 起点 uniform 指回去，否则这些格不跟着一起动
    let m = map.get(mat); if (m) return m;
    m = mat.clone(); m.uniforms.uTime = tileU.uTime; if (mat.uniforms.uOrigin) m.uniforms.uOrigin = tileU.uOrigin; m.depthTest = false; map.set(mat, m); return m;
  }
  function buildTiles(cells, mat, edgeMat, skip) {
    const set = new Set(cells.map(c => c[0] + ',' + c[1]));
    for (const [x, z] of cells) {
      const rough = isRough(x, z);
      const y = bridgeInfo.has(x + ',' + z) ? groundY(x, z) + .07 : GRID_Y;
      if (!(skip && x === skip[0] && z === skip[1])) { const m = new THREE.Mesh(hlGeo, rough ? noDepth(fillMats, mat) : mat); m.name = 'tileFill'; m.position.set(x * 2, y, z * 2); m.renderOrder = rough ? 9 : 5; hl.add(m); }
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (set.has((x + dx) + ',' + (z + dz))) continue;
        hl.add(edgeStrip(edgeMat, 'tileEdge', x, z, dx, dz, .18, 6));
      }
    }
  }
  const edgeMats = new Map();
  function edgeStrip(mat, name, x, z, dx, dz, w, order) {
    const h = .92, rough = isRough(x, z);
    const y = bridgeInfo.has(x + ',' + z) ? groundY(x, z) + .08 : GRID_Y + .01;
    let m = mat;
    if (rough) { m = edgeMats.get(mat); if (!m) { m = mat.clone(); m.uniforms.uTime = tileU.uTime; m.depthTest = false; edgeMats.set(mat, m); } }   // clone 会复制 uniform，要把时间 uniform 重新指回共享的那个，否则这些格的边不呼吸
    const e = new THREE.Mesh(edgeGeo, m); e.name = name; e.position.set(x * 2 + dx * h, y, z * 2 + dz * h);
    e.scale.set(dx ? w : 2 * h + w, 1, dz ? w : 2 * h + w); e.renderOrder = order + (rough ? 4 : 0); return e;
  }
  function showRange(cells, u) {   // cells：世界格坐标 [[cx, cz], ...]（引擎算出的能停的格子）
    clearHighlights(); u.rangeCells = cells; tileU.uOrigin.value.set(u.x, u.z);
    buildTiles(cells, hlMat, edgeBlue, u.cell);
    state.selected = u; selRing.visible = true; syncUnit(u);
  }
  // ── 0.70 攻击表现 ─────────────────────────────────────────────
  // 目标格：射程内的敌人格子画红色半透明格（和蓝格一起呼吸）；点哪个由 main.js 判断
  function showTargets(cells, u) {   // 目标格：红格 + 每格自己的红色轮廓；涟漪从攻击方向外扩
    clearHighlights(); if (u) tileU.uOrigin.value.set(u.x, u.z);
    buildTiles(cells, hlRed, edgeRed, null);
  }
  // 1.12 按住预览（详细面板里的「移动范围 / 攻击范围」键）：只画范围格子，不选中单位。tone：'move' = 蓝格（不分阵营：己方 / 对方单位的移动范围都是蓝格，和选中单位一样）；'atk' = 红格。两种都是白色外轮廓。
  // 轮廓走 buildTiles 同一套边条，山 / 浅滩 / 水面上的边照样画全。
  function showPreview(cells, u, tone) {
    clearHighlights(); if (u) tileU.uOrigin.value.set(u.x, u.z);
    buildTiles(cells, tone === 'atk' ? hlRed : hlMat, edgeBlue, u ? u.cell : null);
  }
  const clearRange = () => clearHighlights();
  // 开火：用模型自带的动画（步兵 actor.shoot、坦克 model.fire）；先朝向目标（步兵整个转身，坦克只转炮塔）；放完（或 5 秒兜底）回调。没有开火模型的单位（自行火炮等）停 .45 秒就算放完
  // 0.97：snd = 开火声的名字（main.js 按兵种 + 武器选好传进来）；步兵 / 炮类开火那一刻就响，坦克等炮管真的开火（update 里 m.fire() 成功）时才响，经 onFire(名字, 延迟秒) 交给战场去出声
  const shellFx = createShellFx(scene);   // 1.08 炮弹飞行 + 落点爆炸（自行火炮）
  let onFire = null, onMove = null;   // 0.98 onMove('start' | 'step' | 'end', 单位)：战场据此出脚步 / 履带 / 发动机声（'step' 按走过的距离触发，步兵每秒约 3~4 步、坦克约 6 下）
  function playAttack(aId, tId, onDone, snd) {
    const a = unitById(aId), t = unitById(tId);
    if (!a || !t) { onDone(); return; }
    const ang = Math.atan2(t.x - a.x, t.z - a.z);
    const atGlb = a.actors && a.spec.type === 'at' && a.actors[0].glb, rocket = atGlb && snd === 'rocket';   // 1.81 新反坦克兵：主武器 = 火箭筒发射火箭弹；副武器（打步兵 / 弹尽）= 换步枪
    if (a.actors) {
      a.yaw = ang; syncUnit(a);
      a.actors.forEach((ac, i) => {
        ac.setMode(state.infPose === 'kneel' ? 'kneel' : 'aim');
        // 注意 shoot 的第一个参数是倒数计数器：2 = 实际只放 1 发（update 里先扣一次再开火），传 1 一发都不放
        if (rocket) ac.shoot(2, i * .07, {launch: p => { const atk = a.atk; if (!atk) return; atk.shell = true; const to = new THREE.Vector3(t.x, (t.baseY || 0) + .9, t.z); shellFx.launch(p, to, {mesh: glbRocketMesh(), scale: 1.8, arc: .3, T: Math.min(.55, .2 + p.distanceTo(to) * .045), boom: .75, onLand: () => { atk.landAt = atk.t; }}); }});
        else ac.shoot(2, i * .07, atGlb ? {rifle: true} : undefined);
      });
      if (onFire && snd) onFire(snd, .12);
    }
    else if (a.spec.k === 'tank' || a.spec.k === 'art') { let yaw = ang - a.yaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw)); if (a.spec.type === 'mlrs') { const lim = 95 * Math.PI / 180; if (Math.abs(yaw) > lim) { const ex = yaw - Math.sign(yaw) * lim; a.yaw += ex; yaw -= ex; syncUnit(a); } }   // 1.17 火箭车炮箱只能转 ±100°，目标在更偏的方向时车体先转过去
      a.model.setAim(yaw * 180 / Math.PI, a.spec.k === 'art' ? state.artElev : 2); a.aimLock = true; a.fireQ = (a.fireQ | 0) + 1; a.fireSnd = snd || null; }
    else if (onFire && snd) onFire(snd, .05);
    t.hitFrom = {x: a.x, z: a.z, kind: a.actors && !rocket ? 'normal' : 'blast'};   // 1.72 新步兵按攻击者方位选阵亡动画：步兵开枪 = 普通，坦克 / 火炮 = 爆炸
    a.atk = {t: 0, onDone, tgt: t};
  }
  // 单位被打掉：animate 为真时缩小消失（.5 秒），否则直接移除
  function disposeUnit(u) {
    if (state.selected === u) deselect();
    unitsGroup.remove(u.holder); rings.remove(u.ring); if (u.actors) for (const a of u.actors) releaseInfantryActor(a);   // 0.90：步兵的实例批不会随 holder 消失，要 release（否则留残影、还占批容量）
    for (const o of [u.badge, u.tbadge, u.amark, u.hpBadge]) if (o) scene.remove(o);
    const i = units.indexOf(u); if (i >= 0) units.splice(i, 1);
    refreshBuildings();
  }
  function removeUnit(id, animate = true) {
    const u = unitById(id); if (!u) return;
    if (animate) {
      u.dying = {t: 0, lead: 0}; u.path = null; if (u.hpBadge) u.hpBadge.visible = false;
      const a0 = u.actors && u.actors[0];
      if (a0 && a0.die) {   // 1.72 新步兵：先按被打的方位播阵亡动画（lead = 播完 + 停顿的秒数），之后才缩小消失
        const h = u.hitFrom; let rel = 0, kind = 'blast';
        if (h) { rel = (u.yaw - Math.atan2(h.x - u.x, h.z - u.z)) * 180 / Math.PI; kind = h.kind; }
        for (const a of u.actors) u.dying.lead = Math.max(u.dying.lead, a.die(rel, kind));
      }
    } else disposeUnit(u);
  }
  // 1.21 步兵邻格有敌军：站立瞄准、朝向敌人（敌人没了 / 自己走了恢复平时姿势）；cell = 敌人所在的世界格或 null
  function setThreat(id, cell, wpn) {
    const u = units.find(o => o.spec.id === id && !o.dying); if (!u || !u.actors) return;
    if (wpn && !u.path && !u.atk) for (const a of u.actors) if (a.setWeapon) { const ch = a.weapon !== wpn; a.setWeapon(wpn, true); if (ch && a.mode === 'aim') a.mode = ''; }   // 已经在瞄准时换了武器：清掉 mode，让下面的 setMode('aim') 按新武器重播片段   // 1.83 反坦克兵：瞄准对象是步兵 / 反坦克兵就拿步枪，是车辆（且有弹）就拿火箭筒；下面 setMode('aim') 会按这把武器播片段
    const was = !!u.threat; u.threat = cell ? [...cell] : null;
    if (u.path || u.atk) return;
    if (cell) { u.yaw = Math.atan2(cell[0] * 2 - u.x, cell[1] * 2 - u.z); for (const a of u.actors) if (a.mode !== 'aim') a.setMode('aim'); syncUnit(u); }
    else if (was) for (const a of u.actors) a.setMode(state.infPose);
  }
  // 1.22 释放炮塔锁定：目标被歼灭后，坦克 / 自行火炮的炮塔缓缓回正（没歼灭就继续朝着，直到下次移动）
  // 1.83 反坦克兵当前手里的武器（'rifle' | 'launcher'）：存档读回 / 同步时用；移动中不动（开始移动已经换回火箭筒）
  function setWeapon(id, wpn) { const u = units.find(o => o.spec.id === id && !o.dying); if (!u || !u.actors || u.path) return; for (const a of u.actors) if (a.setWeapon) a.setWeapon(wpn); }
  function releaseAim(id) { const u = units.find(o => o.spec.id === id && !o.dying); if (u) u.aimLock = false; }
  // 1.21 多管火箭车：射程环里有敌人就自动架起炮箱、转向最近的那个（敌人跑了也不自动收，下次行驶时才收）。cell = 目标的世界格
  function readyArt(id, cell) {
    const u = units.find(o => o.spec.id === id && !o.dying); if (!u || !u.model || !u.model.ready || u.path || u.atk || (u.fireQ | 0) > 0) return;
    let yaw = Math.atan2(cell[0] * 2 - u.x, cell[1] * 2 - u.z) - u.yaw; yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
    u.model.ready(yaw * 180 / Math.PI); u.aimLock = true; u.fireBusy = true;
  }
  // 1.20 运输车开车门：后门张开 0.3 秒 → 全开那一刻回调 onOpen（装载 = 步兵缩进去 / 卸载 = 步兵走出来）→ 停 hold 秒 → 关门 0.3 秒 → onDone。没有门的模型直接回调。
  function openDoors(id, {onOpen, onDone, hold = .55} = {}) {
    const u = unitById(id);
    if (!u || !u.model || !u.model.setDoors) { if (onOpen) onOpen(); if (onDone) onDone(); return false; }
    u.doorAnim = {t: 0, hold, manual: hold === 'manual', rel: false, opened: false, closing: false, ct: 0, onOpen: onOpen || null, onDone: onDone || null}; return true;
  }
  function closeDoors(id) { const u = unitById(id); if (u && u.doorAnim) u.doorAnim.rel = true; }
  // 1.23 车尾门：运输车的车体框（模型局部坐标 × 缩放）。局部 +z = 车头方向，+x = 车右；rear = 车尾面（负值）、front = 车头面、hw = 半宽。
  function vehFrame(a) {
    const k = a.baseScale, b = a.lbox, y = a.yaw, s = Math.sin(y), c = Math.cos(y);
    return {px: a.x, pz: a.z, f: [s, c], r: [c, -s], rear: b.min.z * k, front: b.max.z * k, hw: Math.max(-b.min.x, b.max.x) * k};
  }
  const vfW = (fr, lx, lz) => [fr.px + fr.r[0] * lx + fr.f[0] * lz, fr.pz + fr.r[1] * lx + fr.f[1] * lz];
  const vfL = (fr, p) => { const dx = p[0] - fr.px, dz = p[1] - fr.pz; return [dx * fr.r[0] + dz * fr.r[1], dx * fr.f[0] + dz * fr.f[1]]; };
  // 绕过车体的路线：从世界点 p0 走到 p1，不穿过（外扩 m 的）车体矩形；候选 = 直走 / 绕左右两侧的车尾角 / 车头角，取最短的合格者。返回中间点（世界坐标，不含 p0 p1）
  function routeAround(fr, p0, p1, m = .4) {
    const X = fr.hw + m, Zr = fr.rear - m, Zf = fr.front + m, e = .03, a = vfL(fr, p0), b = vfL(fr, p1);
    const hits = (p, q) => {   // 线段是否穿过收缩后的矩形（Liang–Barsky）
      let t0 = 0, t1 = 1; const d = [q[0] - p[0], q[1] - p[1]], lo = [-X + e, Zr + e], hi = [X - e, Zf - e];
      for (let i = 0; i < 2; i++) {
        if (Math.abs(d[i]) < 1e-9) { if (p[i] < lo[i] || p[i] > hi[i]) return false; }
        else { let u0 = (lo[i] - p[i]) / d[i], u1 = (hi[i] - p[i]) / d[i]; if (u0 > u1) [u0, u1] = [u1, u0]; t0 = Math.max(t0, u0); t1 = Math.min(t1, u1); if (t0 > t1) return false; }
      }
      return true;
    };
    const cands = [[]]; for (const s of [1, -1]) { const RC = [s * X, Zr], FC = [s * X, Zf]; cands.push([RC], [FC], [RC, FC], [FC, RC]); }
    let best = null, bl = 1e9;
    for (const c of cands) { const pts = [a, ...c, b]; let ok = true, len = 0; for (let i = 0; i < pts.length - 1; i++) { if (hits(pts[i], pts[i + 1])) { ok = false; break; } len += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]); } if (ok && len < bl) { bl = len; best = c; } }
    return (best || []).map(c => vfW(fr, c[0], c[1]));
  }
  const rearDoor = fr => vfW(fr, 0, fr.rear - .4), rearInside = fr => vfW(fr, 0, fr.rear + (fr.front - fr.rear) * .2);
  function walkPoints(u, pts, onDone, {onPoint, endCell} = {}) { u.walk = {pts, i: 0, onDone: onDone || null, onPoint: onPoint || null, endCell: endCell || null}; }
  // 1.23 步兵装载：走到车旁（cells = 路线，最后一格是运输车旁边那格，不进车格）→ 绕到车尾 → 车尾门张开 → 步兵走进车厢（缩小消失）→ 关门。anim=false 直接收进车里
  function loadInto(id, apcId, cells, {anim = true, onDone} = {}) {
    const u = unitById(id), a = unitById(apcId);
    if (!u || !a || !u.actors) { if (u) removeUnit(id, false); if (onDone) onDone(); return; }
    const go = () => {
      if (!anim) { removeUnit(id, false); if (onDone) onDone(); return; }
      const fr = vehFrame(a), D = rearDoor(fr), E = rearInside(fr);
      const wps = [...routeAround(fr, [u.x, u.z], D), D];
      walkPoints(u, wps, () => {
        if (!openDoors(apcId, {hold: 'manual', onDone, onOpen: () => walkPoints(u, [E], () => { removeUnit(id, true); closeDoors(apcId); })})) { removeUnit(id, true); }
      });
    };
    if (cells.length >= 2) moveAlong(u, cells, go); else go();
  }
  // 1.23 步兵卸载：车尾门张开 → 步兵从车厢走出到车尾 → 关门 → 绕过车体走到所选格。spec.c = 运输车所在世界格；anim=false 直接出现在目标格
  function unloadFrom(apcId, spec, to, {anim = true, onDone} = {}) {
    const a = unitById(apcId);
    if (!a || !anim) { const w = api.addUnit({...spec, c: to}); if (onDone) onDone(w); return; }
    const fr = vehFrame(a), D = rearDoor(fr), E = rearInside(fr), T = standPos(to[0], to[1]);
    openDoors(apcId, {hold: 'manual', onDone: () => { if (onDone) onDone(); }, onOpen: () => {
      const w = api.addUnit(spec); w.x = E[0]; w.z = E[1]; w.yaw = a.yaw + Math.PI; syncUnit(w);
      walkPoints(w, [D, ...routeAround(fr, D, T), T], null, {onPoint: i => { if (i === 0) closeDoors(apcId); }, endCell: to});
    }});
  }
  function placeAt(u, cell) {   // 0.68：撤销移动时把单位瞬间放回原格（不播走位动画）
    u.path = null; u.onArrive = null; u.cell = [...cell]; [u.x, u.z] = standPos(cell[0], cell[1]);
    u.baseY = groundY(cell[0], cell[1], u); u.curY = u.baseY; refreshBuildings(); syncUnit(u);
  }
  // 蓝格呼吸（0.68，GBA 高战 2 的味道）：整片一起慢慢明暗，透明度只在 .24–.46 之间摆，底下的地形一直看得清；返回「现在有没有蓝格」，主循环据此保持约 30 帧/秒出帧
  let dimK = 1, lastPulseT = 0;
  function pulseRange(t) {   // 每个 rAF 调一次；返回「现在还需要继续出帧」：有格子，或者压暗还没缓回来
    const dt = Math.min(.1, Math.max(0, t - lastPulseT)); lastPulseT = t;
    const on = hl.children.length > 0 && hl.visible, want = on ? .78 : 1;
    if (Math.abs(dimK - want) > .002) { dimK += (want - dimK) * Math.min(1, dt * 9); if (Math.abs(dimK - want) <= .002) dimK = want; sun.intensity = 3 * dimK; hemi.intensity = 1.7 * dimK; }
    if (on) tileU.uTime.value = t;
    return on || dimK !== 1;
  }
  function moveAlong(u, cells, onArrive) {   // cells：世界格路线，第一格 = 单位现在的格；原地（只有一格）直接回调
    u.rangeCells = null; deselect();
    if (cells.length < 2) { if (onArrive) onArrive(u); return true; }
    u.path = cells; u.dist = 0; u.stepAcc = 0; u.curY = groundY(u.cell[0], u.cell[1], u); u.onArrive = onArrive || null;
    if (onMove) onMove('start', u);
    refreshBuildings(); return true;
  }
  function canMoveTo(u, cell) { const R = u.reach || reachable(u), k = key(cell[0], cell[1]); return R.dist.has(k) && k !== R.start && !R.occ.has(k); }
  function pathTo(u, cell) { const R = u.reach || reachable(u); const out = []; let k = key(cell[0], cell[1]); while (k && k !== R.start) { out.push(k.split(',').map(Number)); const p = R.prev.get(k); k = p ? key(p[0], p[1]) : null; } out.push([...u.cell]); return out.reverse(); }
  function moveTo(u, cell) {
    if (!canMoveTo(u, cell)) return false;
    u.path = pathTo(u, cell); u.dist = 0; u.stepAcc = 0; u.curY = groundY(u.cell[0], u.cell[1], u);
    if (onMove) onMove('start', u);
    clearHighlights(); refreshBuildings(); return true;
  }
  let treeEasing = false;
  function update(dt, camAngle) {
    let moving = false, info = null; const arrivals = [];
    for (const u of units) {
      if (!u.path) continue; moving = true;
      const px = u.x, pz = u.z, pyaw = u.yaw;
      let spd = SPEED[tkey(u)];
      if (u.actors) {   // 步兵：跑 = 世界速度不变、按脚步节奏换算播放速率；走 = 速度降到走路步幅的 1.6 倍
        const gait = state.infGait, clip = u.actors[0].clip(gait), sc = u.baseScale;
        spd = gait === 'run' ? SPEED.inf : clip.speed * sc * 1.6;
        const rate = Math.min(3, spd / (clip.speed * sc));
        for (const a of u.actors) { if (a.mode !== gait) a.setMode(gait); a.advance(dt, rate); }
      }
      if (onMove) { const per = u.actors ? (state.infGait === 'run' ? 3.8 : 3.0) : 6.5; u.stepAcc = (u.stepAcc || 0) + spd * dt; const stride = spd / per; for (let n = 0; n < 3 && u.stepAcc >= stride; n++) { u.stepAcc -= stride; onMove('step', u); } }
      const total = (u.path.length - 1) * 2; u.dist += spd * dt;
      const d = Math.min(u.dist, total), i = Math.min(Math.floor(d / 2), u.path.length - 2), f = (d - i * 2) / 2;
      const a = u.path[i], b = u.path[i + 1];
      const pt = (c, idx) => (idx === 0 || idx === u.path.length - 1) ? standPos(c[0], c[1]) : [c[0] * 2, c[1] * 2];
      const pa = pt(a, i), pb = pt(b, i + 1);
      u.x = pa[0] + (pb[0] - pa[0]) * f; u.z = pa[1] + (pb[1] - pa[1]) * f;
      const ya = groundY(a[0], a[1], u), yb = groundY(b[0], b[1], u); u.curY = ya + (yb - ya) * (f * f * (3 - 2 * f));
      { const bg = bridgeByCell.get(Math.round(u.x / 2) + ',' + Math.round(u.z / 2)), by = bg ? getBridgeSurfaceY(bg, u.x, u.z) : null; if (by !== null) u.curY = by; }   // 行进中走在桥上：逐帧取脚下的真实桥面高度（含桥头斜坡）
      let dy = Math.atan2(b[0] - a[0], b[1] - a[1]) - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      u.yaw += Math.max(-10 * dt, Math.min(10 * dt, dy));
      if (u.spec.k === 'tank' || u.spec.k === 'art') {   // 履带：走过的距离换成模型单位；转向时左右差速（yaw 增大 = 向左转 → 右履带多走）。自行火炮 1.07 起和坦克同一套
        const ds = Math.hypot(u.x - px, u.z - pz) / u.baseScale, arc = (u.yaw - pyaw) * (u.spec.k === 'art' && !u.spec.type ? ART_GAUGE : TRACK_GAUGE[u.spec.type]) / 2;
        u.model.advanceMotion(ds - arc, ds + arc); u.aimLock = false;
      }
      if (u.dist >= total && u.model && u.model.settle) u.model.settle();   // 1.16 轮式：到格后前轮回正
      if (u.dist >= total) {
        if (onMove) onMove('end', u);
        u.cell = [...u.path[u.path.length - 1]]; u.path = null; if (u.actors) for (const a of u.actors) a.setMode(restMode(u)); [u.x, u.z] = standPos(u.cell[0], u.cell[1]); u.baseY = groundY(u.cell[0], u.cell[1], u); refreshBuildings();
        if (state.selected === u) deselect();
        if (u.onArrive) arrivals.push(u);
      }
      syncUnit(u);
    }
    for (const u of arrivals) { const cb = u.onArrive; u.onArrive = null; cb(u); }
    for (const u of units) if (u.actors) { let b = false; for (const a of u.actors) if (a.update(dt)) b = true; u.fireBusy = b; if (b) moving = true; }   // 步兵开火动画
    for (const u of units) if (u.spec.k === 'tank' || u.spec.k === 'art') {                                       // 坦克 / 自行火炮：排队的炮击逐发开，特效播放期间保持渲染
      const m = u.model; if ((u.fireQ | 0) <= 0 && !m.fireState().active) { u.fireBusy = false; continue; }
      if ((u.fireQ | 0) > 0 && !m.fireState().active && m.fire()) {
        u.fireQ--; if (u.fireSnd && onFire) { onFire(u.fireSnd, 0); u.fireSnd = null; }
        if (u.spec.k === 'art' && m.salvo && u.atk && u.atk.tgt) u.atk.shell = true;   // 1.17 火箭车：落点由下面的齐射逻辑安排
        else if (u.spec.k === 'art' && u.atk && u.atk.tgt && !u.atk.shell) {   // 1.08 间接火力：炮口开火那一刻放炮弹，沿抛物线飞向目标格，落地爆炸；攻击要等爆炸闪过才算放完（见下面的放完检测）
          const T = u.atk.tgt, o = m.fireState().origin, atk = u.atk; atk.shell = true;
          shellFx.launch(new THREE.Vector3(o[0], o[1], o[2]), new THREE.Vector3(T.x, (T.baseY || 0) + .5, T.z), {onLand: () => { atk.landAt = atk.t; }});
        }
      }
      m.updateFire(dt); u.fireBusy = m.fireState().active || u.fireQ > 0; if (u.fireBusy) moving = true;
      if (m.salvo && u.atk && u.atk.tgt) {   // 1.17 火箭车齐射：每发火箭从自己的管口出发，沿抛物线飞向目标格里随机一点，落地爆炸；八发全炸完 = 落地（攻击才算放完）
        const atk = u.atk, T = atk.tgt; atk.shell = true; atk.salvo = true;
        for (const sh of m.takeShots()) {
          const a = Math.random() * Math.PI * 2, r = Math.random() * .75; atk.nShot = (atk.nShot || 0) + 1;
          shellFx.launch(new THREE.Vector3(sh.origin[0], sh.origin[1], sh.origin[2]), new THREE.Vector3(T.x + Math.cos(a) * r, (T.baseY || 0) + .5, T.z + Math.sin(a) * r), {muzzle: false, onLand: () => { atk.nLand = (atk.nLand || 0) + 1; }});
        }
        if (m.salvoDone() && (atk.nLand | 0) >= (atk.nShot | 0) && atk.landAt === undefined) atk.landAt = atk.t;
      }
    }
    if (shellFx.update(dt)) moving = true;   // 炮弹 / 爆炸特效播放期间保持出帧
    // 0.70：攻击放完检测 + 死亡缩小
    { const done = [], gone = [];
      for (const u of units) {
        if (u.atk) { u.atk.t += dt; moving = true; if ((u.atk.t > .45 && !u.fireBusy && (!u.atk.shell || (u.atk.landAt !== undefined && u.atk.t - u.atk.landAt > .22))) || u.atk.t > (u.atk.salvo ? 12 : 5)) done.push(u); }
        if (u.dying) { u.dying.t += dt; moving = true; const k = Math.min(1, Math.max(0, u.dying.t - (u.dying.lead || 0)) / .5); u.holder.scale.setScalar(Math.max(.001, u.baseScale * (1 - k * k))); if (k >= 1) gone.push(u); }
      }
      for (const u of done) { if (u.actors) for (const a of u.actors) a.setMode(restMode(u)); if (!(u.model && u.model._aim)) u.aimLock = false; /* 1.23 坦克 / 侦察车 / 自行火炮：攻击完保持炮口朝向，目标歼灭才由 releaseAim 回正 */ const cb = u.atk.onDone; u.atk = null; cb(); }
      for (const u of gone) disposeUnit(u);
    }
    for (const u of units) if (u.grayK !== u.grayT) {   // 变灰 / 复色：0.25 秒缓动
      u.grayK += (u.grayT - u.grayK) * Math.min(1, dt * 14); if (Math.abs(u.grayK - u.grayT) < .01) u.grayK = u.grayT;
      if (u.grayMats) for (const m of u.grayMats) setMatGray(m, u.grayK);
      const a = u.actors && u.actors[0]; if (a && a.unit) a.unit.userData.gray = u.grayK; moving = true;
    }
    for (const u of units) {   // 2.11 让位缓动
      const [tx, tz] = backTarget(u), ox = u.bx || 0, oz = u.bz || 0;
      if (Math.abs(tx - ox) < 1e-4 && Math.abs(tz - oz) < 1e-4) continue;
      const k = Math.min(1, dt * 8); u.bx = Math.abs(tx - ox) < .004 ? tx : ox + (tx - ox) * k; u.bz = Math.abs(tz - oz) < .004 ? tz : oz + (tz - oz) * k;
      syncUnit(u); moving = true;
    }
    for (const u of units) if (u.model && u.model._aim && !u.aimLock && !u.atk && !u.dying && !u.scanning) {   // 1.21 开始移动后炮塔 / 炮管缓缓转回正前（坦克 / 自行火炮），不再保持开火时的朝向
      const am = u.model._aim, rest = u.spec.k === 'art' ? state.artElev : 0, sy = Math.max(-240 * dt, Math.min(240 * dt, -am.yaw)), se = Math.max(-120 * dt, Math.min(120 * dt, rest - am.el));
      if (Math.abs(am.yaw) > .05 || Math.abs(am.el - rest) > .05) { u.model.setAim(am.yaw + sy, am.el + se); moving = true; }
    }
    for (const u of units) if (u.doorAnim) {   // 1.20 车门动画（1.23：hold = 秒数自动关门，或 'manual' = 等 closeDoors）
      const d = u.doorAnim; d.t += dt; moving = true; const T = .3; let f;
      if (!d.closing) {
        f = Math.min(1, d.t / T);
        if (!d.opened && d.t >= T) { d.opened = true; if (d.onOpen) d.onOpen(); }
        if (d.opened && (d.manual ? d.rel : d.t >= T + d.hold)) { d.closing = true; d.ct = 0; }
      } else { d.ct += dt; f = Math.max(0, 1 - d.ct / T); }
      u.model.setDoors(f * f * (3 - 2 * f));
      if (d.closing && d.ct >= T) { u.model.setDoors(0); u.doorAnim = null; if (d.onDone) d.onDone(); }
    }
    for (const u of units) if (u.walk && u.actors) {   // 1.23 自由路线步行（装载 / 卸载绕车尾）：pts 是世界坐标点，不走格子路径
      const w = u.walk; moving = true;
      const gait = state.infGait, clip = u.actors[0].clip(gait), sc = u.baseScale, spd = gait === 'run' ? SPEED.inf : clip.speed * sc * 1.6, rate = Math.min(3, spd / (clip.speed * sc));
      for (const a of u.actors) { if (a.mode !== gait) a.setMode(gait); a.advance(dt, rate); }
      const tg = w.pts[w.i], dx = tg[0] - u.x, dz = tg[1] - u.z, dist = Math.hypot(dx, dz), step = spd * dt;
      let dy = Math.atan2(dx, dz) - u.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); if (dist > 1e-4) u.yaw += Math.max(-10 * dt, Math.min(10 * dt, dy));
      if (dist <= step) {
        u.x = tg[0]; u.z = tg[1]; if (w.onPoint) w.onPoint(w.i); w.i++;
        if (w.i >= w.pts.length) {
          u.walk = null; if (w.endCell) { u.cell = [...w.endCell]; [u.x, u.z] = standPos(u.cell[0], u.cell[1]); u.baseY = groundY(u.cell[0], u.cell[1], u); refreshBuildings(); }
          for (const a of u.actors) a.setMode(restMode(u)); syncUnit(u); if (w.onDone) w.onDone(u); continue;
        }
      } else { u.x += dx / dist * step; u.z += dz / dist * step; }
      syncUnit(u);
    }
    if (capFx.length && updateCaptureFx(dt)) moving = true;
    for (const v of capVis.values()) if (v.wipe && !capFx.length) capWipe(v);   // 镜头转了，擦除方向跟着转
    { const k = 1 - Math.exp(-12 * dt);
      for (const b of buildings) {
        let ch = false;
        for (const nd of b.acc) {
          const d = nd.userData, ex = d.tgt[0] - d.cur[0], ez = d.tgt[1] - d.cur[1];
          if (Math.abs(ex) + Math.abs(ez) > .004) { d.cur[0] += ex * k; d.cur[1] += ez * k; moving = true; } else { d.cur[0] = d.tgt[0]; d.cur[1] = d.tgt[1]; }
          if (nd.position.x !== d.cur[0] || nd.position.z !== d.cur[1]) { nd.position.set(d.cur[0], 0, d.cur[1]); ch = true; }
        }
        if (ch && !b.visual.userData.hqGlb) syncBuildingPerformance(b.visual);   // 性能版：部件 Group 位置变了要同步（只在真的变化的帧）
      }
    }
    if (moving || treeEasing) { info = refreshTrees(camAngle, dt); treeEasing = info.easing; if (treeEasing) moving = true; }
    return {moving, info};
  }
  // 屏幕射线 → 格坐标
  // 1.11 判定原则：点在哪个格子的「地面」范围内就算哪一格；山峰在画面上可以凸进北面的邻格，但不参与判定
  // （1.09 以前用山的站位面再求一次，点山北面平原格靠下的位置会被判成南边的山；1.10 改成按屏幕上看到的山，更糟，已撤回）。只有桥面比地面高，仍按桥面高度再取一次。
  const plane0 = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), _hit = new THREE.Vector3();
  function cellFromRay(ray) {
    if (!ray.intersectPlane(plane0, _hit)) return null;
    let cx = Math.round(_hit.x / 2), cz = Math.round(_hit.z / 2);
    for (const dy of [BRIDGE_SPEC.riverDeckY, BRIDGE_SPEC.seaDeckY]) {   // 桥面比地面高：按桥面高度再取一次，点桥时选中的是桥格而不是桥后面的格子
      if (!ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), -dy), _hit)) continue;
      const bx = Math.round(_hit.x / 2), bz = Math.round(_hit.z / 2);
      if (bridgeInfo.has(bx + ',' + bz)) { cx = bx; cz = bz; break; }
    }
    return [cx, cz];
  }

  // 待机动画（1.26 重写；整单位微动，不改几何）。战场里由 main.js 以约 15 帧/秒驱动（setIdle(true) 后），画质菜单里有开关，默认开。
  //  · 步兵：呼吸 + 每隔几秒一个小动作（转头张望 / 重心转移）；警戒中（u.threat）只呼吸、不转头、朝向不动；
  //  · 坦克 / 侦察车 / 运输车：怠速时车身极缓慢地起伏 + 排气口偶尔冒一缕细烟；坦克 / 侦察车炮塔缓扫；火炮炮管微摆；火箭车只有车身起伏和排气
  //  · 已行动（变灰）的单位静止；在屏幕外的单位不动；移动 / 开火 / 开门 / 步行中的单位不动
  //  · 炮塔需要回正时（开始移动、目标被歼灭）：缓扫暂停（u.scanning = false），回正到位后再用 2 秒淡入缓扫——回正期间不会和缓扫打架
  const PUFFS = [], puffGeo = new THREE.IcosahedronGeometry(1, 0);
  for (let i = 0; i < 48; i++) { const m = new THREE.Mesh(puffGeo, new THREE.MeshBasicMaterial({color: 0xcfd2d6, transparent: true, opacity: 0, depthWrite: false})); m.visible = false; m.frustumCulled = false; m.renderOrder = 5; scene.add(m); PUFFS.push({m, t0: -1}); }
  // 通用的一团烟：起点 (x,y,z)，life 秒内上升 rise、顺风漂 (dx,dz)，半径 r0→r1，最大不透明度 op，颜色 col
  function spawnPuff(x, y, z, t, o) {
    const p = PUFFS.find(q => q.t0 < 0); if (!p) return;
    p.x = x; p.y = y; p.z = z; p.t0 = t; p.life = o.life; p.r0 = o.r0; p.r1 = o.r1; p.rise = o.rise; p.dx = o.dx; p.dz = o.dz; p.op = o.op; p.m.material.color.setHex(o.col); p.m.visible = true;
  }
  function emitPuff(u, t) {   // 车辆排气：车尾后上方一缕淡烟
    const k = u.baseScale, b = u.lbox, s = Math.sin(u.yaw), c = Math.cos(u.yaw), lx = Math.max(-b.min.x, b.max.x) * .55 * (u.phase % 2 < 1 ? 1 : -1), lz = b.min.z * .95;
    spawnPuff(u.x + c * lx * k + s * lz * k, u.baseY + b.max.y * k * 1.0, u.z - s * lx * k + c * lz * k, t, {life: 1.7, r0: .12, r1: .42, rise: .7, dx: .15, dz: .08, op: .7, col: 0xcfd2d6});
  }
  function stepPuffs(t) {
    for (const p of PUFFS) if (p.t0 >= 0) {
      const a = (t - p.t0) / p.life; if (a >= 1) { p.t0 = -1; p.m.visible = false; continue; }
      p.m.position.set(p.x + a * p.dx, p.y + a * p.rise, p.z + a * p.dz); p.m.scale.setScalar(p.r0 + (p.r1 - p.r0) * a); p.m.material.opacity = p.op * (1 - a) * Math.min(1, a * 6);
    }
  }
  // 1.28 建筑动画：① 兵工厂烟囱冒烟（有主的才冒；本回合生产过的冒得更勤更浓 = 全力生产）② 大小城市窗灯忽明忽暗（两组窗户各自慢速明灭，同一时刻只亮一部分，不闪）
  const builtNow = new Set(), tmpV = new THREE.Vector3();
  const glowMat = () => new THREE.MeshBasicMaterial({color: 0xffd27d, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide});
  function addBeacon(b, parent, at) {
    const core = new THREE.Mesh(new THREE.IcosahedronGeometry(.03, 1), new THREE.MeshBasicMaterial({color: 0xff3b30, transparent: true, opacity: 0, depthWrite: false})), halo = new THREE.Mesh(new THREE.IcosahedronGeometry(.1, 1), new THREE.MeshBasicMaterial({color: 0xff5a4a, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending}));
    for (const m of [core, halo]) { m.position.copy(at); m.userData.unitVisual = true; m.raycast = () => {}; m.renderOrder = 6; m.visible = false; parent.add(m); }
    b.beacon = {core, halo};
  }
  for (const b of buildings) {
    if (b.type === 'bld_hq' && b.visual.userData.hqGlb) addBeacon(b, b.visual.userData.hqGlb.body, new THREE.Vector3(.606, 1.58, -.45));
    else if (b.type === 'bld_dockyard' && b.visual.userData.hqGlb) addBeacon(b, b.visual, new THREE.Vector3(...DOCK_BEACON));
    else if (b.type === 'bld_airport' && b.visual.userData.hqGlb) addBeacon(b, b.visual, new THREE.Vector3(...AIRPORT_BEACON));
    else if (b.type === 'bld_factory') b.chimney = b.visual.getObjectByName('chimney_top') || null;
    else if (b.type === 'bld_city_small' || b.type === 'bld_city_large' || b.type === 'bld_hq') {
      const body = b.visual.getObjectByName('building'), win = body && body.userData.windows; if (!win || !win.length) continue;
      b.glow = []; b.hq = b.type === 'bld_hq'; b.large = b.type === 'bld_city_large';
      const bt = b.hq && body.getObjectByName('beacon_top');   // 1.29 总部屋顶通信塔的红色信号灯：小亮核 + 淡光晕，约 2.5 秒一闪
      if (bt) addBeacon(b, body, bt.position);
      // 1.30：总部 / 大城市的窗灯整栋一起亮一起灭（只有 1 组，大门玻璃 door 不透光）；小城市仍是两组交替明灭。
      // 大城市前面的两栋附楼小房子（userData.windows）各自挂一块窗灯在部件 Group 上，随附楼一起挪动 / 隐藏，亮灭跟主楼同步
      const groups = b.hq || b.large ? 1 : 2;
      const mkGlow = (parent, list) => {
        const pos = [], idx = []; let n = 0;
        list.forEach(w => { const e = (w.back ? -1 : 1) * .007, c = w.c + e, i0 = .012, u0 = w.u0 + i0, u1 = w.u1 - i0, v0 = w.v0 + i0, v1 = w.v1 - i0;
          const q = w.ax === 'z' ? [[u0, v0, c], [u1, v0, c], [u1, v1, c], [u0, v1, c]] : [[c, v0, u0], [c, v0, u1], [c, v1, u1], [c, v1, u0]];
          for (const v of q) pos.push(...v); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); n += 4; });
        const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
        const m = new THREE.Mesh(geo, glowMat()); m.userData.unitVisual = true; m.raycast = () => {}; m.renderOrder = 4; m.visible = false; parent.add(m); return m;
      };
      const lit = win.filter(w => !w.door);
      for (let g = 0; g < groups; g++) b.glow.push(mkGlow(body, groups === 1 ? lit : lit.filter((w, i) => i % 2 === g)));
      if (b.large) { b.glowAnnex = []; for (const p of b.acc || []) if (p.userData.windows && p.userData.windows.length) { const m = mkGlow(p, p.userData.windows); m.renderOrder = 4; b.glowAnnex.push(m); } }
    }
  }
  function animateBuildings(t) {
    for (const b of buildings) {
      const shown = b.visual.visible !== false;
      if (b.chimney && shown) {
        const owned = b.owner && b.owner !== 'neutral', busy = builtNow.has(b.cell[0] + ',' + b.cell[1]);
        if (owned) {
          if (b.nextSmoke === undefined) b.nextSmoke = t + (b.cell[0] * 0.37 + b.cell[1] * 0.23) % 1;
          if (t >= b.nextSmoke) {
            b.chimney.getWorldPosition(tmpV);
            spawnPuff(tmpV.x, tmpV.y, tmpV.z, t, busy ? {life: 3, r0: .14, r1: .55, rise: 1.8, dx: .7, dz: .15, op: .8, col: 0x6f7378} : {life: 2.6, r0: .1, r1: .42, rise: 1.4, dx: .5, dz: .1, op: .6, col: 0x9a9da2});
            b.nextSmoke = t + (busy ? .45 + .35 * Math.abs(Math.sin(t * 3.1 + b.cell[0])) : 1.1 + .7 * Math.abs(Math.sin(t * 2.3 + b.cell[1])));
          }
        }
      }
      if (b.glow) for (let g = 0; g < b.glow.length; g++) {
        const m = b.glow[g], ph = b.cell[0] * 1.7 + b.cell[1] * 2.9 + g * 2.4, x = Math.sin(t * (b.hq ? .7 : .8) + ph), lit = Math.max(0, Math.min(1, (x - (b.hq ? -.5 : .1)) / .45));   // 城市：周期约 8 秒、约 45% 的时间亮；总部：周期约 9 秒、约 65% 的时间亮，更稳更亮；边缘柔和
        m.material.opacity = (b.hq ? .95 : .8) * lit * lit * (3 - 2 * lit); m.visible = shown && m.material.opacity > .01;
        if (b.glowAnnex && g === 0) for (const a of b.glowAnnex) { a.material.opacity = m.material.opacity; a.visible = m.visible; }   // 1.30 附楼窗灯与主楼同步
      }
      const hq = b.visual.userData.hqGlb;
      if (hq) {   // 新总部窗灯：节奏同旧总部（周期约 9 秒、约 65% 的时间亮）
        const lit = Math.max(0, Math.min(1, (Math.sin(t * .7 + b.cell[0] * 1.7 + b.cell[1] * 2.9) + .5) / .45));
        hq.mat.emissiveIntensity = .95 * lit * lit * (3 - 2 * lit);
      }
      if (b.beacon) {
        const x = (t + b.cell[0] * .3) % 2.5, v = x < .6 ? Math.sin(Math.PI * x / .6) : 0;
        b.beacon.core.material.opacity = .3 + .7 * v; b.beacon.halo.material.opacity = .55 * v; b.beacon.core.visible = shown; b.beacon.halo.visible = shown && v > .02;
      }
    }
  }
  function neutralize(u) {
    const h = u.holder; h.scale.setScalar(u.baseScale); h.rotation.y = u.yaw; h.rotation.z = 0; h.position.y = groundY(u.cell[0], u.cell[1], u); u.ev = null;
  }
  function animate(t) {
    if (!state.idle) return;
    for (const u of units) {
      if (u.dying) continue;
      const ph = u.phase, h = u.holder, k = u.spec.k, am = u.model && u.model._aim;
      if (u.path || u.walk || u.atk || u.doorAnim) { u.scanning = false; u.idleOn = false; continue; }
      if (am && (u.aimLock || u.atk)) u.scanning = false;
      if (!h.visible) continue;
      if (u.grayT > 0) { if (u.idleOn) { neutralize(u); u.idleOn = false; } continue; }   // 已行动：静止
      u.idleOn = true; const s = u.baseScale, y0 = u.baseY;
      if (k === 'inf') {
        if (u.actors[0].glb) {   // 1.72 新步兵：待机 / 警戒动作由骨骼动画负责，holder 只管位置和朝向
          for (const a of u.actors) a.idleTick(t);
          h.scale.set(s, s, s); h.rotation.z = 0; h.rotation.y = u.yaw; h.position.y = y0; continue;
        }
        const alert = !!u.threat;
        let sy = 1 + (alert ? .012 : .022) * Math.sin(t * 2.6 + ph), yawOff = 0, rz = .02 * Math.sin(t * 1.1 + ph);   // 呼吸（胸口起伏）
        if (!alert) {
          if (u.evNext === undefined) u.evNext = t + (ph % 3.5);   // 第一次小动作最多等 3.5 秒（1.26 误写成 ph*2.5，序号大的单位要等几十秒）
          if (!u.ev) { if (t >= u.evNext) { const r = Math.abs(Math.sin(ph * 7.1 + t * 3.7)); u.ev = {k: r < .34 ? 'glance' : r < .67 ? 'shift' : 'stretch', t0: t, d: 1.7, dir: Math.cos(ph * 3.3 + t * 2.9) > 0 ? 1 : -1}; } }
          else { const pr = (t - u.ev.t0) / u.ev.d; if (pr >= 1) { u.ev = null; u.evNext = t + 1.2 + 3 * Math.abs(Math.sin(ph * 5 + t * 1.3)); } else { const env = Math.sin(Math.PI * pr); if (u.ev.k === 'glance') yawOff = u.ev.dir * .8 * env; else if (u.ev.k === 'shift') rz += u.ev.dir * .1 * env; else { sy += .05 * env; rz -= u.ev.dir * .03 * env; } } }
        } else u.ev = null;
        h.scale.set(s, s * sy, s); h.rotation.z = rz; h.rotation.y = u.yaw + (alert ? 0 : .09 * Math.sin(t * .5 + ph) + yawOff); h.position.y = y0;
      } else {
        // 怠速：车身起伏 + 轻微左右摇；每隔几秒「轰一下油门」（起伏加大、连冒两缕烟）。起伏只向上，不陷进地面
        let amp = .008, f = 3.2;
        if (!u.rev) { if (u.revNext === undefined) u.revNext = t + (ph % 4); if (t >= u.revNext) { u.rev = {t0: t, d: 1.3}; emitPuff(u, t); } }
        else { const pr = (t - u.rev.t0) / u.rev.d; if (pr >= 1) { u.rev = null; u.revNext = t + 3.5 + 4 * Math.abs(Math.sin(ph * 3 + t)); } else { const env = Math.sin(Math.PI * pr); amp += .012 * env; f += 3 * env; if (pr > .35 && !u.rev.puffed) { u.rev.puffed = true; emitPuff(u, t); } } }
        h.position.y = y0 + amp * (1 + Math.sin(t * f + ph)); h.rotation.z = .006 * Math.sin(t * 2.1 + ph * 1.3);
        if (am) {   // 炮塔 / 炮管缓扫（坦克 / 侦察车 / 自行火炮）：回正到位后才开始，2 秒淡入
          const rest = k === 'art' ? state.artElev : 0;
          if (!u.scanning) { if (!u.aimLock && Math.abs(am.yaw) < .6 && Math.abs(am.el - rest) < .6) { u.scanning = true; u.scanT0 = t; } }
          else { const env = Math.min(1, (t - u.scanT0) / 2); u.model.setAim(env * (k === 'art' ? 8 : 15) * Math.sin(t * (k === 'art' ? .55 : .7) + ph), rest + env * (k === 'art' ? 2 * Math.sin(t * 1 + ph) : 0)); }
        }
        if (u.puffAt === undefined) u.puffAt = t + 1 + (ph % 2);
        if (t >= u.puffAt) { emitPuff(u, t); u.puffAt = t + 1.4 + 1.6 * Math.abs(Math.sin(ph * 4 + t)); }
      }
    }
    animateBuildings(t); stepPuffs(t);
  }
  // 开关待机动画；关掉时所有单位回到静止姿势、烟散掉、炮塔由回正缓动慢慢转回正前
  function setIdle(on) {
    state.idle = !!on; wfx.u.uAct.value = on ? 1 : 0; if (on) return;
    for (const u of units) { u.scanning = false; if (u.idleOn) { neutralize(u); u.idleOn = false; } }
    for (const p of PUFFS) { p.t0 = -1; p.m.visible = false; }
    for (const b of buildings) { const hq = b.visual.userData.hqGlb; if (hq) hq.mat.emissiveIntensity = 0; if (b.glow) for (const m of b.glow.concat(b.glowAnnex || [])) { m.material.opacity = 0; m.visible = false; } if (b.beacon) { b.beacon.core.visible = false; b.beacon.halo.visible = false; } }
  }
  const setBuilt = list => { builtNow.clear(); for (const k of list) builtNow.add(k); };   // 本回合生产过的兵工厂（'x,y'）：冒烟更勤更浓


  // 1.34 水面：海 / 浅滩 / 断崖 / 河的几何都已换成「每个水格一个四边形」，水色和河的流向全部在着色器里算（water-fx.js：距离图 + 流向图）。
  // 河的流向：河格连成图，河尾接海 / 浅滩 / 断崖 = 入海口，水往入海口流；没有入海口就从北（z 小）往南流。
  const wfx = createWaterFx(water);
  const flow = {on: wfx.riverOn, vis: true, boxes: wfx.riverBoxes};
  // 由 main.js 约 30 帧/秒调用：河在镜头里且待机动画开着才返回 true（= 这一帧要重画）；没有河 / 河在屏幕外时仍然按需渲染
  function flowTick(t) { if (!flow.on || !state.idle || !flow.vis) return false; wfx.u.uTime.value = t; return true; }
  // waterTick 由 main.js 约 20 帧/秒调用：海在镜头里且待机动画开着才返回 true
  // 1.56 沼泽冒泡：main.js 约 25 帧/秒调用，待机动画开着才动
  const bubbles = createSwampBubbles({scene, cells: SWAMP, seed: dSeed});
  function swampTick(t) { const bent = (swampGlb ? swampGlb.bend(units, t) : false) | (desertGlb ? desertGlb.push(units, t) : false); if (!state.idle) { bubbles.hide(); return !!bent; } return !!(bubbles.tick(t) || bent); }
  function waterTick(t) { wfx.u.uTime.value = t; return wfx.on && state.idle && wfx.vis; }
  // 1.45 云影 / 1.46 随机天气（见 cloud-fx.js）：每局开战随机一种天气；cloudTick 推进云的时钟并返回「是否需要重画」（和「待机动画」开关无关，有自己的三档：关 / 自然 / 测试）；
  // cloudBegin / cloudEnd 只包住主画面那一次 render——兵工厂转台 / 详细面板用同一套材质画别的相机，强度必须为 0
  weather.reseed();
  const setCloud = mode => weather.setMode(mode);
  const cloudTick = t => weather.tick(t);
  // 1.52 光影增强（接触阴影 + 冷暖光，见 contact-fx.js），和云影一样只包住主画面
  const contact = createContactFx({scene, map: MAP, buildings, trees, hills, units, sun, hemi,
    noBlob: u => { const [cx, cz] = u.cell, k = cx + ',' + cz, t = water.typeAt(cx, cz); return !u.path && !bridgeInfo.has(k) && (hills.has(k) || SWAMP_SET.has(k) || SAND_SET.has(k) || t === 'river' || t === 'sea' || isCoast(cx, cz)); }});
  const precip = createPrecip({scene});
  let fxGlint = true, wet = false; const glintK = () => { wfx.u.uGlintK.value = fxGlint && !wet ? 1 : 0; };   // 雨雪天没有太阳，海面不反光
    const SNOW_AMT = .9, snowFix = (/[?&]snowk=([\d.]+)/.exec(location.search) || [])[1];   // 1.79 积雪量固定 90%（不再随时间涨）；调试：&snowk=1 改量
  const snowAmt = () => snowFix !== undefined ? +snowFix : SNOW_AMT;
  // 1.79 所有作战部队不积雪：材质标 noSnow，着色器活读。步兵 / 反坦克兵换 LOD、重建模型时会产生新材质，所以雪天里每隔十几帧把全部单位扫一遍补标
  const markNoSnow = () => { for (const u of units) u.holder.traverse(o => { if (o.isMesh && o.material) for (const m of [].concat(o.material)) if (m && !m.userData.noSnow) m.userData.noSnow = true; }); };
  let snowSweep = 0;
  const setPrecip = mode => { precip.setMode(mode); precipMode = mode; wet = mode !== 'off'; if (mode === 'snow') markNoSnow(); glintK(); }, precipTick = t => { CLOUD_U.uWet.value.y = t % 3600; if (precipMode === 'snow') { snowNow = snowAmt(); CLOUD_U.uSnow.value.y = t % 3600; if (++snowSweep % 12 === 0) markNoSnow(); } return precip.tick(t); };
  // 雨天换一套阴天光照：太阳很弱且偏冷（影子只剩淡淡一层），天光接管；只包住主画面，画完还原
  const RAIN = {sun: new THREE.Color(0xc4d2e6), sky: new THREE.Color(0xb9c8da), ground: new THREE.Color(0x4f5a60)};
  let precipMode = 'off', lit = null, snowNow = 0;
  const precipBegin = (camera, renderer) => {
    precip.begin(camera, sun.target.position, renderer);
    if (precipMode === 'snow') CLOUD_U.uSnow.value.x = snowNow || .9;
    if (precipMode !== 'rain') return;
    lit = [sun.intensity, hemi.intensity, sun.color.clone(), hemi.color.clone(), hemi.groundColor.clone()];
    sun.intensity *= .38; hemi.intensity *= 1.65; sun.color.copy(RAIN.sun); hemi.color.copy(RAIN.sky); hemi.groundColor.copy(RAIN.ground);
    CLOUD_U.uWet.value.x = 1;
  }, precipEnd = () => {
    precip.end(); CLOUD_U.uWet.value.x = 0; CLOUD_U.uSnow.value.x = 0;
    if (!lit) return;
    sun.intensity = lit[0]; hemi.intensity = lit[1]; sun.color.copy(lit[2]); hemi.color.copy(lit[3]); hemi.groundColor.copy(lit[4]); lit = null;
  };
  const setGlint = star => { wfx.u.uGlintStar.value = star ? 1 : 0; };
  const setFx = on => { contact.setOn(on); fxGlint = on; glintK(); };
  const cloudBegin = camera => {
    camera.updateMatrixWorld();
    const kd = Math.max(0, Math.min(1, (dimK - .72) / .28));   // 显示移动 / 攻击范围时整个场景已经压暗到 0.72，云影同步减弱，免得叠加变太脏
    CLOUD_U.uCloudCam.value.copy(camera.matrixWorld); contact.begin(.4 + .6 * kd);
    if (weather.active && !wet) { CLOUD_U.uCloudA.value.x = weather.master * (.35 + .65 * kd); }
  };
  const cloudEnd = () => { CLOUD_U.uCloudA.value.x = 0; contact.end(); };
  function setWaterStyle(i) { wfx.u.uStyle.value = i; }   // 1 现代·平滑 2 现代·卡通（河和海一起）

  // 单位级视锥剔除 + 网格级视锥剔除开关
  const _f = new THREE.Frustum(), _m = new THREE.Matrix4(), _s = new THREE.Sphere();
  let meshCulling = true;
  function setMeshCulling(flag) {
    if (flag === meshCulling) return; meshCulling = flag;
    scene.traverse(o => { if (o.isMesh) o.frustumCulled = flag; });
  }
  function cull(camera) {
    setMeshCulling(state.cull);
    if (!state.cull) { flow.vis = true; wfx.vis = true; for (const u of units) u.holder.visible = state.units; return {inView: units.length, total: units.length}; }
    camera.updateMatrixWorld();
    _m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _f.setFromProjectionMatrix(_m);
    flow.vis = flow.boxes.some(b => _f.intersectsBox(b));
    wfx.vis = wfx.boxes.some(b => _f.intersectsBox(b));   // 1.30 河在镜头外就不用为河流动画重画
    let n = 0;
    for (const u of units) {
      _s.center.set(u.holder.position.x, u.holder.position.y + .9, u.holder.position.z); _s.radius = CULL_R;
      const vis = _f.intersectsSphere(_s); u.holder.visible = state.units && vis; if (vis) n++;
    }
    return {inView: n, total: units.length};
  }

  // 树：林间空地（单位脚下让位）；默认"挤开"。55°俯视不存在镜头前方遮挡，所以没有前方让位
  const fadeMat = MAT_TERRAIN.clone(); fadeMat.transparent = true; fadeMat.opacity = .3; fadeMat.depthWrite = false;
  function setTreeMat(t, fade) {
    if (t.faded === fade) return; t.faded = fade;
    const own = glbTreeMats();
    t.obj.traverse(m => { if (m.isMesh) m.material = own ? (fade ? own.ghost : own.mat) : fade ? fadeMat : MAT_TERRAIN; });
  }
  // 树林合批（树林包性能版）：树静止时把"不透明、没被隐藏"的树按 3×3 地块分块合成少量 Mesh；
  // 有树在挤开缓动、或树被隐藏 / 变半透明时，签名变化就重建；缓动期间回到逐棵实时。半透明的树始终逐棵显示（材质不同，不进合批）。
  const foliage = trees.length ? createFoliage(scene, trees) : null;
  // 1.40 森林 / 沼泽细节档（0 原样 / 1 约 -29% 面 / 2 约 -48% ~ -57% 面）：森林区域整片重建（只在缩放跨档时发生一次），沼泽换挂另一份缓存好的模型
  let vegLod = 0;
  const setVegLod = L => {
    L = Math.max(0, Math.min(2, L | 0)); if (L === vegLod) return; vegLod = L;
    // 沼泽地表固定用最省的一档，不随缩放重建
  };
  function refreshTrees(camAngle, dt = 1) {
    const dx = Math.sin(camAngle), dz = Math.cos(camAngle), mode = state.treeMode;
    let cleared = 0, yielded = 0, faded = 0, moved = 0, easing = false;
    const k = dt >= 1 ? 1 : 1 - Math.exp(-14 * dt);
    for (const t of trees) {
      let st = 0, px = t.x, pz = t.z;   // st: 0 正常  1 隐藏  2 缩小  3 半透明
      if (state.units) for (const u of units) {
        const vx = t.x - u.x, vz = t.z - u.z;
        if (mode === 0) {
          if (Math.hypot(vx, vz) < 1.0) { st = 1; break; }
          continue;
        }
        const c = Math.cos(u.yaw), s2 = Math.sin(u.yaw), lx = vx * c - vz * s2, lz = vx * s2 + vz * c;
        const hx = u.fw / 2 + TRUNK_R + .06, hz = u.fl / 2 + TRUNK_R + .06;      // 只看树干：树冠可以盖住单位
        if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) continue;
        if (mode === 2) { st = 3; continue; }
        // 挤开：候选 = 推到侧边 / 推到前后端；优先选仍在本格内、位移最小的
        const sx = lx >= 0 ? 1 : -1, sz = lz >= 0 ? 1 : -1;
        const cands = [[sx * hx * 1.02, lz], [lx, sz * hz * 1.02]].map(([a, b]) => {
          const wx = u.x + a * c + b * s2, wz = u.z - a * s2 + b * c;
          return {wx, wz, d: Math.hypot(wx - t.x, wz - t.z), inCell: Math.abs(wx - t.hcx * 2) <= 1.05 && Math.abs(wz - t.hcz * 2) <= 1.05};
        });
        cands.sort((p1, p2) => (p2.inCell - p1.inCell) || (p1.d - p2.d));
        px = cands[0].wx; pz = cands[0].wz; moved++; break;
      }
      t.cx += (px - t.cx) * k; t.cz += (pz - t.cz) * k;
      if (Math.abs(px - t.cx) > .004 || Math.abs(pz - t.cz) > .004) easing = true; else { t.cx = px; t.cz = pz; }
      const o = t.obj; o.position.x = t.cx; o.position.z = t.cz;
      setTreeMat(t, st === 3);
      t.hidden = st === 1;
      if (st === 1) { o.visible = false; cleared++; }
      else { o.visible = true; scaleTree(o, t, state.treeK); if (st === 3) faded++; }
    }
    if (foliage) {   // 实例矩阵直接更新
      foliage.update(trees, state.treeK);
      for (const t of trees) t.obj.visible = t.faded && !t.hidden;
    }
    return {cleared, yielded, faded, moved, easing};
  }

  const api = {
    scene, units, trees, state, mountain, water, roadMerge, sunFollow, setShadowRadius, fitShadow, shadowRadius: () => shadowR, preset: mapPreset, get ground() { return ground; }, rings, groundY, baseY, surfaceY, mireDepth, MIRE,
    // 测试用：假定所有站在沼泽格上的单位已经停留了 n 个回合（引擎接入后由引擎按单位维护 mireTurns）
    setMireTurns(n) { for (const u of units) u.mireTurns = SWAMP_SET.has(u.cell.join(',')) ? n : 0; return this.apply(state.camA); },
    setOnFire: fn => { onFire = fn; }, setOnMove: fn => { onMove = fn; }, unitById, busy, fxStats: () => ({...shellFx.stats}), hlCount: name => name ? hl.children.filter(o => o.name === name).length : hl.children.length, showRange, showPreview, moveAlong, placeAt, openDoors, closeDoors, loadInto, unloadFrom, setThreat, setWeapon, readyArt, releaseAim, pulseRange, setHp, setHpView, setCapStyle, setBuildingOwner, setCaptureMarks, playCapture, showTargets, clearRange, playAttack, removeUnit,   // 0.67：引擎驱动的选中 / 范围 / 走位
    setActed,   // 0.65：按引擎单位 id 显示 / 取消「已行动」标记
    addUnit(spec) { const u = makeUnit(spec, units.length); units.push(u); this.apply(state.camA); return u; },   // 0.55：生产出的新单位（spec 同开局单位）；重排一次让它落到兵工厂上、建筑附楼让位
    TREE_LABELS, SIZE_LABELS, cycleOwner, setInfPose, fireInfantry, buildings, bldMap, animate, flowTick, flow, waterTick, swampTick, setWaterStyle, setFx, setGlint, setPrecip, precipTick, precipBegin, precipEnd, fxInfo: () => contact.info(), wfx, setUnitLod: setInfantryLod, unitLod: infantryLod, setMountainLod: setMtnLod, mountainLod: () => mtnLod, setVegLod, vegLod: () => vegLod, setVehicleLod: setVehLod, vehicleLod: () => vehLod, setCloud, cloudTick, cloudBegin, cloudEnd, cloudAmt: () => CLOUD_U.uCloudA.value.x, cloudInfo: () => weather.info(), setIdle, setBuilt, cull, update, select, deselect, canMoveTo, moveTo, cellFromRay, reachable, tkey, MOVE,
    beforeRender() {},
    apply(camAngle) { state.camA = camAngle; state.viewQuarter = (((Math.round((camAngle - .08 * Math.PI) / (Math.PI / 2))) % 4) + 4) % 4; if (state.sandbox !== lastSand || state.mtnK !== lastMtnK || state.floorTint !== lastTint) rebuildBoard(); syncMountains(); applyUnits(); rings.visible = state.rings && state.units; return refreshTrees(camAngle); },
    stats() {
      const visTri = o => { let n = 0; o.traverseVisible(m => { if (m.isMesh) { const g = m.geometry; n += (g.index ? g.index.count : g.attributes.position.count) / 3; } }); return Math.round(n); };
      const t = {buildings: buildings.reduce((n, b) => n + visTri(b.visual), 0), ground: triCount(ground), water: visTri(water.group), bridges: triCount(bridgeGroup), infantry: infantryTriCount(), roads: triCount(roads), desert: sand ? triCount(sand) : 0, swamp: marsh ? triCount(marsh) : 0, mountain: triCount(mountain), trees: trees.reduce((n, x) => n + visTri(x.obj), 0), units: units.reduce((n, u) => n + u.tris, 0)};
      t.total = t.buildings + t.ground + t.water + t.bridges + t.infantry + t.roads + t.desert + t.swamp + t.mountain + t.trees + t.units; return t;
    }
  };
  api.apply(0.08 * Math.PI);
  return api;
}
