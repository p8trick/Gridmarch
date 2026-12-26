import {t as tx} from '../../i18n/index.js';
import {planWater, validateLayout} from '../map-builder.js';

// 第一关：20×12，红蓝左右镜像（x → -1-x）。蓝方在西，红方在东。
// 一切都由 seed 决定（同一个 seed 永远生成同一张图），不同 seed 的图差别很大：
//   · 水域：中央大湖（大小不同）/ 不规则湖 / 左右各一池 / 贴着上缘或下缘的不规则海湾（0.84）/ 没有湖；矩形湖上有时横跨一座跨海桥
//   · 河流：每一侧可能有一条小河（0.84 起会拐弯、绕圈，不再只是竖线），河上一座公路桥
//   · 基地行号、城市位置、公路走向、山、沙漠、沼泽、树林
// 0.85 起：建筑 / 公路 / 河 / 起始部队只在西半边（蓝方）随机，再镜像到东半边（公平）；山 / 沙漠 / 沼泽 / 树林、两池 / 海湾各自独立生成，东西两边地形不再完全一致。
// 单位不在这里：开局单位、生产由规则引擎负责。
const key = (x, z) => x + ',' + z;
const rect = (x0, x1, z0, z1) => { const o = []; for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) o.push([x, z]); return o; };
const N4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const N8 = [...N4, [1, 1], [1, -1], [-1, 1], [-1, -1]];
const mir = x => -1 - x;
function mulberry32(a) { return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

export const LEVEL1 = {x: [-10, 9], z: [-6, 5]};

// 开局设定（0.40，【暂定】随时改）：每方起始资金与起始部队（引擎兵种 id，见 rules/data.js）。
// 资金：开局资金 0；第 1 天蓝方领一次收入（总部 + 2 兵工厂 = 3000）。起始部队只能用已有模型的兵种。
export const START = {funds: 0, army: []};   // 0.86：开局不再送随机单位，全靠自己在兵工厂生产（免得到处找不到）
export const TEST_ARMY = ['inf', 'inf', 'mech', 'tank'];   // 冒烟测试 / 调试用：网址加 &units=1 才会给每方这四个起始单位（以前的默认配置）

function build(seed, attempt, army = START.army, dock = true, airport = true) {
  const rnd = mulberry32(seed * 7919 + attempt * 104729 + 13);
  const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = arr => arr[Math.floor(rnd() * arr.length)];
  const [X0, X1] = LEVEL1.x, [Z0, Z1] = LEVEL1.z, board = rect(X0, X1, Z0, Z1);

  // ── 蓝方基地（西缘）：总部行号随机；两座兵工厂在它上下，三者共用正东那一格公路 ──
  const hz = ri(-3, 1), roadStart = [-8, hz];
  const WEST = [
    {type: 'bld_hq', cell: [-9, hz], owner: 'blue', name: '蓝总部'},
    {type: 'bld_factory', cell: [-8, hz - 1], owner: 'blue', name: '蓝兵工厂'},
    {type: 'bld_factory', cell: [-8, hz + 1], owner: 'blue', name: '蓝兵工厂'},
  ];
  const apron = new Set();   // 基地周围一圈保持空旷（出兵、转向的余地）：不长山、不长树、不挖水
  for (const b of WEST) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) apron.add(key(b.cell[0] + dx, b.cell[1] + dz));

  // ── 水域：湖（海岸交给 MT2 规划，西岸浅滩、东岸断崖）──
  const sea = new Set(), addSea = (x, z) => { sea.add(key(x, z)); sea.add(key(mir(x), z)); }, addSeaSide = (x, z, east) => sea.add(key(east ? mir(x) : x, z));   // addSea：左右镜像；addSeaSide：只加一侧（0.85 两池 / 海湾各自独立）
  const r0 = rnd(), lakeKind = r0 < .30 ? 'rect' : r0 < .50 ? 'blob' : r0 < .65 ? 'twin' : r0 < .90 ? 'edge' : 'none';   // 0.84：新增 edge（贴边海湾），各类占比重新分配
  let rectInfo = null;
  if (lakeKind === 'rect') {   // 居中的矩形湖：半宽 2–3，高 2–3
    const a = ri(2, 3), H = ri(2, 3), zt = H === 2 ? ri(-2, 0) : ri(-2, -1);
    for (let x = -a; x <= -1; x++) for (let z = zt; z < zt + H; z++) addSea(x, z);
    rectInfo = {a, H, zt};
  } else if (lakeKind === 'blob') {   // 不规则湖：从中线上一格长出来，左右镜像连成一片
    const zc = ri(-2, 0), cells = [[-1, zc]], target = ri(4, 7);
    for (let g = 0; cells.length < target && g < 80; g++) {
      const [x, z] = pick(cells), [dx, dz] = pick(N4), nx = x + dx, nz = z + dz;
      if (nx >= -4 && nx <= -1 && nz >= -3 && nz <= 1 && !cells.some(c => c[0] === nx && c[1] === nz)) cells.push([nx, nz]);
    }
    cells.forEach(([x, z]) => addSea(x, z));
  } else if (lakeKind === 'twin') {   // 中线两侧各一池（互不相连）；0.85：东西两池各自独立随机，大小 / 位置不再镜像一致
    for (const east of [false, true]) {
      const w = ri(2, 3), h = ri(2, 3), x0 = ri(-6, -3 - w + 1), z0 = ri(-4, 1);
      for (let x = x0; x < x0 + w; x++) for (let z = z0; z < z0 + h; z++) addSeaSide(x, z, east);
    }
  } else if (lakeKind === 'edge') {   // 0.84：贴着棋盘上缘或下缘的不规则海湾：从边缘一格长出来，深入不超过 1–3 行；0.85：东西两个海湾各自独立（形状、上缘还是下缘都可以不同）
    for (const east of [false, true]) {
      const zb = rnd() < .5 ? Z0 : Z1, depth = ri(1, 3), target = ri(5, 11), cells = [[ri(-7, -1), zb]];
      for (let g = 0; cells.length < target && g < 160; g++) {
        const [x, z] = pick(cells), [dx, dz] = pick(N4), nx = x + dx, nz = z + dz;
        if (nx >= -8 && nx <= -1 && nz >= Z0 && nz <= Z1 && Math.abs(nz - zb) <= depth && !apron.has(key(nx, nz)) && !cells.some(c => c[0] === nx && c[1] === nz)) cells.push([nx, nz]);
      }
      cells.forEach(([x, z]) => addSeaSide(x, z, east));
    }
  }
  const outside = [...rect(X0 - 1, X0 - 1, Z0 - 1, Z1 + 1), ...rect(X1 + 1, X1 + 1, Z0 - 1, Z1 + 1), ...rect(X0, X1, Z0 - 1, Z0 - 1), ...rect(X0, X1, Z1 + 1, Z1 + 1)];
  const preset = {
    get name() { return tx('map.level1'); }, x: [X0, X1], z: [Z0, Z1], seed: 7, levelSeed: seed,
    topology: {coastType: 'mixed', typeForCell: x => x < 0 ? 'shoal' : 'cliff', land: board.filter(c => !sea.has(key(...c))), outside},
    layout: {mountain: [], desert: [], swamp: [], roads: [], forest: {x: [0, -1], z: [0, -1]}, forestExtra: [], buildings: [], units: []},
    bridges: [],
  };
  let plan = planWater(preset);
  const isLand = (x, z) => x >= X0 && x <= X1 && z >= Z0 && z <= Z1 && plan.type.get(key(x, z)) === 'land';
  const west = (x, z) => x <= -1 && isLand(x, z) && isLand(mir(x), z);   // 0.85：东西两侧的水可以不一样，所以「蓝方这半边的格子」要连镜像那格也是陆地（对称的东西——建筑、公路、起始部队——才不会镜像到水里）
  const bld = new Set(WEST.map(b => key(...b.cell)));
  for (const b of WEST) if (!west(...b.cell)) throw Error('基地被水占了');

  // ── 河：西半边一条小河，会拐弯（0.84：随机走法 = 向下 / 偶尔横着走 1–3 格再向下，两次横走之间必须先向下走一格，不再只是竖线 + 偶尔一格侧移），
  //    中间一段笔直处架公路桥；整条河离海岸、棋盘外缘、基地都要有距离，且河不能自己贴自己（不相邻的两格至少隔一格，否则河会糊成一团）──
  const river = []; let bridgeA = null;
  if (rnd() < .75) for (let tries = 0; tries < 80 && !river.length; tries++) {   // 河的位置不合适（碰到水岸 / 基地 / 自己）就换一条再试
    const x0 = ri(-7, -3), len = ri(7, 11), z0 = ri(-5, -3), cand = [[x0, z0]];
    let run = 0, dir = 0, lastH = false;
    while (cand.length < len) {
      let [x, z] = cand[cand.length - 1];
      if (run > 0) { x += dir; run--; lastH = true; }
      else if (!lastH && rnd() < .38) { dir = x <= -6 ? 1 : x >= -3 ? -1 : pick([-1, 1]); run = ri(1, 3) - 1; x += dir; lastH = true; }
      else { z++; lastH = false; }
      if (x < -7 || x > -3 || z > Z1 - 1) break;
      cand.push([x, z]);
    }
    if (cand.length < 6) continue;
    const inR = new Set(cand.map(c => key(...c)));
    const selfTouch = cand.some((c, i) => cand.some((d, j) => j - i >= 3 && Math.max(Math.abs(c[0] - d[0]), Math.abs(c[1] - d[1])) < 2));
    const ok = !selfTouch && cand.every(([x, z]) => z > Z0 && z < Z1 && x > X0 && !apron.has(key(x, z)) && N8.every(([a, b]) => { const k = key(x + a, z + b); return inR.has(k) || (plan.type.get(k) === 'land' && plan.type.get(key(mir(x + a), z + b)) === 'land' && !bld.has(k)); }));
    const straight = cand.map((c, i) => i > 0 && i < cand.length - 1 && cand[i - 1][0] === c[0] && cand[i + 1][0] === c[0] && cand[i - 1][1] !== cand[i + 1][1] && west(c[0] - 1, c[1]) && west(c[0] + 1, c[1]) && !inR.has(key(c[0] - 1, c[1])) && !inR.has(key(c[0] + 1, c[1])) ? i : -1).filter(i => i >= 0);
    if (ok && straight.length) { river.push(...cand); bridgeA = river[pick(straight)]; }
  }
  const riverSet = new Set(river.map(c => key(...c)));
  const bridgeKey = bridgeA ? key(...bridgeA) : null;

  // ── 跨海桥：只有矩形湖，且湖的左右两岸在桥那一行都是"直岸"时才架（桥头要落在直岸上）──
  let bridgeB = null;
  if (rectInfo && rnd() < .85) {
    const {a, H, zt} = rectInfo, rows = rect(0, 0, zt, zt + H - 1).map(c => c[1]).sort(() => rnd() - .5);
    for (const r of rows) {
      const hw = plan.topo.recordAt(-a - 1, r), he = plan.topo.recordAt(a, r);
      if (hw.kind === 'straight' && he.kind === 'straight' && isLand(-a - 2, r) && isLand(a + 1, r)) { bridgeB = {row: r, a, cells: rect(-a - 1, a, r, r)}; break; }
    }
  }

  // ── 城市：随机位置，彼此 ≥3 格、离基地 ≥3 格；1 座大城市 + 3 座小城市（镜像后共 2 + 6）──
  const cityCells = [];
  const farFrom = (x, z, list, d) => list.every(([a, b]) => Math.max(Math.abs(a - x), Math.abs(b - z)) >= d);
  const cityOk = (x, z) => x <= -2 && west(x, z) && !apron.has(key(x, z)) && !riverSet.has(key(x, z)) && N4.every(([dx, dz]) => !riverSet.has(key(x + dx, z + dz))) &&
    farFrom(x, z, WEST.map(b => b.cell), 3) && farFrom(x, z, cityCells, 3) && !(bridgeB && Math.abs(z - bridgeB.row) <= 1 && x >= -bridgeB.a - 3);
  const placeCity = type => {
    for (let t = 0; t < 300; t++) { const x = ri(-7, -2), z = ri(-5, 4); if (cityOk(x, z)) { cityCells.push([x, z]); WEST.push({type, cell: [x, z], owner: 'neutral', name: type === 'bld_city_large' ? '大城市' : '小城市'}); bld.add(key(x, z)); return; } }
    throw Error('放不下城市');
  };
  placeCity('bld_city_large'); for (let i = 0; i < 3; i++) placeCity('bld_city_small');

  // ── 公路：带噪声和转弯惩罚的最短路，得到自然的弯曲；河格不可走，只有桥格可以 ──
  const noise = new Map(), nz = (x, z) => { const k = key(x, z); if (!noise.has(k)) noise.set(k, rnd() * 1.3); return noise.get(k); };
  const passable = (x, z) => west(x, z) && !bld.has(key(x, z)) && (!riverSet.has(key(x, z)) || key(x, z) === bridgeKey);
  function route(starts, goal) {
    const best = new Map(), prev = new Map(), pq = [];
    for (const [x, z] of starts) { best.set(key(x, z) + '|-1', 0); pq.push([0, x, z, -1]); }
    while (pq.length) {
      pq.sort((a, b) => a[0] - b[0]);
      const [d, x, z, dir] = pq.shift(), sk = key(x, z) + '|' + dir;
      if (d > best.get(sk)) continue;
      if (goal(x, z)) { const out = []; let k = sk; while (k) { const [c] = k.split('|'); out.push(c.split(',').map(Number)); k = prev.get(k); } return out; }
      for (let i = 0; i < 4; i++) {
        const nx = x + N4[i][0], nzz = z + N4[i][1];
        if (!passable(nx, nzz)) continue;
        const nd = d + 1 + nz(nx, nzz) + (dir >= 0 && dir !== i ? .35 : 0), nk = key(nx, nzz) + '|' + i;
        if (nd < (best.get(nk) ?? 1e9)) { best.set(nk, nd); prev.set(nk, sk); pq.push([nd, nx, nzz, i]); }
      }
    }
    return null;
  }
  const road = new Set([key(...roadStart)]);
  const addPath = p => { if (!p) throw Error('公路寻路失败'); for (const c of p) road.add(key(...c)); };
  // 两条贯穿中线的干线（x=-1 与镜像的 x=0 相接）：一条走北侧、一条走南侧，行号随机
  const crossRows = z => west(-1, z) && !bld.has(key(-1, z)) && !riverSet.has(key(-1, z));
  const north = rect(0, 0, Z0 + 1, -2).map(c => c[1]).filter(crossRows), south = rect(0, 0, 1, Z1 - 1).map(c => c[1]).filter(crossRows);
  if (!north.length || !south.length) throw Error('没有可通过中线的行');
  const zN = pick(north), zS = pick(south);
  addPath(route([roadStart], (x, z) => x === -1 && z === zN));
  addPath(route([roadStart], (x, z) => x === -1 && z === zS));
  const sideRoads = [];   // 桥两端必须有路接上
  if (bridgeA) sideRoads.push([bridgeA[0] - 1, bridgeA[1]], [bridgeA[0] + 1, bridgeA[1]]);
  if (bridgeB) sideRoads.push([-bridgeB.a - 2, bridgeB.row]);
  const pending = new Set(sideRoads.map(c => key(...c)));
  for (const c of sideRoads) {
    road.add(key(...c));
    if (N4.some(([dx, dz]) => { const k = key(c[0] + dx, c[1] + dz); return road.has(k) && !pending.has(k) && k !== bridgeKey; })) { pending.delete(key(...c)); continue; }
    addPath(route([c], (x, z) => road.has(key(x, z)) && !pending.has(key(x, z)) && !(x === c[0] && z === c[1]) && key(x, z) !== bridgeKey)); pending.delete(key(...c));
  }
  for (const b of WEST) {   // 每座建筑都要有公路挨着：没有就拉一条支路接到最近的路上
    const [cx, cz] = b.cell, nbrs = N4.map(([dx, dz]) => [cx + dx, cz + dz]).filter(([x, z]) => passable(x, z) && key(x, z) !== bridgeKey);
    if (nbrs.some(c => road.has(key(...c)))) continue;
    addPath(route(nbrs, (x, z) => road.has(key(x, z)) && key(x, z) !== bridgeKey));
  }
  if (bridgeKey) road.delete(bridgeKey);   // 桥格的路面由桥模型负责

  // ── 山、沙漠、沼泽、树：随机游走长出成片的簇。0.85：东西两半各自独立生成（东半边在「镜像坐标」里用同一套规则再长一遍，最后翻到东边），
  //    所以地形不再左右完全一致；公路 / 建筑 / 河 / 起始部队仍然镜像（公平），这些东西占的格子两边都当「已占用」，所以独立生成的地形不会压到它们 ──
  const nearBld = (x, z) => N4.some(([dx, dz]) => bld.has(key(x + dx, z + dz)));
  const nearRiver = (x, z) => N8.some(([dx, dz]) => riverSet.has(key(x + dx, z + dz)));
  const mirrorOf = k => { const [x, z] = k.split(',').map(Number); return key(mir(x), z); };
  const newFeat = () => ({mountain: new Set(), desert: new Set(), swamp: new Set(), forest: new Set(), forestSingle: new Set()});
  function genFeatures(east, other) {
    const F = newFeat(), {mountain, desert, swamp, forest, forestSingle} = F, Wf = east ? other : F, Ef = east ? F : other;
    const taken = k => mountain.has(k) || desert.has(k) || swamp.has(k) || forest.has(k) || forestSingle.has(k);
    const free = (x, z) => west(x, z) && !bld.has(key(x, z)) && !road.has(key(x, z)) && !apron.has(key(x, z)) && !riverSet.has(key(x, z)) && !nearBld(x, z) && !taken(key(x, z));
    const pool = () => board.filter(([x, z]) => free(x, z));
    function cluster(set, size, ok = () => true) {
      const cand = pool().filter(([x, z]) => ok(x, z)), start = pick(cand); if (!start) return [];
      const got = [start]; set.add(key(...start));
      for (let guard = 0; got.length < size && guard < 60; guard++) {
        const [x, z] = pick(got), [dx, dz] = pick(N4), nx = x + dx, nzz = z + dz;
        if (free(nx, nzz) && ok(nx, nzz)) { got.push([nx, nzz]); set.add(key(nx, nzz)); }
      }
      return got;
    }
    // 至少长出 min 格：起点选在太挤的地方长不够，就撤销换个起点再试
    function clusterMin(set, size, min, ok) {
      for (let t = 0; t < 12; t++) { const got = cluster(set, size, ok); if (got.length >= min) return true; got.forEach(c => set.delete(key(...c))); }
      return false;
    }
    // 山不能把地面部队的路彻底堵死：非山、非水、非河的格子（整张棋盘；河上只有桥格能走）必须保持连成一片。
    // 西半边的格子看西半边的山，东半边的格子（x ≥ 0）看东半边那组山的镜像坐标
    const connected = () => {
      const mtn = k => (+k.split(',')[0] <= -1 ? Wf.mountain.has(k) : Ef.mountain.has(mirrorOf(k)));
      const blocked = k => plan.type.get(k) === 'sea' || ((riverSet.has(k) || riverSet.has(mirrorOf(k))) && k !== bridgeKey && k !== mirrorOf(bridgeKey || '0,0')) || mtn(k);
      const cells = board.map(c => key(...c)).filter(k => !blocked(k));
      if (!cells.length) return false;
      const ok = new Set(cells), seen = new Set([cells[0]]), st = [cells[0]];
      while (st.length) { const [x, z] = st.pop().split(',').map(Number); for (const [dx, dz] of N4) { const k = key(x + dx, z + dz); if (ok.has(k) && !seen.has(k)) { seen.add(k); st.push(k); } } }
      return seen.size === ok.size;
    };
    // 沙漠 / 沼泽：整格自带地表的地块，要离水岸、河、棋盘外缘远一点（接缝只和草格相接），各一片（两侧的水都要躲开）
    const land2 = (x, z) => plan.type.get(key(x, z)) === 'land' && plan.type.get(key(mir(x), z)) === 'land';
    const calm = (x, z) => x > X0 && z > Z0 && z < Z1 && !nearRiver(x, z) && N8.concat([[0, 0]]).every(([dx, dz]) => land2(x + dx, z + dz));
    clusterMin(desert, 5 + Math.floor(rnd() * 4), 4, calm);
    clusterMin(swamp, 4 + Math.floor(rnd() * 3), 4, calm);
    for (let n = 0; n < 4; n++) {
      const snap = new Set(mountain); cluster(mountain, 2 + Math.floor(rnd() * 4), (x, z) => x > X0 && z > Z0 && z < Z1);   // 山不贴着棋盘外缘长
      if (!connected()) { mountain.clear(); for (const k of snap) mountain.add(k); }
    }
    for (let n = 0; n < 5; n++) cluster(forest, 3 + Math.floor(rnd() * 5));
    for (let n = 0; n < 3; n++) { const c = pick(pool()); if (c) forestSingle.add(key(...c)); }   // 孤立的单格树林（2–3 棵树）
    return F;
  }
  const FW = genFeatures(false, newFeat()), FE = genFeatures(true, FW);   // FW = 蓝方（西）这半边，FE = 红方（东）这半边（镜像坐标）
  const featOverlap = k => FW.mountain.has(k) || FW.desert.has(k) || FW.swamp.has(k) || FE.mountain.has(k) || FE.desert.has(k) || FE.swamp.has(k);   // 起始部队两侧都不能压

  // ── 起始部队：蓝方在总部周围 2–4 格内（不占基地一圈、不压山 / 沙漠 / 沼泽 / 河 / 桥），红方镜像 ──
  const hqCell = WEST[0].cell, startUnits = [];
  {
    const used = new Set(), bridgeBKeys = new Set((bridgeB ? bridgeB.cells : []).map(c => key(...c)));
    const ok = (x, z) => x <= -2 && west(x, z) && !bld.has(key(x, z)) && !apron.has(key(x, z)) && !featOverlap(key(x, z)) && !riverSet.has(key(x, z)) && key(x, z) !== bridgeKey && !bridgeBKeys.has(key(x, z));
    const cand = board.filter(([x, z]) => { const d = Math.max(Math.abs(x - hqCell[0]), Math.abs(z - hqCell[1])); return d >= 2 && d <= 4 && ok(x, z); })
      .map(c => [rnd(), c]).sort((a, b) => a[0] - b[0]).map(e => e[1]);
    for (const type of army) {
      const c = cand.find(([x, z]) => !used.has(key(x, z)));
      if (!c) throw Error('放不下起始部队'); used.add(key(...c)); startUnits.push({type, owner: 0, c});
    }
  }

  // ── 镜像到东半边，装配布局 ──
  const mirrorCells = set => [...set].flatMap(k => { const [x, z] = k.split(',').map(Number); return [[x, z], [mir(x), z]]; });
  const uniq = a => { const s = new Set(); return a.filter(c => !s.has(key(...c)) && s.add(key(...c))); };
  const L = preset.layout;
  const sides = pick2 => uniq([...[...FW[pick2[0]], ...(pick2[1] ? FW[pick2[1]] : [])].map(k => k.split(',').map(Number)), ...[...FE[pick2[0]], ...(pick2[1] ? FE[pick2[1]] : [])].map(k => { const [x, z] = k.split(',').map(Number); return [mir(x), z]; })]);   // 西半边原样 + 东半边（镜像坐标）翻过去
  L.roads = uniq(mirrorCells(road)); L.mountain = sides(['mountain']); L.desert = sides(['desert']); L.swamp = sides(['swamp']);
  L.forestExtra = sides(['forest', 'forestSingle']);
  L.buildings = WEST.flatMap(b => b.owner === 'neutral' ? [b, {...b, cell: [mir(b.cell[0]), b.cell[1]]}]
    : [b, {...b, cell: [mir(b.cell[0]), b.cell[1]], owner: 'red', name: b.name.replace('蓝', '红')}]);
  if (river.length) { preset.river = uniq(mirrorCells(riverSet)); preset.bridges.push({type: 'A', cells: [bridgeA], rotation: 0}, {type: 'A', cells: [[mir(bridgeA[0]), bridgeA[1]]], rotation: 0}); }
  if (bridgeB) preset.bridges.push({type: 'B', cells: bridgeB.cells, rotation: 0});
  preset.start = {funds: [START.funds, START.funds], units: [...startUnits, ...startUnits.map(u => ({type: u.type, owner: 1, c: [mir(u.c[0]), u.c[1]]}))]};
  preset.weather = {mode: 'random'};   // 1.80 这一关的天气：随机（默认概率 晴 76 / 雨 16 / 雪 8，前 2 天晴，恶劣天气后一天晴）。冬季战场之类写 {mode: 'fixed', kind: 'snow'}；也可带 probs / firstClearDays / noConsecutive
  preset.stats = {lake: lakeKind, roads: L.roads.length, mountain: L.mountain.length, desert: L.desert.length, swamp: L.swamp.length, forest: L.forestExtra.length, river: (preset.river || []).length, bridges: preset.bridges.length, buildings: L.buildings.length};
  if (L.mountain.length < 8 || L.forestExtra.length < 14 || FW.desert.size < 4 || FW.swamp.size < 4 || FE.desert.size < 4 || FE.swamp.size < 4) throw Error('随机结果太稀疏，重试');
  // ── 船坞（2.04）：有海才放，东西各一座中立船坞，挑离自家总部最近的直岸格（不用随机数，同一种子的其它地形和以前完全一样）──
  if (dock && sea.size) {
    const busy = new Set((bridgeB ? bridgeB.cells : []).flatMap(c => [c, ...N4.map(([a, b]) => [c[0] + a, c[1] + b])]).map(c => key(...c)));
    const ok = (x, z) => { const t = plan.type.get(key(x, z)); return (t === 'shoal' || t === 'cliff') && plan.topo.recordAt(x, z).kind === 'straight' && !busy.has(key(x, z)) && !apron.has(key(x, z)) && !apron.has(key(mir(x), z)) && N4.some(([a, b]) => plan.type.get(key(x + a, z + b)) === 'sea'); };
    const dist = ([x, z]) => Math.abs((x < 0 ? x : mir(x)) - WEST[0].cell[0]) + Math.abs(z - hz);
    const pool = east => board.filter(([x, z]) => (east ? x >= 0 : x < 0) && ok(x, z)).sort((a, b) => dist(a) - dist(b) || a[1] - b[1] || a[0] - b[0]);
    const W = pool(false), E = pool(true), pair = W.find(c => ok(mir(c[0]), c[1]));   // 两边对称的水域就用镜像位置
    const docks = pair ? [pair, [mir(pair[0]), pair[1]]] : W.length && E.length ? [W[0], E[0]] : [];
    for (const cell of docks) L.buildings.push({type: 'bld_dockyard', cell, owner: 'neutral', name: '船坞'});
  }
  // ── 机场（2.05）：每张图东西各一座中立机场。挑空草地：优先挨公路、离自家总部约 4 格；两边都空就用镜像位置。实在没有空地才占树林（同样不用随机数）──
  if (airport) {
    const has = list => new Set(list.map(c => key(...c)));
    const solid = has([...L.mountain, ...L.desert, ...L.swamp, ...L.buildings.map(b => b.cell), ...preset.start.units.map(u => u.c), ...(preset.river || []), ...preset.bridges.flatMap(b => b.cells), ...L.roads]), trees = has(L.forestExtra);
    const cheb = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
    const roadSet = has(L.roads), score = ([x, z]) => (N4.some(([a, b]) => roadSet.has(key(x + a, z + b))) ? 0 : 3) + Math.abs(cheb([x < 0 ? x : mir(x), z], WEST[0].cell) - 4);
    const ok = (forestOk, [x, z]) => isLand(x, z) && !solid.has(key(x, z)) && (forestOk || !trees.has(key(x, z))) && !apron.has(key(x < 0 ? x : mir(x), z)) && cheb([x < 0 ? x : mir(x), z], WEST[0].cell) >= 3 && L.buildings.every(b => cheb(b.cell, [x, z]) >= 2);
    for (const forestOk of [false, true]) {
      const pool = east => board.filter(c => (east ? c[0] >= 0 : c[0] < 0) && ok(forestOk, c)).sort((a, b) => score(a) - score(b) || a[1] - b[1] || a[0] - b[0]);
      const W = pool(false), E = pool(true), pair = W.find(c => score(c) <= 2 && ok(forestOk, [mir(c[0]), c[1]]));
      const sites = pair ? [pair, [mir(pair[0]), pair[1]]] : W.length && E.length ? [W[0], E[0]] : [];
      if (!sites.length) continue;
      for (const cell of sites) L.buildings.push({type: 'bld_airport', cell, owner: 'neutral', name: '机场'});
      L.forestExtra = L.forestExtra.filter(c => !sites.some(s => s[0] === c[0] && s[1] === c[1]));
      break;
    }
  }
  validateLayout(preset);
  return preset;
}

// seed 相同则地图相同；个别 seed 随机结果不合格（放不下、堵路、太稀疏）会自动换一次随机再试
export function makeLevel1(seed = 1, {army, dock, airport} = {}) {   // army：起始单位清单（默认 START.army = 空；测试传 TEST_ARMY）
  let err;
  for (let attempt = 0; attempt < 40; attempt++) { try { return build(seed, attempt, army, dock, airport); } catch (e) { err = e; } }
  throw err;
}
