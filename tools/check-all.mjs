// 一键检查：布局校验 + 各预设地图的接缝检查 + 海岸 47 种邻域完备性。任何一项失败返回非零（给 CI 用）。
import {spawnSync} from 'child_process'; import path from 'path';
const dir = path.dirname(new URL(import.meta.url).pathname), loader = path.join(dir, 'loader.mjs');
const run = (script, args = []) => spawnSync(process.execPath, ['--no-warnings', '--loader', loader, path.join(dir, script), ...args], {encoding: 'utf8'});
let bad = 0;
const r1 = run('check-layout.mjs'); process.stdout.write(r1.stdout.replace(/.*toNonIndexed.*\n/g, '')); if (r1.status) bad++;
const r3 = run('check-coast-blob47.mjs'); process.stdout.write(r3.stdout); if (r3.status || /拒绝 [1-9]/.test(r3.stdout)) bad++;
const r4 = run('check-rules.mjs'); process.stdout.write(r4.stdout + r4.stderr); if (r4.status) bad++;   // 规则引擎测试（0.33）
const r5 = run('check-engine-map.mjs'); process.stdout.write(r5.stdout + r5.stderr); if (r5.status) bad++;   // 关卡 → 引擎适配器（0.40）
const r6 = run('check-i18n.mjs'); process.stdout.write(r6.stdout + r6.stderr); if (r6.status) bad++;   // 语言包自检（1.02）
const r8 = run('check-stamp.mjs'); process.stdout.write(r8.stdout + r8.stderr); if (r8.status) bad++;   // 启动清单自检（1.49）
const r9 = run('check-weather-rules.mjs'); process.stdout.write(r9.stdout + r9.stderr); if (r9.status) bad++;   // 回合天气规则自检（1.80）
const r7 = run('check-weather.mjs'); process.stdout.write(r7.stdout.replace(/.*toNonIndexed.*\n/g, '') + r7.stderr); if (r7.status) bad++;   // 云影天气导演自检（1.46）
const names = run('list-presets.mjs').stdout.split('\n').filter(l => /^[\w-]+$/.test(l));
for (const k of names) {
  const r = run('check-water-seams.mjs', [k]); const rows = r.stdout.split('\n').filter(l => /边\d/.test(l));
  const flagged = rows.filter(l => !/超差0 /.test(l)).length;
  console.log(`接缝 ${k.padEnd(13)} ${rows.length} 条交界，超差 ${flagged} 条` + (flagged ? '（需人工确认：多为沙草过渡带的采样）' : ''));
  if (r.status) bad++;
}
console.log(bad ? '✗ 有检查失败' : '✓ 全部通过'); process.exit(bad ? 1 : 0);
