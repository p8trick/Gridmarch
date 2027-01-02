// 电脑对手（2.35）：纯函数、不碰画面。nextPlan(g) 每次只给当前方的「下一步」，战场演完再要下一步。
// {kind:'act', id, x, y, then:'attack'|'capture'|'wait', target} / {kind:'produce', type, x, y} / {kind:'end'}
import {UNITS, TERRAINS} from './data.js';
import {strike} from './combat.js';
import {reachable, unitAt} from './engine.js';
import {D4, key, dist, terr, value, props, distMap, threatsOf, danger} from './ai/situation.js';
import {DEFAULT as W} from './ai/profiles.js';
import {planBuild} from './ai/production.js';

function goalsFor(g, u, all) {
  const t = UNITS[u.type], enemies = g.units.filter(e => e.owner !== u.owner);
  const low = u.hp < W.lowHp || u.fuel < t.fuel * W.lowFuel || (t.primary && t.ammo && u.ammo === 0);
  if (low) { const r = all.filter(p => p.owner === u.owner && TERRAINS[p.t].repair); if (r.length) return r; }
  if (t.capture) {
    // 2.49 总攻：拖久了或兵力大优时，离对面总部最近的两个占领兵直奔总部
    const hq = all.find(p => p.t === 'hq' && p.owner !== u.owner);
    const sum = own => g.units.filter(e => (e.owner === u.owner) === own && !UNITS[e.type].capture).reduce((a, e) => a + value(e), 0);
    if (hq && (sum(true) > sum(false) * W.siegeRatio + 7000 || (g.day > W.siegeDay && sum(true) >= sum(false)))
      && g.units.filter(o => o !== u && o.owner === u.owner && UNITS[o.type].capture && dist(o, hq) < dist(u, hq)).length < 2) return [hq];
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
  // 2.48 阵型：坦克别脱队，火炮躲在直射单位后面，直射单位给火炮挡线
  const pals = g.units.filter(o => o !== u && o.owner === u.owner && !UNITS[o.type].capture);
  const armor = pals.filter(o => !UNITS[o.type].indirect), guns = pals.filter(o => UNITS[o.type].indirect);
  const foes = g.units.filter(e => e.owner !== u.owner);
  const gap = p => foes.length ? Math.min(...foes.map(e => dist(p, e))) : 99;
  const ways = armor.map(o => dm.get(key(o.x, o.y)) ?? 99).sort((a, b) => a - b);
  const mid = ways.length >= 2 ? ways[ways.length >> 1] : null;
  const form = (x, y) => {
    if (t.capture || bold) return 0;
    const me = {x, y}, near = gap(me);
    if (t.indirect) return near <= 5 && !armor.some(o => gap(o) < near) ? -t.cost * W.exposed : 0;
    let v = 0;
    if (mid !== null && near <= 7) v -= Math.max(0, mid - (dm.get(key(x, y)) ?? 99) - W.lead) * W.strung;
    if (guns.some(a => dist(a, me) === 1 && near < gap(a))) v += W.escort;
    return v;
  };
  // 2.50 局部攻守：附近 5 格内敌军战力明显占优就转守——占掩体、站克制位、不硬往前。占领兵照常抢建筑
  const power = list => list.filter(o => dist(o, u) <= 5).reduce((a, o) => a + value(o), 0);
  const hold = !bold && power(foes) > (power(pals) + value(u)) * W.outnumbered;
  const dug = (me, k, stars) => {
    if (!hold) return stars * W.tie;               // 平时：条件相同就挑有掩护的格
    let v = stars * W.holdCover;
    for (const {e, cells} of threats) {
      if (!cells.has(k)) continue;
      const a = strike(g, me, e), b = strike(g, e, me);
      if (a && !t.indirect) v += Math.max(0, a.damage / 100 * UNITS[e.type].cost - (b ? b.damage / 100 * t.cost : 0)) * W.counter;
    }
    return v;
  };
  const offer = (score, x, y, then, target) => { if (!best || score > best.score) best = {score, kind: 'act', id: u.id, x, y, then, target}; };
  for (const k of reachable(g, u).keys()) {
    const [x, y] = k.split(',').map(Number), o = unitAt(g, x, y); if (o && o !== u) continue;   // 不做合流 / 装载
    const me = {...u, x, y}, here = terr(g, x, y), stay = x === u.x && y === u.y;
    let pos = -(dm.get(k) ?? 99) * W.path * (hold && !t.capture ? W.holdPath : 1) + here.stars * UNITS[u.type].cost * W.cover;
    const risk = danger(g, threats, me);
    pos += form(x, y) + dug(me, k, here.stars);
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
