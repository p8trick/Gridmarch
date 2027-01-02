// 电脑对手（2.35）：纯函数、不碰画面。nextPlan(g) 每次只给当前方的「下一步」，战场演完再要下一步。
// {kind:'act', id, x, y, then:'attack'|'capture'|'wait', target} / {kind:'produce', type, x, y} / {kind:'end'}
import {UNITS, TERRAINS} from './data.js';
import {strike} from './combat.js';
import {reachable, unitAt} from './engine.js';
import {D4, key, dist, terr, value, props, distMap, threatsOf, danger} from './ai/situation.js';
import {DEFAULT as W} from './ai/profiles.js';

function goalsFor(g, u, all) {
  const t = UNITS[u.type], enemies = g.units.filter(e => e.owner !== u.owner);
  const low = u.hp < W.lowHp || u.fuel < t.fuel * W.lowFuel || (t.primary && t.ammo && u.ammo === 0);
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
  if (u.hp > W.joinHp) return null;
  let best = null;
  for (const k of reachable(g, u).keys()) {
    const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y);
    if (!o || o === u || o.owner !== u.owner || o.type !== u.type || o.hp > W.joinTargetHp || !(o.acted || o.hp <= W.joinHp)) continue;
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
  const bold = army(true) > army(false) * W.boldRatio || (g.day > W.boldDay && army(true) >= army(false)) || g.day > W.allInDay;
  const offer = (score, x, y, then, target) => { if (!best || score > best.score) best = {score, kind: 'act', id: u.id, x, y, then, target}; };
  for (const k of reachable(g, u).keys()) {
    const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y); if (o && o !== u) continue;   // 不做合流 / 装载
    const me = {...u, x, y}, here = terr(g, x, y), stay = x === u.x && y === u.y;
    let pos = -(dm.get(k) ?? 99) * W.path + here.stars * UNITS[u.type].cost * W.cover;
    const risk = danger(g, threats, me);
    pos -= risk * (bold ? W.riskBold : t.capture ? W.riskCapture : W.risk);
    if (!bold && risk >= value(u) * .6) pos -= value(u) * .6 + 500;   // 这一格下回合多半会被打掉
    if (here.repair && g.owners[k] === u.owner && u.hp < 80) pos += (80 - u.hp) * t.cost / 250;
    if (g.terrain[y][x] === 'factory' && g.owners[k] === u.owner && u.hp >= 80) pos -= 1500;   // 别堵自己的兵工厂
    // 2.46 附近有能占领的步兵时，战斗单位让开厂房给它占；没有时才踩住堵出兵
    if (!t.capture && g.terrain[y][x] === 'factory' && g.owners[k] !== u.owner) {
      const coming = g.units.some(o => o.owner === u.owner && UNITS[o.type].capture && o.hp >= W.lowHp && dist(o, {x, y}) <= 4);
      if (coming) pos -= W.blockFactory;
      else if (!t.indirect && g.owners[k] !== undefined) pos += W.blockFactory;
    }
    offer(pos, x, y, 'wait');
    if (t.capture && here.property && g.owners[k] !== u.owner) {
      const cap = (stay ? u.cap || 0 : 0) + Math.ceil(u.hp / 10);
      let v = W.capture + (here.income || 0) * 2 + cap * W.captureStep;
      if (g.terrain[y][x] === 'hq') v += cap >= here.capture ? 1e7 : W.captureHq;
      else if (cap >= here.capture) v += W.captureDone;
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
      let v = dealt / 100 * UNITS[e.type].cost * W.dealt - taken / 100 * t.cost * W.taken + (kill ? value(e) * W.killValue + W.kill : 0) + W.attack;
      if (e.cap) v += W.stopCapture;
      if (mine.some(h => dist(h, e) <= 3)) v += W.guardHq;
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
  const artyMax = Math.floor((n('tank') + n('mdtank') + n('neotank')) / 2) + 1;
  let type = null;
  // 被压到家门口：买得起肉盾 / 火力就买；买不起只留少量挡线和反坦克，其余攒钱
  const base = all.filter(p => (p.t === 'factory' || p.t === 'hq') && p.owner === g.turn);
  const near = (e, d) => base.some(p => dist(p, e) <= d);
  const raid = foe.filter(e => near(e, 6));
  // 2.45 这座兵工厂门口已经有敌人：远程脆皮出来就被贴脸，不造
  const pinned = foe.some(e => dist(e, free[0]) <= 4);
  const make = t => t ? {kind: 'produce', type: t, x: free[0].x, y: free[0].y} : null;
  // 对面出了中坦 / 重坦：火炮优先（便宜、打得动、不吃反击），其次同级坦克，反坦克兵只当少量肉垫；不再出轻坦和防空炮
  const heavy = foe.filter(e => e.type === 'mdtank' || e.type === 'neotank').length;
  if (heavy && n('inf') + n('mech') >= 2) {
    if (!pinned && can('arty') && n('arty') < Math.min(heavy + 1, artyMax)) return make('arty');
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
    else if (!pinned && can('arty') && guards('arty') < 2 && n('arty') < artyMax && guards('tank') + guards('mech') + guards('inf') >= 2) type = 'arty';
    else if (can('tank') && (money + income < 16000 || guards('tank') < 1)) type = 'tank';
    else if (armor && can('mech') && guards('mech') < Math.min(2, armor)) type = 'mech';
    else if (raid.some(e => near(e, 3)) && can('inf') && guards('inf') + guards('mech') < raid.length) type = 'inf';
    return type ? {kind: 'produce', type, x: free[0].x, y: free[0].y} : null;
  }
  if (n('inf') + n('mech') < Math.min(5, Math.ceil(open / 2) + 1)) type = 'inf';
  else if (can('neotank')) type = 'neotank';
  else if (can('mdtank')) type = 'mdtank';
  else if (!pinned && can('arty') && n('arty') < Math.ceil(n('tank') / 2)) type = 'arty';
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
    let v = value(e) * (UNITS[e.type].indirect ? W.focusIndirect : W.focus) + W.kill - loss * W.taken;
    if (e.cap) v += W.stopCapture;
    if (mine.some(h => dist(h, e) <= 3)) v += W.guardHq;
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
