// 规则引擎骨架（0.33）：地图 + 单位 + 回合。纯数据、纯函数，不依赖画面，方便自动测试和以后接 AI。
import {t as tx} from '../i18n/index.js';   // 玩家能看到的错误提示走语言包（别名 tx：本文件里 t 常用作局部变量）
// 目前包含：移动（按地形消耗）、攻击与反击、回合切换、沼泽掉血（回合开始）、歼灭胜负。
// 0.77 加了占领（capture）；0.81 加了回合开始的修理 / 补给（repairUnits）。还没有：合流、运输（后续里程碑）。
import {UNIT_IDS, UNITS, TERRAINS, CONFIG, DEFAULT_STYLE} from './data.js';
import {strike, dispHp} from './combat.js';
import {weatherOf, baseMove, rainPenaltyApplies, isPaved} from './weather.js';

const key = (x, y) => x + ',' + y;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
// 0.91 统计表（胜利结算 / 战场情报共用）：每方累计 built 生产数 · lost 损失数 · killed 击毁数 · captured 占领数 · income 累计收入 · spent 累计军费（造兵 + 修理）
const newStats = () => ({built: 0, lost: 0, killed: 0, captured: 0, income: 0, spent: 0, disbanded: 0});   // 0.99 disbanded = 自己解散的部队数（不算战损）

// terrain：二维数组 terrain[y][x]，值是 TERRAINS 里的 id；
// units：[{type, owner, x, y, hp?, ammo?, fuel?}]；players：[{style}]（默认两个均衡型军队）
// owners：{'x,y': 玩家序号}，产出建筑的归属（没写的是中立）；funds：各玩家开局资金（默认 0）
export function createGame({terrain, units = [], players, config = {}, owners = {}, funds}) {
  const g = {
    w: terrain[0].length, h: terrain.length, terrain,
    config: {...CONFIG, ...config},
    players: players || [{style: DEFAULT_STYLE}, {style: DEFAULT_STYLE}],
    units: [], turn: 0, day: 1, winner: null, nextId: 1,
    owners: {...owners}, funds: funds ? [...funds] : [], built: new Set(), everHad: [],
    stats: (players || [0, 1]).map(newStats), winReason: null, winCell: null,   // 0.91：winReason 'hq' | 'wipe' | 'draw'；winCell = 占领总部的那一格 [x, y]
  };
  while (g.funds.length < g.players.length) g.funds.push(0);
  for (const u of units) addUnit(g, u);
  collectIncome(g);   // 第 1 天先手方也在回合开始领收入（开局资金 + 收入）
  return g;
}

export function addUnit(g, u) {
  const t = UNITS[u.type]; if (!t) throw Error('未知单位 ' + u.type);
  if (!TERRAINS[g.terrain[u.y]?.[u.x]]) throw Error('位置不在地图内 ' + u.x + ',' + u.y);
  const unit = {id: g.nextId++, type: u.type, owner: u.owner, x: u.x, y: u.y,
    hp: u.hp ?? 100, ammo: u.ammo ?? t.ammo, fuel: u.fuel ?? t.fuel, moved: false, acted: false};
  g.everHad[u.owner] = true; g.units.push(unit); return unit;
}

export const unitAt = (g, x, y) => g.units.find(u => u.x === x && u.y === y) || null;
export const getUnit = (g, id) => g.units.find(u => u.id === id) || null;

// ── 经济：回合开始领收入；只有自己的兵工厂能生产陆军，每座每回合 1 个 ──
export function incomeOf(g, player) {
  let sum = 0;
  for (const [k, o] of Object.entries(g.owners)) {
    if (o !== player) continue;
    const [x, y] = k.split(',').map(Number); sum += TERRAINS[g.terrain[y][x]].income || 0;
  }
  return Math.floor(sum * g.config.incomeMul);
}
function collectIncome(g) { const inc = incomeOf(g, g.turn); g.funds[g.turn] += inc; g.stats[g.turn].income += inc; g.built = new Set(); }

