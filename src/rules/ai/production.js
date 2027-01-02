// AI 产兵层（2.47）：地图地形 + 对面阵容 + 前线形势 → 给每个兵种打分。
import {UNITS, TERRAINS} from '../data.js';
import {pickWeapon} from '../combat.js';
import {unitAt} from '../engine.js';
import {key, dist, value, distMap} from './situation.js';
import {DEFAULT as W} from './profiles.js';

const POOL = ['inf', 'mech', 'recon', 'tank', 'mdtank', 'neotank', 'arty', 'rocket', 'aa'];
const dmg = (a, b) => (pickWeapon({type: a, ammo: 1}, b)?.base || 0) / 100;

// 单个敌人的克制分：每花 1 块钱能打掉多少钱，减去自己挨打的比例
const duel = (c, e) => Math.min(dmg(c, e), 1) * UNITS[e].cost / UNITS[c].cost
  - (UNITS[c].indirect ? .3 : .6) * Math.min(dmg(e, c), 1);

// 2.51 僵局：双方占领数连续多天没变。记在 g.aiMem（随存档走）
function stalled(g, all) {
  const sig = [0, 1].map(i => all.filter(p => p.owner === i).length).join(':');
  g.aiMem ||= {};
  if (g.aiMem.sig !== sig) { g.aiMem.sig = sig; g.aiMem.since = g.day; }
  return g.day >= W.stallFrom && g.day - g.aiMem.since >= W.stallDays;
}

export function planBuild(g, all) {
  const stall = stalled(g, all);
  const mine = g.units.filter(u => u.owner === g.turn), foe = g.units.filter(u => u.owner !== g.turn);
  if (mine.length >= g.config.maxUnits) return null;
  const front = all.find(p => p.t === 'hq' && p.owner !== g.turn);
  const free = all.filter(p => p.t === 'factory' && p.owner === g.turn && !g.built.has(key(p.x, p.y)) && !unitAt(g, p.x, p.y))
    .sort((a, b) => front ? dist(a, front) - dist(b, front) : 0);
  if (!free.length) return null;
  const at = free[0], money = g.funds[g.turn];
  const make = type => type ? {kind: 'produce', type, x: at.x, y: at.y} : null;
  const n = t => mine.filter(u => u.type === t).length;
  const base = all.filter(p => (p.t === 'factory' || p.t === 'hq') && p.owner === g.turn);
  const raid = foe.filter(e => base.some(p => dist(p, e) <= 6));
  const pinned = foe.some(e => dist(e, at) <= 4);

  // 占地盘的步兵先配够（被压到家门口时跳过）
  const open = all.filter(p => p.owner !== g.turn).length;
  if (!raid.length && n('inf') + n('mech') < Math.min(5, Math.ceil(open / 2) + 1) && money >= UNITS.inf.cost) return make('inf');

  // 地图：按各移动类型从本兵工厂到对面总部的实际路程；山林越多，掩体兵种越值
  const ways = {};
  const turns = c => {
    const t = UNITS[c]; if (!front) return 3;
    ways[t.mt] ||= distMap(g, t.mt, [front]);
    const d = ways[t.mt].get(key(at.x, at.y));
    return d === undefined ? 20 : d / t.move;
  };
  const cells = g.terrain.flat(), rough = cells.filter(k => TERRAINS[k].stars >= 2 && !TERRAINS[k].property).length / cells.length;
  // 形势：战斗单位总价值对比
  const power = list => list.filter(u => !UNITS[u.type].capture).reduce((s, u) => s + value(u), 0);
  const ratio = (power(mine) + 3000) / (power(foe) + 3000);
  // 对面每个单位还缺多少应对：自己已经能打它的越多，权重越低
  const targets = (foe.length ? foe : [{type: 'inf', hp: 100}, {type: 'tank', hp: 100}]).map(e => {
    const cover = mine.reduce((s, u) => s + dmg(u.type, e.type) * u.hp / 100, 0);
    const near = raid.includes(e) ? 2 : 1;
    return {type: e.type, w: value(e) * near / (1 + cover * .7)};
  });
  const total = targets.reduce((s, t) => s + t.w, 0);
  const tanks = n('tank') + n('mdtank') + n('neotank');

  const score = c => {
    const t = UNITS[c];
    let s = targets.reduce((a, e) => a + e.w * duel(c, e.type), 0) / total + .35;
    s = Math.max(s, .02) * Math.pow(t.cost / 7000, .35);          // 贵单位更耐打、占位少
    if (!raid.length) s /= 1 + .12 * turns(c);                     // 走得到前线才有用
    if (c === 'mech' || c === 'arty') s *= 1 + rough;
    if (ratio > 1.4 && !t.indirect) s *= 1 + t.move / 20;          // 优势：要能推进
    if (ratio < .7) s *= Math.pow(7000 / t.cost, .25);             // 劣势：要数量
    if (c === 'recon') s *= .6;
    if (c === 'inf') s *= raid.length ? .6 : .25;               // 占领配额之外少出步兵
    if (stall && (c === 'mdtank' || c === 'neotank' || c === 'rocket')) s *= W.stallHeavy;   // 僵局：要能突破的重装
    return s / (1 + .3 * n(c));
  };
  const allowed = c => {
    if (UNITS[c].indirect) return !pinned && n('arty') + n('rocket') <= Math.floor(tanks / 2) + (stall && tanks >= 2 ? 2 : 0);
    if (c === 'aa') return n('aa') < 1;                            // 还没有空军
    if (c === 'recon') return n('recon') < 1;
    if (c === 'mech') return n('mech') < Math.min(4, 1 + Math.floor(foe.filter(e => !UNITS[e.type].capture).length / 2));
    return true;
  };
  const list = POOL.filter(allowed).map(c => ({c, s: score(c), cost: UNITS[c].cost})).sort((a, b) => b.s - a.s);
  const best = list[0], now = list.find(x => x.cost <= money);
  if (!now) return null;
  // 攒钱：下回合买得起明显更强的，且家门口没敌人
  // 场上步兵已经够多：不拿零钱填步兵，省着买车
  if (!raid.length && now.c === 'inf') return null;
  const income = all.filter(p => p.owner === g.turn).reduce((s, p) => s + (TERRAINS[p.t].income || 0), 0);
  if (!raid.length && best.cost > money && best.cost <= money + income * (stall ? W.stallSave : W.saveTurns) && best.s > now.s * (stall ? 1.05 : W.saveEdge)) return null;
  return make(now.c);
}
