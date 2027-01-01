// AI 自动对战（2.41）：不开画面，两边电脑对打，出统计。
// 用法：node tools/sim.mjs [局数=20] [--old 旧ai.js路径] [--seed 起始种子] [--days 天数上限]
//   --old：当前 src/rules/ai.js（新）对战旧版，每张图换边打两局。旧文件要放在 src/rules/ 下（如 ai-old.js，import 才对得上）
import {register} from 'module';
import path from 'path';
import {pathToFileURL} from 'url';
register('./loader.mjs', import.meta.url);
const {makeLevel1} = await import('../src/game/levels/level1.js');
const {createGameFromPreset} = await import('../src/game/engine-map.js');
const E = await import('../src/rules/engine.js');
const NEW = (await import('../src/rules/ai.js')).nextPlan;

const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(k); return i < 0 ? d : args.splice(i, 2)[1]; };
const oldPath = opt('--old'), seed0 = +opt('--seed', 1), maxDays = +opt('--days', 60), N = +(args[0] || 20);
const OLD = oldPath ? (await import(pathToFileURL(path.resolve(oldPath)))).nextPlan : NEW;

function play(seed, ais) {
  const {game: g} = createGameFromPreset(makeLevel1(seed), {weatherOn: true, seed});
  const st = [0, 1].map(() => ({built: {}, wasted: 0}));
  let moved = new Set();   // 本回合只走位、没打没占的单位
  for (let step = 0; step < 20000 && g.winner === null && g.day <= maxDays; step++) {
    const side = g.turn, p = ais[side](g);
    if (p.kind === 'end') {
      E.endTurn(g);
      const idle = moved; moved = new Set();
      // 上一方只走位的单位，记下来；等对手回合结束还在不在
      for (const id of (st[g.turn].idle || [])) if (!E.getUnit(g, id)) st[g.turn].wasted++;
      st[side].idle = idle;
    } else if (p.kind === 'produce') {
      if (E.produce(g, p.x, p.y, p.type).ok) st[side].built[p.type] = (st[side].built[p.type] || 0) + 1;
      else g.built.add(p.x + ',' + p.y);
    } else {
      const u = E.getUnit(g, p.id), from = u.x + ',' + u.y;
      if (!E.move(g, p.id, p.x, p.y).ok) { u.moved = u.acted = true; continue; }
      const t = p.then === 'attack' && E.targetsOf(g, u).find(e => e.id === p.target);
      if (p.then === 'join' && E.join(g, u.id).ok) continue;
      if (t) E.attack(g, u.id, t.id);
      else if (p.then === 'capture' && E.canCapture(g, u)) E.capture(g, u.id);
      else { E.wait(g, u.id); if (from !== u.x + ',' + u.y) moved.add(u.id); }
    }
  }
  return {winner: g.winner, reason: g.winReason, day: g.day, st, stats: g.stats};
}

const games = [];
for (let i = 0; i < N; i++) {
  const seed = seed0 + i;
  for (const newSide of oldPath ? [0, 1] : [0]) {
    const r = play(seed, newSide === 0 ? [NEW, OLD] : [OLD, NEW]);
    games.push({seed, newSide, ...r});
    const who = r.winner === null || r.winner === undefined || r.reason === 'draw' ? '未分胜负' : oldPath ? (r.winner === newSide ? '新胜' : '旧胜') : (r.winner === 0 ? '先手胜' : '后手胜');
    games.at(-1).who = who;
    console.log(`种子 ${seed}${oldPath ? ' 新AI执' + (newSide ? '后' : '先') : ''}\t${who}\t第 ${r.day} 天\t${r.reason || ''}`);
  }
}
const count = {}; for (const x of games) count[x.who] = (count[x.who] || 0) + 1;
console.log('\n== 汇总', games.length, '局 ==', count, '平均天数', Math.round(games.reduce((s, x) => s + x.day, 0) / games.length));
for (const [name, side] of oldPath ? [['新AI', x => x.newSide], ['旧AI', x => 1 - x.newSide]] : [['先手', () => 0], ['后手', () => 1]]) {
  const built = {}; let wasted = 0, lost = 0, killed = 0;
  for (const x of games) { const s = side(x); for (const [k, v] of Object.entries(x.st[s].built)) built[k] = (built[k] || 0) + v; wasted += x.st[s].wasted; lost += x.stats[s].lost; killed += x.stats[s].killed; }
  console.log(`${name}：每局击毁 ${(killed / games.length).toFixed(1)} / 损失 ${(lost / games.length).toFixed(1)}，白送 ${(wasted / games.length).toFixed(1)}，出兵`, built);
}