// 0.81 修理 / 补给：回合开始、收完收入之后，轮到的这一方站在「己方可修理建筑」上的陆军：血量回复 CONFIG.repairHp 点（不超过 100），
// 修理费 = 造价 × 回复点数 / 100，从这一方资金里扣；钱不够就跳过这个单位（按单位编号顺序先到先得）；弹药 / 燃料补满，不收费。
// 返回 [{id, heal, cost}]（只列回了血的单位，给战场演飘字用）。
function repairUnits(g) {
  const out = [];
  if (!g.config.repair) return out;
  for (const u of g.units) {
    if (u.owner !== g.turn) continue;
    const tr = TERRAINS[g.terrain[u.y]?.[u.x]]; if (!tr?.repair || g.owners[key(u.x, u.y)] !== u.owner) continue;
    const t = UNITS[u.type], heal = Math.min(g.config.repairHp, 100 - u.hp);
    if (heal > 0) {
      const cost = Math.floor(t.cost * heal / 100);
      if (g.funds[g.turn] >= cost) { g.funds[g.turn] -= cost; g.stats[g.turn].spent += cost; u.hp += heal; out.push({id: u.id, heal, cost}); }
    }
    u.ammo = t.ammo; u.fuel = t.fuel;
  }
  return out;
}

// 开打前的伤害预估（0.73）：在复制出来的单位上把真正的 attack 跑一遍，所以和实际结算一定一致，而且不改动 g。伤害是血量点数（0–100），counter = 反击伤害（0 = 不反击）
export function forecast(g, id, targetId) {
  const g2 = {...g, units: g.units.map(u => ({...u})), stats: g.stats.map(s => ({...s}))};   // 0.91：统计表也要复制，预估不能改到真的
  const out = attack(g2, id, targetId); if (!out.ok) return null;
  const counter = out.counter ? out.counter.damage : 0;
  return {damage: out.hit.damage, counter, kill: out.hp0.d - out.hit.damage <= 0, counterKill: out.hp0.a - counter <= 0};
}

// 这一方现在还能不能生产（0.69）：有一座自己的、本回合没造过、上面没单位的兵工厂，并且钱够造最便宜的可生产单位。
// 战场用它判断「是不是真的无事可做」：单位全行动完但还能造兵 = 只脉冲提醒，不弹结束回合确认。
export function canProduce(g, player = g.turn) {
  if (atUnitCap(g, player)) return false;
  const costs = UNIT_IDS.filter(id => UNITS[id].buildable !== false && UNITS[id].cost !== null).map(id => UNITS[id].cost);
  if (!costs.length || g.funds[player] < Math.min(...costs)) return false;
  return Object.keys(g.owners).some(k => {
    if (g.owners[k] !== player || g.built.has(k)) return false;
    const [x, y] = k.split(',').map(Number);
    return TERRAINS[g.terrain[y]?.[x]] === TERRAINS.factory && !unitAt(g, x, y);
  });
}

// 0.88：这一方的单位数已到上限（CONFIG.maxUnits，高战 40）
export const unitCount = (g, player = g.turn) => g.units.filter(u => u.owner === player).reduce((n, u) => n + 1 + (u.cargo ? 1 : 0), 0);   // 1.20 车上载的单位也算在上限里
export const atUnitCap = (g, player = g.turn) => unitCount(g, player) >= g.config.maxUnits;

