// 天气导演自检（1.46）：随机性要「符合逻辑」——分布合理、风向均匀、一局里所有参数平滑变化（不突变）、测试档固定且必现、关档不触发重画。
import * as THREE from 'three';
import {weather, CU} from '../src/game/cloud-fx.js';
import {LightShafts} from '../src/game/light-shafts.js';
let bad = 0; const ok = (c, m) => { if (!c) { bad++; console.log('✗ 天气：' + m); } };
// 1) 4000 个种子的天气分布与风向
const cnt = {clear: 0, few: 0, broken: 0, overcast: 0}, dirs = new Array(8).fill(0), spd = [];
for (let s = 1; s <= 4000; s++) { weather.setMode('natural'); weather.reseed(s * 7919); cnt[weather.params.kind]++; dirs[Math.floor(((weather.params.wind % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) / (Math.PI / 4))]++; spd.push(weather.params.speedBase); }
const frac = k => cnt[k] / 4000;
ok(Math.abs(frac('clear') - .20) < .03 && Math.abs(frac('few') - .30) < .03 && Math.abs(frac('broken') - .30) < .03 && Math.abs(frac('overcast') - .20) < .03, `天气分布应约 20/30/30/20 %，实际 ${JSON.stringify(cnt)}`);
ok(Math.min(...dirs) > 4000 / 8 * .8 && Math.max(...dirs) < 4000 / 8 * 1.2, `风向应均匀分布，实际 ${dirs}`);
ok(Math.min(...spd) >= .10 && Math.max(...spd) <= .26, '基准风速应在 0.10~0.26 格/秒（1.48 放慢）');
// 2) 每种天气跑 30 分钟：覆盖率 / 深度 / 速度 / 风向 逐 0.11 秒（主循环的节拍）的最大变化率，以及覆盖率范围
const lim = {cov: .004, depth: .002, speed: .004, wind: .004};   // 每 0.11 秒允许的最大变化（≈ 0.036 /s 覆盖率、0.036 rad/s ≈ 2°/s 风向）
for (const kind of ['clear', 'few', 'broken', 'overcast']) {
  let maxD = {cov: 0, depth: 0, speed: 0, wind: 0}, cmin = 9, cmax = -9, any = 0, total = 0;
  let n = 0; for (let seed = 1; n < 25 && seed < 5000; seed++) {
    weather.setMode('natural'); weather.reseed(seed * 31337); if (weather.params.kind !== kind) continue; n++;
    weather.lastT = null; let prev = null;
    for (let t = 0; t <= 1800; t += .11) {
      weather.tick(t); const wind = Math.atan2(CU.uCloudW.value.y, CU.uCloudW.value.x), cur = {cov: weather.cov, depth: weather.depth, speed: weather.speed, wind};
      if (prev) for (const k in cur) { let d = Math.abs(cur[k] - prev[k]); if (k === 'wind') d = Math.min(d, 2 * Math.PI - d); maxD[k] = Math.max(maxD[k], d); }
      cmin = Math.min(cmin, cur.cov); cmax = Math.max(cmax, cur.cov); prev = cur; total++; if (cur.cov > .03) any++;
    }
  }
  for (const k in lim) ok(maxD[k] < lim[k], `${kind}：${k} 变化过快（每 0.11 秒 ${maxD[k].toFixed(4)} > ${lim[k]}）`);
  const rng = {clear: [0, .14], few: [.0, .45], broken: [.15, .70], overcast: [.30, .85]}[kind];
  ok(cmin >= rng[0] - 1e-9 && cmax <= rng[1] + 1e-9, `${kind}：覆盖率范围应在 ${rng}，实际 ${cmin.toFixed(2)}~${cmax.toFixed(2)}`);
  if (kind === 'clear') ok(any < total * .30, `晴天大部分时间应该没有云（有云占 ${(any / total * 100).toFixed(0)}%）`);
  if (kind === 'overcast') ok(cmin > .25, '阴天覆盖率不该掉到很低');
}
// 3) 测试档：参数固定、云影必现（覆盖 ≥ 45%、深度 ≥ 0.5），与种子无关
const tv = [];
for (const s of [1, 2, 3, 99999]) { weather.setMode('test'); weather.reseed(s); weather.lastT = null; for (let t = 0; t < 600; t += 5) { const r = weather.tick(t); tv.push([weather.cov, weather.depth, weather.master, r]); } }
ok(tv.every(v => v[0] === .5 && v[1] >= .59 && v[2] === 1 && v[3] === true), '测试档应固定 覆盖 0.5 / 深度 0.6 / 总开关 1 / 需要重画');
// 4) 关档：不重画、总开关 0
weather.setMode('off'); ok(weather.tick(10) === false && weather.master === 0, '关档不该触发重画');
// 5) 晴天时不触发重画（省电）；自然档从晴到云是平滑淡入
weather.setMode('natural'); weather.reseed(1); weather.params.kind = 'clear'; weather.params.covBase = -.07; weather.params.amp = .6; weather.params.beamBase = 0; weather.lastT = null;
let redraws = 0, firstT = null; for (let t = 0; t < 1200; t += .11) { if (weather.tick(t)) { redraws++; firstT ??= t; } }
ok(redraws < 1200 / .11 * .6, `覆盖率为 0 基准的晴天，大部分时间不该重画（重画 ${redraws} / ${Math.round(1200 / .11)}）`);
// 6) 同一种子同一时刻结果一致（确定性）
weather.setMode('natural'); weather.reseed(4242); weather.lastT = null; for (let t = 0; t < 100; t += .11) weather.tick(t); const a1 = [weather.cov, weather.depth, CU.uCloudO.value.x];
weather.reseed(4242); weather.lastT = null; for (let t = 0; t < 100; t += .11) weather.tick(t); const a2 = [weather.cov, weather.depth, CU.uCloudO.value.x];
ok(JSON.stringify(a1) === JSON.stringify(a2), '同种子同时间应得到相同结果');
// 7) 云缝光束（1.48）：只生在棋盘上、测试档会有光束、晴 / 关档没有、跟着风向漂、数量不超过上限
{
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 2, .1, 200); cam.position.set(0, 26, 20); cam.lookAt(0, 0, 0); cam.updateMatrixWorld();
  const box = new THREE.Box3(new THREE.Vector3(-20, -1, -12), new THREE.Vector3(20, 1, 12));
  const run = (mode, kind, secs) => {
    const sh = new LightShafts(scene, new THREE.Vector3(-8, 16, 9).normalize(), {bounds: () => box});
    weather.setMode(mode); weather.reseed(2024); if (kind) { weather.params.kind = kind; weather.params.covBase = {clear: -.07, broken: .45, overcast: .65}[kind]; weather.params.beamBase = {clear: 0, broken: .16, overcast: .20}[kind]; weather.params.amp = kind === 'clear' ? .6 : 1; }
    weather.lastT = null; sh.begin(cam, 10, 1); let outside = 0, maxLive = 0;
    for (let t = 0; t <= secs; t += 1 / 30) { weather.tick(t); sh.update(t); for (const it of sh.items) if (it.s > .2 && !(it.x > box.min.x && it.x < box.max.x && it.z > box.min.z && it.z < box.max.z)) outside++; maxLive = Math.max(maxLive, sh.items.length); }
    return {sh, outside, maxLive};
  };
  const tst = run('test', null, 90), ov = run('natural', 'overcast', 90), clr = run('natural', 'clear', 90), off = run('off', null, 20);
  ok(tst.maxLive >= 3 && tst.maxLive <= 12, `测试档应有 3~12 道光束，实际最多 ${tst.maxLive}`);
  ok(ov.maxLive >= 2 && ov.maxLive <= 12, `阴天应有光束，实际最多 ${ov.maxLive}`);
  ok(clr.maxLive === 0, `晴天不该有光束，实际 ${clr.maxLive}`);
  ok(off.maxLive === 0, '关档不该有光束');
  ok(tst.outside === 0 && ov.outside === 0, `看得见的光束（强度 > 0.2）不该出现在棋盘外（出界 ${tst.outside + ov.outside} 次采样）`);
  // 切到关：光束淡出并清空
  weather.setMode('off'); for (let t = 90; t < 100; t += 1 / 30) tst.sh.update(t); ok(tst.sh.items.length === 0, '切到关档后光束应淡出并清空');
}
console.log(bad ? '✗ 天气自检失败 ' + bad + ' 项' : '✓ 天气：分布 / 风向 / 平滑 / 测试档 / 关档 / 省电 / 确定性 / 光束 全部通过');
process.exit(bad ? 1 : 0);
