// 电脑对手（2.35）：纯函数、不碰画面。nextPlan(g) 每次只给当前方的「下一步」，战场演完再要下一步。
// {kind:'act', id, x, y, then:'attack'|'capture'|'wait', target} / {kind:'produce', type, x, y} / {kind:'end'}
import {UNITS, TERRAINS} from './data.js';
import {strike} from './combat.js';
import {reachable, unitAt} from './engine.js';

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const key = (x, y) => x + ',' + y;
const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
const terr = (g, x, y) => TERRAINS[g.terrain[y][x]];
const value = u => UNITS[u.type].cost * u.hp / 100;
const props = g => { const out = []; for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (terr(g, x, y).property) out.push({x, y, t: g.terrain[y][x], owner: g.owners[key(x, y)]}); return out; };

// 从目标格反推的地形路程（不考虑单位阻挡）：这样绕山、过桥都算得对
function distMap(g, mt, goals) {
  const d = new Map(), q = goals.map(c => { d.set(key(c.x, c.y), 0); return [c.x, c.y, 0]; });
  while (q.length) {
    let i = 0; for (let j = 1; j < q.length; j++) if (q[j][2] < q[i][2]) i = j;
    const [x, y, c] = q.splice(i, 1)[0]; if (c > d.get(key(x, y))) continue;
    const step = terr(g, x, y).cost[mt] ?? 1;
    for (const [dx, dy] of D4) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= g.w || ny >= g.h || (terr(g, nx, ny).cost[mt] ?? null) === null) continue;
      const nc = c + step, old = d.get(key(nx, ny));
      if (old === undefined || nc < old) { d.set(key(nx, ny), nc); q.push([nx, ny, nc]); }
    }
  }
  return d;
}

// 敌人下回合能打到哪些格
function threatsOf(g) {
  return g.units.filter(e => e.owner !== g.turn).map(e => {
    const t = UNITS[e.type], cells = new Set();
    if (t.indirect) {
      for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) { const r = dist(e, {x, y}); if (r >= t.range[0] && r <= t.range[1]) cells.add(key(x, y)); }
    } else {
      for (const k of reachable(g, e).keys()) { const [x, y] = k.split(',').map(Number); for (const [dx, dy] of D4) cells.add(key(x + dx, y + dy)); }
    }
    return {e, cells};
  });
}

function danger(g, threats, me) {
  let worst = 0, sum = 0;
  for (const {e, cells} of threats) {
    if (!cells.has(key(me.x, me.y))) continue;
    const s = strike(g, e, me); if (!s) continue;
    const loss = Math.min(s.damage, me.hp) / 100 * UNITS[me.type].cost; worst = Math.max(worst, loss); sum += loss;
  }
  return worst + (sum - worst) * .4;
}

function goalsFor(g, u, all) {
  const t = UNITS[u.type], enemies = g.units.filter(e => e.owner !== u.owner);
  const low = u.hp < 45 || u.fuel < t.fuel * .3 || (t.primary && t.ammo && u.ammo === 0);
  if (low) { const r = all.filter(p => p.owner === u.owner && TERRAINS[p.t].repair); if (r.length) return r; }
  if (t.capture) {
    // 别的占领兵已经站着的建筑不重复去
    const free = all.filter(p => p.owner !== u.owner && !g.units.some(o => o !== u && o.owner === u.owner && UNITS[o.type].capture && o.x === p.x && o.y === p.y));
    if (free.length) return free;
  }
  const hit = enemies.filter(e => strike(g, u, e));
  if (hit.length) return hit;
  return all.filter(p => p.t === 'hq' && p.owner !== u.owner);
}

// 合流（2.43）：残血单位并进够得着的同类（对方已行动或也残血，不浪费人家的回合），溢出越少越好
function joinPlan(g, u) {
  if (u.hp > 45) return null;
  let best = null;
  for (const k of reachable(g, u).keys()) {
    const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y);
    if (!o || o === u || o.owner !== u.owner || o.type !== u.type || o.hp > 70 || !(o.acted || o.hp <= 45)) continue;
    const sc = (o.cap ? 500 : 0) + o.hp - Math.max(0, o.hp + u.hp - 100) * 3;
    if (!best || sc > best.sc) best = {sc, kind: 'act', id: u.id, x, y, then: 'join'};
  }
  return best;
}