export function produce(g, x, y, type) {
  const t = UNITS[type], tr = TERRAINS[g.terrain[y]?.[x]];
  if (!t || !tr || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (tr !== TERRAINS.factory || g.owners[key(x, y)] !== g.turn) return {ok: false, err: tx('err.notFactory')};
  if (t.buildable === false || t.cost === null) return {ok: false, err: tx('err.unavailable')};
  if (atUnitCap(g)) return {ok: false, err: tx('toast.unitCap', {n: g.config.maxUnits})};
  if (g.built.has(key(x, y))) return {ok: false, err: tx('err.built')};
  if (unitAt(g, x, y)) return {ok: false, err: tx('err.occupied')};
  if (g.funds[g.turn] < t.cost) return {ok: false, err: tx('err.funds')};
  g.funds[g.turn] -= t.cost; g.built.add(key(x, y)); g.stats[g.turn].built++; g.stats[g.turn].spent += t.cost;
  const u = addUnit(g, {type, owner: g.turn, x, y}); u.moved = u.acted = true;   // 新单位本回合不能行动
  return {ok: true, unit: u};
}

// 移动力花费表（含只能穿过、不能停的友军格）：Map('x,y' → 已花的移动力）。敌方单位挡路。
// 1.80 天气：预算按今天的天气算（雪 −1）；雨天轮式单位「第一次离开公路 / 建筑格」多花 1 点（= 离开公路后移动力 −1，一趟路只扣一次）。
// 所以搜索状态是 (格, 是否已经离开过公路)；返回的 Map 取每格两种状态里较小的花费，路线回溯表挂在 map.parent / map.via 上（pathOf 用）。
const moveBudget = (g, unit) => { const b = baseMove(g, unit); return g.config.fuel ? Math.min(b, unit.fuel) : b; };
function costMap(g, unit) {
  const t = UNITS[unit.type], budget = moveBudget(g, unit), rain = rainPenaltyApplies(g, unit);
  const sk = (x, y, m) => x + ',' + y + ',' + m;
  const best = new Map([[sk(unit.x, unit.y, 0), 0]]), parent = new Map(), todo = [[unit.x, unit.y, 0]];
  while (todo.length) {
    const [x, y, m] = todo.shift(), base = best.get(sk(x, y, m));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy, id = g.terrain[ny]?.[nx], tr = TERRAINS[id];
      if (!tr) continue;
      const c0 = tr.cost[t.mt]; if (c0 === null || c0 === undefined) continue;
      const other = unitAt(g, nx, ny); if (other && other.owner !== unit.owner) continue;
      const nm = m || (rain && !isPaved(id) ? 1 : 0), c = c0 + (m === 0 && nm === 1 ? 1 : 0);   // 雨天轮式：第一次踏上非公路格 +1，之后回到公路也不退
      const total = base + c; if (total > budget) continue;
      const k = sk(nx, ny, nm);
      if (!best.has(k) || total < best.get(k)) { best.set(k, total); parent.set(k, sk(x, y, m)); todo.push([nx, ny, nm]); }
    }
  }
  const out = new Map(), via = new Map();
  for (const [k, v] of best) { const [x, y] = k.split(','), c = x + ',' + y; if (!out.has(c) || v < out.get(c)) { out.set(c, v); via.set(c, k); } }
  out.parent = parent; out.via = via; return out;
}

// 合流（0.89）：mover 能不能并进 other——同一方、同类型、other 血量没满（高战：被并入的一方没满血才行）
export const canJoinInto = (g, mover, other) => !!(g.config.join && other && other !== mover && other.owner === mover.owner && other.type === mover.type && other.hp < 100 && !mover.cargo && !other.cargo);   // 1.20 载着人的运输车不能合流（车上的人会丢）
// 单位现在站的格子上，有没有可以合流的友军（走到「合流」格 = 两个单位暂时同格，等玩家点「合流」；撤销 / 结束回合会自动退回）
export const joinTargetOf = (g, u) => g.units.find(o => o !== u && o.x === u.x && o.y === u.y && canJoinInto(g, u, o)) || null;

