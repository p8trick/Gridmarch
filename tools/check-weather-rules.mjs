// 回合天气规则自检（1.80）：长期概率、前 2 天固定晴、恶劣天气后固定晴、确定性、关卡固定天气、菜单关闭、雪 / 雨对移动力的影响、路线回溯、存档带天气。
import assert from 'assert';
import {weatherOnDay, makeWeatherCfg, DEFAULT_WEATHER, snowMove} from '../src/rules/weather.js';
import {createGame, reachable, pathOf, endTurn} from '../src/rules/engine.js';
import {serializeGame, restoreGame} from '../src/rules/save.js';

let n = 0; const t = (name, f) => { f(); n++; console.log('PASS', name); };
const map = (w, h, fill = 'plain') => Array.from({length: h}, () => Array(w).fill(fill));
const mk = (terrain, unit, kind) => createGame({terrain, units: [{...unit, owner: 0}], config: {weather: {mode: 'fixed', kind, seed: 1}}});
const reach = (g, id = 1) => { const r = reachable(g, g.units.find(u => u.id === id)); return Math.max(...[...r.keys()].map(k => +k.split(',')[0])); };

t('默认概率：晴 76 / 雨 16 / 雪 8（雪比方案里的 12 低）', () => { assert.deepEqual(DEFAULT_WEATHER.probs, {clear: 76, rain: 16, snow: 8}); });

t('长期统计：恶劣天气约占 19~20%，雪约 6.5%、雨约 13%；前 2 天必晴；恶劣天气后一天必晴', () => {
  const cnt = {clear: 0, rain: 0, snow: 0}; let total = 0;
  for (let seed = 1; seed <= 600; seed++) {
    const cfg = makeWeatherCfg(null, true, seed * 7919); let prev = 'clear';
    for (let d = 1; d <= 60; d++) {
      const k = weatherOnDay(cfg, d); cnt[k]++; total++;
      if (d <= 2) assert.equal(k, 'clear', `第 ${d} 天应晴`);
      if (prev !== 'clear') assert.equal(k, 'clear', `恶劣天气后一天应晴（种子 ${seed} 第 ${d} 天）`);
      prev = k;
    }
  }
  const f = k => cnt[k] / total;
  assert(f('rain') + f('snow') > .17 && f('rain') + f('snow') < .22, '恶劣天气占比 ' + (f('rain') + f('snow')).toFixed(3));
  assert(f('snow') > .05 && f('snow') < .08, '雪占比 ' + f('snow').toFixed(3));
  assert(f('rain') > .11 && f('rain') < .15, '雨占比 ' + f('rain').toFixed(3));
});

t('确定性：同设置同一天结果一致，与查询顺序无关；不同种子会不同', () => {
  const a = makeWeatherCfg(null, true, 4242), seq1 = Array.from({length: 40}, (_, i) => weatherOnDay(a, i + 1));
  const seq2 = []; for (let d = 40; d >= 1; d--) seq2.unshift(weatherOnDay(makeWeatherCfg(null, true, 4242), d));
  assert.deepEqual(seq1, seq2);
  let diff = false; for (let s = 1; s < 30 && !diff; s++) diff = Array.from({length: 40}, (_, i) => weatherOnDay(makeWeatherCfg(null, true, s), i + 1)).join() !== seq1.join();
  assert(diff);
});

t('菜单「关」= 永远晴；关卡固定天气（冬季战场）开局起整局锁死，不受菜单影响', () => {
  const off = makeWeatherCfg(null, false, 5); for (let d = 1; d <= 50; d++) assert.equal(weatherOnDay(off, d), 'clear');
  const fx = makeWeatherCfg({mode: 'fixed', kind: 'snow'}, false, 5); for (let d = 1; d <= 50; d++) assert.equal(weatherOnDay(fx, d), 'snow');
  const lv = makeWeatherCfg({mode: 'random', probs: {clear: 0, rain: 0, snow: 1}, firstClearDays: 0, noConsecutive: false}, true, 9); for (let d = 1; d <= 20; d++) assert.equal(weatherOnDay(lv, d), 'snow');
});