function planUnit(g, u, all, threats) {
  const j = joinPlan(g, u); if (j) return j;
  const t = UNITS[u.type], goals = goalsFor(g, u, all), dm = distMap(g, t.mt, goals);
  const mine = all.filter(p => p.t === 'hq' && p.owner === u.owner);
  let best = null;
  // 兵力占优（或拖得太久）就放开打，不然两边对峙永远分不出胜负
  const army = o => g.units.filter(e => (e.owner === u.owner) === o).reduce((s, e) => s + value(e), 0);
  const bold = army(true) > army(false) * 1.2 || (g.day > 25 && army(true) >= army(false)) || g.day > 40;
  const offer = (score, x, y, then, target) => { if (!best || score > best.score) best = {score, kind: 'act', id: u.id, x, y, then, target}; };
  for (const k of reachable(g, u).keys()) {
    const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y); if (o && o !== u) continue;   // 不做合流 / 装载
    const me = {...u, x, y}, here = terr(g, x, y), stay = x === u.x && y === u.y;
    let pos = -(dm.get(k) ?? 99) * 300 + here.stars * UNITS[u.type].cost * .015;
    const risk = danger(g, threats, me);
    pos -= risk * (bold ? .25 : t.capture ? .6 : .9);
    if (!bold && risk >= value(u) * .6) pos -= value(u) * .6 + 500;   // 这一格下回合多半会被打掉
    if (here.repair && g.owners[k] === u.owner && u.hp < 80) pos += (80 - u.hp) * t.cost / 250;
    if (g.terrain[y][x] === 'factory' && g.owners[k] === u.owner && u.hp >= 80) pos -= 1500;   // 别堵自己的兵工厂
    offer(pos, x, y, 'wait');
    if (t.capture && here.property && g.owners[k] !== u.owner) {
      const cap = (stay ? u.cap || 0 : 0) + Math.ceil(u.hp / 10);
      let v = 2500 + (here.income || 0) * 2 + cap * 120;
      if (g.terrain[y][x] === 'hq') v += cap >= here.capture ? 1e7 : 6000;
      else if (cap >= here.capture) v += 2000;
      offer(pos + v, x, y, 'capture');
    }
    if (t.indirect && !stay) continue;
    for (const e of g.units) {
      if (e.owner === u.owner) continue;
      const r = dist(me, e); if (r < t.range[0] || r > t.range[1]) continue;
      const s = strike(g, me, e); if (!s) continue;
      const dealt = Math.min(s.damage, e.hp), kill = dealt >= e.hp;
      let taken = 0;
      if (!kill && r === 1 && !UNITS[e.type].indirect) { const c = strike(g, {...e, hp: e.hp - dealt}, me); if (c) taken = Math.min(c.damage, u.hp); }
      // 亏本的交换不打（能击杀、打断占领、守总部除外）
      const guard = kill || e.cap || mine.some(h => dist(h, e) <= 3);
      if (!guard && dealt / 100 * UNITS[e.type].cost < (taken / 100 * t.cost + risk * (bold ? 0 : .6)) * (bold ? .45 : .7)) continue;
      let v = dealt / 100 * UNITS[e.type].cost * 1.4 - taken / 100 * t.cost * .7 + (kill ? value(e) * .4 + 800 : 0) + 150;
      if (e.cap) v += 3000;
      if (mine.some(h => dist(h, e) <= 3)) v += 2000;
      offer(pos + v, x, y, 'attack', e.id);
    }
  }
  return best || {kind: 'act', id: u.id, x: u.x, y: u.y, then: 'wait'};
}