// ── 运输（1.20，高战规则）──
// 装甲运输车一次只能载 1 个步兵 / 反坦克兵（UNITS.apc.carry）。装载 = 步兵走到车所在格（和合流一样：两个单位暂时同格，等玩家点「装载」；撤销 / 结束回合会自动退回），装载后步兵本回合行动结束。
// 车上的单位从 g.units 里拿出来，挂在车的 cargo 上：不能被攻击、不占格、不动不算战损；车被击毁 = 车上的单位一起没（高战：车被打时车上的人不掉血）；车上的单位仍算在单位上限里。
// 卸载：车（本回合还没行动完）走完后，把车上的单位放到相邻的空格（那一格得是它能站的地形）；卸下的单位本回合不能行动，车也算行动结束。
export const canLoadInto = (g, mover, apc) => !!(apc && apc !== mover && apc.owner === mover.owner && !apc.cargo && (UNITS[apc.type].carry || []).includes(mover.type) && !mover.cargo);
export const loadTargetOf = (g, u) => g.units.find(o => o !== u && o.x === u.x && o.y === u.y && canLoadInto(g, u, o)) || null;
export function load(g, id) {
  const u = getUnit(g, id); if (!u || u.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!u.moved || u.acted) return {ok: false, err: tx('err.noLoad')};
  const apc = loadTargetOf(g, u); if (!apc) return {ok: false, err: tx('err.noLoadTarget')};
  apc.cargo = u; u.moved = u.acted = true; u.cap = 0; delete u.origin; g.units = g.units.filter(o => o !== u);
  return {ok: true, apcId: apc.id, cargoId: u.id};
}
// 卸载落点：相邻、没有单位、卸下的单位能站的地形（不看移动力）；车没有载人 / 已行动完 / 不是当前行动方 = 空
export function unloadCells(g, apc) {
  if (!apc || !apc.cargo || apc.acted || apc.owner !== g.turn || g.winner !== null) return [];
  const mt = UNITS[apc.cargo.type].mt, out = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const x = apc.x + dx, y = apc.y + dy, tr = TERRAINS[g.terrain[y]?.[x]];
    if (!tr || tr.cost[mt] === null || tr.cost[mt] === undefined || unitAt(g, x, y)) continue;
    out.push([x, y]);
  }
  return out;
}
export function unload(g, id, x, y) {
  const apc = getUnit(g, id); if (!apc || apc.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!apc.cargo) return {ok: false, err: tx('err.noCargo')};
  if (!unloadCells(g, apc).some(c => c[0] === x && c[1] === y)) return {ok: false, err: tx('err.noUnloadCell')};
  const c = apc.cargo; delete apc.cargo; c.x = x; c.y = y; c.moved = c.acted = true; c.cap = 0; delete c.origin; g.units.push(c);
  apc.moved = apc.acted = true; delete apc.origin;
  return {ok: true, cargoId: c.id, x, y};
}

// ── 补给（1.25，高战规则）──
// 装甲运输车（UNITS.apc.supply）：① 手动「补给」——车走完（或原地）后把上下左右相邻的己方单位燃料 / 弹药补满，不花钱，车本回合行动结束，被补给的单位照常能动；
// ② 自动——每回合开始（轮到自己这一方时），相邻的己方单位也被补满。车上载的人不算。运输车自己没有弹药，次数不限。
export const needsSupply = u => u.ammo < UNITS[u.type].ammo || u.fuel < UNITS[u.type].fuel;
export const supplyNeighbors = (g, apc) => !UNITS[apc.type].supply ? [] : g.units.filter(o => o !== apc && o.owner === apc.owner && Math.abs(o.x - apc.x) + Math.abs(o.y - apc.y) === 1 && needsSupply(o));
const fill = o => { o.ammo = UNITS[o.type].ammo; o.fuel = UNITS[o.type].fuel; };
export function supply(g, id) {
  const apc = getUnit(g, id); if (!apc || apc.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!UNITS[apc.type].supply || apc.acted) return {ok: false, err: tx('err.cantSupply')};
  const ts = supplyNeighbors(g, apc); if (!ts.length) return {ok: false, err: tx('err.noSupplyTarget')};
  for (const o of ts) fill(o); apc.moved = apc.acted = true; delete apc.origin;
  return {ok: true, ids: ts.map(o => o.id)};
}
function autoSupply(g) {   // 回合开始：轮到的这一方的运输车，补满相邻友军；返回被补给的单位 id（去重）
  const ids = new Set();
  for (const a of g.units) if (a.owner === g.turn) for (const o of supplyNeighbors(g, a)) { fill(o); ids.add(o.id); }
  return [...ids];
}

// 可到达（能停下）的格子：Map('x,y' → 已花的移动力）。友方可穿过但不能停在上面——除了「可以合流」的同类型残血友军所在格（0.89）。
export function reachable(g, unit) {
  const best = costMap(g, unit);
  for (const k of [...best.keys()]) { const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y); if (o && o !== unit && !canJoinInto(g, unit, o) && !canLoadInto(g, unit, o)) best.delete(k); }
  return best;
}

// 1.14 移动范围的「底色范围」（只管画面）：能走的格子（含友军占着、只能穿过不能停的格子）+ 范围里被敌军占着的格子（从相邻的能走格子再走一步就够得到的）。
// 真正能停 / 能走的以 reachable 为准；底色把有单位的格子也铺满，看起来是一整片。
export function footprint(g, unit) {
  const t = UNITS[unit.type], budget = moveBudget(g, unit), best = costMap(g, unit), out = new Set(best.keys());
  for (const o of g.units) {
    if (o.owner === unit.owner) continue; const c = TERRAINS[g.terrain[o.y]?.[o.x]]?.cost[t.mt]; if (c === null || c === undefined) continue;
    if ([[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dx, dy]) => { const b = best.get(key(o.x + dx, o.y + dy)); return b !== undefined && b + c <= budget; })) out.add(key(o.x, o.y));
  }
  return out;
}