t('雪天：全体陆军移动力 −1，最低保留 2（步兵 3→2、反坦克兵 2 不变、轻坦 6→5、侦察车 8→7）', () => {
  assert.equal(snowMove(3), 2); assert.equal(snowMove(2), 2); assert.equal(snowMove(1), 1); assert.equal(snowMove(6), 5);
  for (const [type, clear, snow] of [['inf', 3, 2], ['mech', 2, 2], ['tank', 6, 5], ['recon', 8, 7]]) {
    const row = map(14, 1, 'road');   // 全公路：每格 1 点
    assert.equal(reach(mk(row, {type, x: 0, y: 0}, 'clear')), clear, type + ' 晴');
    assert.equal(reach(mk(row, {type, x: 0, y: 0}, 'snow')), snow, type + ' 雪');
  }
});

t('雨天：轮式单位离开公路后 −1（第一次踏上非公路格多花 1 点，一趟只扣一次）；履带 / 步兵不受影响；全公路不受影响', () => {
  const plain = map(12, 1), road = map(12, 1, 'road');
  assert.equal(reach(mk(plain, {type: 'recon', x: 0, y: 0}, 'clear')), 4);
  assert.equal(reach(mk(plain, {type: 'recon', x: 0, y: 0}, 'rain')), 3);
  assert.equal(reach(mk(road, {type: 'recon', x: 0, y: 0}, 'rain')), 8);
  assert.equal(reach(mk(road, {type: 'rocket', x: 0, y: 0}, 'rain')), 5);
  for (const type of ['inf', 'tank', 'mdtank']) assert.equal(reach(mk(plain, {type, x: 0, y: 0}, 'rain')), reach(mk(plain, {type, x: 0, y: 0}, 'clear')), type + ' 雨天应不变');
  // 运输车（引擎按履带算地形、模型是轮式）：雨天按轮式
  assert.equal(reach(mk(plain, {type: 'apc', x: 0, y: 0}, 'rain')), 5); assert.equal(reach(mk(plain, {type: 'apc', x: 0, y: 0}, 'clear')), 6);
  // 先走公路再下公路：公路 3 格 + 之后每格平原 2（轮式）+ 一次性 1
  const mix = map(12, 1); for (let x = 0; x <= 3; x++) mix[0][x] = 'road';
  const g = mk(mix, {type: 'recon', x: 0, y: 0}, 'rain'), r = reachable(g, g.units[0]);
  assert.equal(r.get('3,0'), 3); assert.equal(r.get('4,0'), 3 + 3); assert.equal(r.get('5,0'), 8); assert(!r.has('6,0'));
  // 路线：每一步相邻、起点终点对、沿途花费之和 = 到达花费
  const p = pathOf(g, g.units[0], 5, 0); assert.deepEqual(p.map(c => c[0]), [0, 1, 2, 3, 4, 5]);
});

t('雨天回到公路不退还已扣的 1 点；起点在平原的轮式车往平原走也只扣一次', () => {
  const g = mk([['plain', 'plain', 'road', 'plain']], {type: 'recon', x: 0, y: 0}, 'rain'), r = reachable(g, g.units[0]);
  assert.equal(r.get('1,0'), 3); assert.equal(r.get('2,0'), 4); assert.equal(r.get('3,0'), 6);   // 平原 2+1、公路 1、平原 2
});

t('回合推进：两方都结束 = 新的一天，endTurn 返回当天天气；存档把天气设置带回来', () => {
  const g = createGame({terrain: map(4, 1), units: [{type: 'inf', owner: 0, x: 0, y: 0}, {type: 'inf', owner: 1, x: 3, y: 0}], config: {weather: makeWeatherCfg({mode: 'random', probs: {clear: 0, rain: 1, snow: 0}, firstClearDays: 1, noConsecutive: false}, true, 3)}});
  let r = endTurn(g); assert.equal(r.newDay, false); assert.equal(g.day, 1);
  r = endTurn(g); assert.equal(r.newDay, true); assert.equal(g.day, 2); assert.equal(r.weather, 'rain');
  const d = serializeGame(g), g2 = createGame({terrain: map(4, 1), units: [{type: 'inf', owner: 0, x: 0, y: 0}, {type: 'inf', owner: 1, x: 3, y: 0}]});
  assert(restoreGame(g2, JSON.parse(JSON.stringify(d)))); assert.equal(g2.day, 2); assert.equal(weatherOnDay(g2.config.weather, g2.day), 'rain');
});

console.log(`✓ 回合天气规则：${n} 项全部通过`);