function planBuild(g, all) {
  if (g.units.filter(u => u.owner === g.turn).length >= g.config.maxUnits) return null;
  const foe = g.units.filter(e => e.owner !== g.turn);
  const front = all.filter(p => p.t === 'hq' && p.owner !== g.turn)[0];
  const free = all.filter(p => p.t === 'factory' && p.owner === g.turn && !g.built.has(key(p.x, p.y)) && !unitAt(g, p.x, p.y))
    .sort((a, b) => front ? dist(a, front) - dist(b, front) : 0);
  if (!free.length) return null;
  const n = type => g.units.filter(u => u.owner === g.turn && u.type === type).length;
  const money = g.funds[g.turn], open = all.filter(p => p.owner !== g.turn).length;
  const can = type => money >= UNITS[type].cost;
  let type = null;
  // 被压到家门口：买得起肉盾 / 火力就买；买不起只留少量挡线和反坦克，其余攒钱
  const base = all.filter(p => (p.t === 'factory' || p.t === 'hq') && p.owner === g.turn);
  const near = (e, d) => base.some(p => dist(p, e) <= d);
  const raid = foe.filter(e => near(e, 6));
  const make = t => t ? {kind: 'produce', type: t, x: free[0].x, y: free[0].y} : null;
  // 对面出了中坦 / 重坦：火炮优先（便宜、打得动、不吃反击），其次同级坦克，反坦克兵只当少量肉垫；不再出轻坦和防空炮
  const heavy = foe.filter(e => e.type === 'mdtank' || e.type === 'neotank').length;
  if (heavy && n('inf') + n('mech') >= 2) {
    if (can('arty') && n('arty') < heavy * 2 + 1) return make('arty');
    if (can('neotank')) return make('neotank');
    if (can('mdtank')) return make('mdtank');
    if (can('mech') && n('mech') < heavy + 1) return make('mech');
    return make(raid.some(e => near(e, 3)) && can('inf') && n('inf') < 4 ? 'inf' : null);   // 攒钱
  }
  if (raid.length) {
    const armor = raid.filter(e => !UNITS[e.type].capture).length;
    const guards = k => g.units.filter(u => u.owner === g.turn && u.type === k && near(u, 6)).length;
    const income = all.filter(p => p.owner === g.turn).reduce((s, p) => s + (TERRAINS[p.t].income || 0), 0);
    if (can('neotank')) type = 'neotank';
    else if (can('mdtank')) type = 'mdtank';
    else if (can('arty') && guards('arty') < 2 && guards('tank') + guards('mech') + guards('inf') >= 2) type = 'arty';
    else if (can('tank') && (money + income < 16000 || guards('tank') < 1)) type = 'tank';
    else if (armor && can('mech') && guards('mech') < Math.min(2, armor)) type = 'mech';
    else if (raid.some(e => near(e, 3)) && can('inf') && guards('inf') + guards('mech') < raid.length) type = 'inf';
    return type ? {kind: 'produce', type, x: free[0].x, y: free[0].y} : null;
  }
  if (n('inf') + n('mech') < Math.min(5, Math.ceil(open / 2) + 1)) type = 'inf';
  else if (can('neotank')) type = 'neotank';
  else if (can('mdtank')) type = 'mdtank';
  else if (can('arty') && n('arty') < Math.ceil(n('tank') / 2)) type = 'arty';
  // 没有空军时防空炮只是贵的杀步兵刺客：对面几乎全是步兵才出一辆
  else if (can('aa') && !n('aa') && foe.filter(e => UNITS[e.type].capture).length >= 5 && foe.filter(e => UNITS[e.type].capture).length >= foe.length * .75) type = 'aa';
  else if (can('tank')) type = 'tank';
  else if (can('mech') && n('mech') < 2 && foe.some(e => !UNITS[e.type].capture)) type = 'mech';
  else if (n('tank') >= 2 && g.units.filter(u => u.owner === g.turn).length >= foe.length) type = null;   // 够用了就攒钱
  else if (can('inf')) type = 'inf';
  return type && can(type) ? {kind: 'produce', type, x: free[0].x, y: free[0].y} : null;
}