// 走到 (x, y) 的最省路线：[[x, y], ...]，第一格是单位现在的位置、最后一格是目的地；到不了 = null（0.67，给战场走位动画用；规则以 reachable 为准）
export function pathOf(g, unit, x, y) {
  const best = costMap(g, unit); if (!best.has(key(x, y))) return null;
  const path = []; let k = best.via.get(key(x, y));
  while (k) { const [px, py] = k.split(','); path.push([+px, +py]); k = best.parent.get(k); }
  return path.reverse();
}

export function move(g, id, x, y) {
  const u = getUnit(g, id);
  if (!u || u.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (u.moved || u.acted) return {ok: false, err: tx('err.acted')};
  const r = reachable(g, u), c = r.get(key(x, y));
  if (c === undefined) return {ok: false, err: tx('err.unreachable')};
  u.origin = {x: u.x, y: u.y, fuel: u.fuel, cap: u.cap || 0};   // 0.68：走完、选「待命」之前可以撤销（0.77：占领进度一起还原）
  if (g.config.fuel) u.fuel -= c;
  if (x !== u.x || y !== u.y) u.cap = 0;   // 0.77：离开这一格 = 占领进度清零
  u.x = x; u.y = y; u.moved = true; return {ok: true, cost: c};
}

// 撤销移动（0.68）：只在「已经走了、还没待命 / 攻击」时可以，退回原位、燃料和「已移动」一起还原
export function undoMove(g, id) {
  const u = getUnit(g, id);
  if (!u || u.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!u.moved || u.acted || !u.origin) return {ok: false, err: tx('err.noUndo')};
  u.x = u.origin.x; u.y = u.origin.y; u.fuel = u.origin.fuel; u.cap = u.origin.cap; u.moved = false; delete u.origin; return {ok: true};
}

// 能打到的敌人（间接火力：换了格子就不能开火；最近射程之内打不到）
// 1.08：「原地不动」（点自己脚下）也会把 moved 记上，但没换格子 = 没有「移动后开火」，间接火力单位照样能开火；真的走了一步（origin 与现在不同格）才不行
export const relocated = u => !!u.moved && !(u.origin && u.origin.x === u.x && u.origin.y === u.y);
export function targetsOf(g, u) {
  const t = UNITS[u.type];
  if (u.acted || (t.indirect && relocated(u))) return [];
  return g.units.filter(e => e.owner !== u.owner && dist(u, e) >= t.range[0] && dist(u, e) <= t.range[1] && strike(g, u, e));
}

export function attack(g, id, targetId) {
  const a = getUnit(g, id), d = getUnit(g, targetId);
  if (!a || !d || a.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!targetsOf(g, a).includes(d)) return {ok: false, err: tx('err.noReach')};
  const out = {ok: true, hit: null, counter: null, hp0: {a: a.hp, d: d.hp}};   // hp0：开打前双方血量（战场飘伤害数字用）
  const spend = (u, s) => { if (s.weapon === 'primary' && g.config.ammo) u.ammo--; };
  const s1 = strike(g, a, d); spend(a, s1); d.hp = Math.max(0, d.hp - s1.damage); out.hit = s1;
  if (d.hp > 0 && !UNITS[d.type].indirect && dist(a, d) === 1) {          // 活着的直瞄单位反击（间接火力不反击）
    const s2 = strike(g, d, a);
    if (s2) { spend(d, s2); a.hp = Math.max(0, a.hp - s2.damage); out.counter = s2; }
  }
  a.moved = a.acted = true; delete a.origin;
  if (d.hp <= 0) { const n = 1 + (d.cargo ? 1 : 0); g.stats[a.owner].killed += n; g.stats[d.owner].lost += n; }   // 0.91（1.20 车上的单位一起算）
  if (a.hp <= 0) { const n = 1 + (a.cargo ? 1 : 0); g.stats[d.owner].killed += n; g.stats[a.owner].lost += n; }
  g.units = g.units.filter(u => u.hp > 0);
  checkWinner(g);
  if (g.winner !== null && g.winner >= 0 && g.winReason === 'wipe' && !g.winCell) { const k = g.winner === a.owner ? a : d; g.winCell = [k.x, k.y]; }   // 0.92：歼灭 = 镜头对准打出最后一击的我方单位（反击击毁则是守方）
  return out;
}

// ── 占领（0.77，高战规则）──
// 步兵 / 反坦克兵站在不属于自己的建筑上选「占领」：每次累加「显示血量格数」（1–10）的占领点，累计到建筑的占领点数（20）就易主；
// 站着不动、下回合继续占才会接着累加；走开（或被打死）进度清零；占领完毕进度也清零。占领这个动作 = 本回合行动结束。
// 占领对方总部 = 直接获胜（CONFIG.hqWin）。
export function canCapture(g, u) {
  const tr = TERRAINS[g.terrain[u.y]?.[u.x]];
  return !!(UNITS[u.type].capture && tr?.property && g.owners[key(u.x, u.y)] !== u.owner && u.owner === g.turn && !u.acted && g.winner === null);
}
export function capture(g, id) {
  const u = getUnit(g, id); if (!u || !canCapture(g, u)) return {ok: false, err: tx('err.noCapture')};
  const k = key(u.x, u.y), tr = TERRAINS[g.terrain[u.y][u.x]], prev = g.owners[k], gain = dispHp(u.hp);
  u.cap = (u.cap || 0) + gain; u.moved = u.acted = true; delete u.origin;
  const out = {ok: true, key: k, terrain: g.terrain[u.y][u.x], prev, gain, cap: u.cap, need: tr.capture, done: false};
  if (u.cap >= tr.capture) {
    g.owners[k] = u.owner; u.cap = 0; out.done = true; out.cap = tr.capture; g.stats[u.owner].captured++;
    if (g.config.hqWin && g.terrain[u.y][u.x] === 'hq') { g.winner = u.owner; g.winReason = 'hq'; g.winCell = [u.x, u.y]; }
  }
  return out;
}

// 合流（0.89）：u 已经走到了可合流的友军格上 → u 并进目标：血量相加（最多 100），超出的部分按造价折成资金退还（CONFIG.joinRefund），弹药 / 燃料相加（不超过满值）；
// u 消失；合流后的单位本回合行动结束（0.90：高战规则，和被并入单位合流前有没有行动过无关）。返回 {ok, targetId, hp, gained, over, refund}
export function join(g, id) {
  const u = getUnit(g, id); if (!u || u.owner !== g.turn || g.winner !== null) return {ok: false, err: tx('err.noOp')};
  if (!u.moved || u.acted) return {ok: false, err: tx('err.noJoin')};
  const t = joinTargetOf(g, u); if (!t) return {ok: false, err: tx('err.noJoinTarget')};
  const spec = UNITS[t.type], total = t.hp + u.hp, hp = Math.min(100, total), over = total - hp, gained = hp - t.hp;
  const refund = g.config.joinRefund ? Math.floor(spec.cost * over / 100) : 0;
  t.hp = hp; t.ammo = Math.min(spec.ammo, t.ammo + u.ammo); t.fuel = Math.min(spec.fuel, t.fuel + u.fuel); g.funds[u.owner] += refund; t.moved = t.acted = true; delete t.origin;
  g.units = g.units.filter(o => o !== u);
  return {ok: true, targetId: t.id, hp, gained, over, refund};
}

export function wait(g, id) {
  const u = getUnit(g, id); if (!u || u.owner !== g.turn) return {ok: false, err: tx('err.noOp')};
  if (joinTargetOf(g, u)) return {ok: false, err: tx('err.joinOnly')};
  if (loadTargetOf(g, u)) return {ok: false, err: tx('err.loadOnly')};
  u.moved = u.acted = true; delete u.origin; return {ok: true};
}

// 歼灭：曾经有过单位、现在一个不剩的玩家出局（一开始就没有单位的不算，比如只测经济的场景）
function checkWinner(g) {
  const left = g.players.map((_, i) => i).filter(i => !g.everHad[i] || g.units.some(u => u.owner === i));
  if (left.length === 1) { g.winner = left[0]; g.winReason = 'wipe'; } else if (left.length === 0) { g.winner = -1; g.winReason = 'draw'; }   // -1 = 同归于尽
}

// 结束当前玩家的回合：换人 → 对方单位恢复行动 → 收入 → 修理 → 沼泽掉血（轮到的这一方）
export function endTurn(g) {   // 1.80 返回里带 weather（今天的天气）/ newDay（这一刻是不是新的一天开始），战场据此换天气画面、弹提示
  if (g.winner !== null) return {ok: false, err: tx('err.gameOver')};
  for (const u of g.units) if (u.owner === g.turn && u.moved && !u.acted && u.origin && (joinTargetOf(g, u) || loadTargetOf(g, u))) undoMove(g, u.id);   // 0.89：停在「合流格」上还没点合流就结束回合 = 这次移动作废，退回原位（不能留下两个单位同格）
  g.turn = (g.turn + 1) % g.players.length; if (g.turn === 0) g.day++;
  for (const u of g.units) if (u.owner === g.turn) { u.moved = u.acted = false; delete u.origin; }
  const before = g.funds[g.turn];
  collectIncome(g);
  const income = g.funds[g.turn] - before, supplied = autoSupply(g), repairs = repairUnits(g);   // 1.25 先运输车补给，再据点修理
  // 0.84：沼泽掉血改在「轮回到自己这一方」的回合开始时结算（0.83 及以前是自己结束回合时扣）——自己结束回合不扣，等对方也结束、又轮回自己才扣；
  // 清单 [{id, damage, dead}] 给战场演飘字 / 倒下（damage = 实际掉的血量点数），和修理在同一刻演
  const swamp = [];
  if (g.config.swampDamage) {
    const hit = g.units.filter(u => u.owner === g.turn && TERRAINS[g.terrain[u.y][u.x]].hazard).map(u => ({u, before: u.hp}));
    for (const {u} of hit) u.hp -= g.config.swampDamage;
    g.units = g.units.filter(u => u.hp > 0 || !g.config.swampKills);
    for (const u of g.units) if (u.hp < 1) u.hp = 1;                // 不致死时至少留 1 点
    for (const {u, before} of hit) { const dead = !g.units.includes(u); if (dead) g.stats[u.owner].lost += 1 + (u.cargo ? 1 : 0); swamp.push({id: u.id, damage: before - (dead ? 0 : u.hp), dead}); }
    checkWinner(g);
  }
  return {ok: true, weather: weatherOf(g), newDay: g.turn === 0, income, fundsBefore: before, repairs, supplied, repairCost: repairs.reduce((a, r) => a + r.cost, 0), swamp};   // 0.81：战场用这份清单演「收入 → 修理」动画；0.83 +swamp：沼泽掉血与修理同时演
}

// 0.91 汇总（胜利结算 / 战场情报用）：每方 {built, lost, killed, captured, income, spent, funds, units 现存, props 现有据点数, byType 各类据点数} + neutral 中立据点数 / neutralByType
export function summaryOf(g) {
  const sides = g.players.map((_, i) => ({...g.stats[i], funds: g.funds[i], units: unitCount(g, i), props: 0, byType: {}})), neutralByType = {};
  let neutral = 0;
  for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) {
    const id = g.terrain[y][x]; if (!TERRAINS[id].property) continue;
    const o = g.owners[key(x, y)];
    if (o === undefined) { neutral++; neutralByType[id] = (neutralByType[id] || 0) + 1; } else { sides[o].props++; sides[o].byType[id] = (sides[o].byType[id] || 0) + 1; }
  }
  return {sides, neutral, neutralByType, day: g.day, winner: g.winner, reason: g.winReason, winCell: g.winCell};
}

// 解散部队（0.99）：当前行动方解散自己的一个单位——单位消失，不返还资金，不算战损（stats.disbanded++），主要用来腾出单位上限。
// 解散最后一个单位会触发歼灭判定（和被打光一样）。返回 {ok, unit}
export function disband(g, id) {
  const u = g.units.find(q => q.id === id);
  if (!u || u.owner !== g.turn || g.winner !== null) return {ok: false};
  g.units = g.units.filter(q => q !== u); g.stats[u.owner].disbanded += 1 + (u.cargo ? 1 : 0);
  checkWinner(g); return {ok: true, unit: u};
}

export {dispHp};
