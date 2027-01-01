// AI 感知层（2.44）：只读战场情报——地块、建筑、路程、敌方威胁。
import {UNITS, TERRAINS} from '../data.js';
import {strike} from '../combat.js';
import {reachable} from '../engine.js';

export const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
export const key = (x, y) => x + ',' + y;
export const dist = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
export const terr = (g, x, y) => TERRAINS[g.terrain[y][x]];
export const value = u => UNITS[u.type].cost * u.hp / 100;
export const props = g => { const out = []; for (let y = 0; y < g.h; y++) for (let x = 0; x < g.w; x++) if (terr(g, x, y).property) out.push({x, y, t: g.terrain[y][x], owner: g.owners[key(x, y)]}); return out; };

// 从目标格反推的地形路程（不考虑单位阻挡）：这样绕山、过桥都算得对
export function distMap(g, mt, goals) {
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
export function threatsOf(g) {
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

export function danger(g, threats, me) {
  let worst = 0, sum = 0;
  for (const {e, cells} of threats) {
    if (!cells.has(key(me.x, me.y))) continue;
    const s = strike(g, e, me); if (!s) continue;
    const loss = Math.min(s.damage, me.hp) / 100 * UNITS[me.type].cost; worst = Math.max(worst, loss); sum += loss;
  }
  return worst + (sum - worst) * .4;
}