// 集火（2.42）：单个打不死、几个单位合起来本回合能打死的目标里挑最值的，返回第一下。每一步重新算，不用记状态
function focusPlan(g, ready, all, threats) {
  const mine = all.filter(p => p.t === 'hq' && p.owner === g.turn);
  const pool = ready.map(u => ({u, cells: [...reachable(g, u).keys()].map(k => { const [x, y] = k.split(',').map(Number); return {x, y}; })
    .filter(c => { const o = unitAt(g, c.x, c.y); return (!o || o === u) && (!UNITS[u.type].indirect || (c.x === u.x && c.y === u.y)); })}));
  let best = null;
  for (const e of g.units) {
    if (e.owner === g.turn) continue;
    const opts = [];
    for (const {u, cells} of pool) {
      const t = UNITS[u.type]; let top = null;
      if (dist(u, e) > (t.indirect ? 0 : 10) + t.range[1]) continue;   // 够不着的直接跳过，省时间
      for (const c of cells) {
        const me = {...u, ...c}, r = dist(me, e); if (r < t.range[0] || r > t.range[1]) continue;
        const s = strike(g, me, e); if (!s) continue;
        const sc = s.damage + terr(g, c.x, c.y).stars * 3 - danger(g, threats.filter(h => h.e !== e), me) / 500;
        if (!top || sc > top.sc) top = {u, c, me, r, sc, dmg: s.damage};
      }
      if (top) opts.push({...top, cells});
    }
    if (opts.length < 2 || opts.reduce((n, o) => n + o.dmg, 0) < e.hp * .8) continue;
    const rest = threats.filter(h => h.e !== e);
    // 远程先手（不吃反击），其余按伤害从高到低
    opts.sort((a, b) => (UNITS[b.u.type].indirect ? 1 : 0) - (UNITS[a.u.type].indirect ? 1 : 0) || b.dmg - a.dmg);
    let hp = e.hp, loss = 0; const used = new Set(), seq = [];
    for (const o of opts) {
      if (hp <= 0) break;
      let {c, me, r} = o;
      if (used.has(key(c.x, c.y))) {   // 站位被前面的人占了：换一个还打得到的格子
        c = o.cells.find(q => !used.has(key(q.x, q.y)) && dist(q, e) >= UNITS[o.u.type].range[0] && dist(q, e) <= UNITS[o.u.type].range[1]);
        if (!c) continue; me = {...o.u, ...c}; r = dist(me, e);
      }
      const s = strike(g, me, {...e, hp}); if (!s) continue;
      hp -= s.damage; used.add(key(c.x, c.y)); seq.push({o, c});
      if (hp > 0 && r === 1 && !UNITS[e.type].indirect) { const b = strike(g, {...e, hp}, me); if (b) loss += Math.min(b.damage, o.u.hp) / 100 * UNITS[o.u.type].cost; }
      loss += danger(g, rest, me) * .25;
    }
    if (hp > 0 || seq.length < 2) continue;
    let v = value(e) * (UNITS[e.type].indirect ? 1.8 : 1.4) + 800 - loss * .7;
    if (e.cap) v += 3000;
    if (mine.some(h => dist(h, e) <= 3)) v += 2000;
    if (v > 0 && (!best || v > best.v)) best = {v, kind: 'act', id: seq[0].o.u.id, x: seq[0].c.x, y: seq[0].c.y, then: 'attack', target: e.id};
  }
  return best;
}

export function nextPlan(g) {
  if (g.winner !== null) return {kind: 'end'};
  const all = props(g), rank = u => UNITS[u.type].indirect ? 0 : UNITS[u.type].capture ? 2 : 1;
  const ready = g.units.filter(o => o.owner === g.turn && !o.acted && !o.moved).sort((a, b) => rank(a) - rank(b) || a.id - b.id);
  if (ready.length) { const th = threatsOf(g); return focusPlan(g, ready, all, th) || planUnit(g, ready[0], all, th); }
  return planBuild(g, all) || {kind: 'end'};
}
