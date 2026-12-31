// 启动清单自检（1.49）：每个带 <!--GM-BOOT--> 的页面里的 src/*.js 清单必须和仓库里实际的 js 文件一一对应。
// 起因：1.43 / 1.45 / 1.48 新增 vehicle-lod.js / cloud-fx.js / light-shafts.js 时漏跑了 `npm run stamp`，这些文件没进清单 = 不带 ?v=版本号，
// iOS 独立 PWA 可能一直吃旧缓存（修法：新增 / 删除 / 改名 src 下的 js 后必须 `npm run stamp`，这里会拦住）。
import fs from 'fs'; import path from 'path';
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const walk = d => fs.readdirSync(path.join(root, d), {withFileTypes: true}).flatMap(e => e.isDirectory() ? walk(path.posix.join(d, e.name)) : [path.posix.join(d, e.name)]);
const actual = new Set(walk('src').filter(f => f.endsWith('.js')).map(f => f.replace(/^src\//, '')));
const pages = [...fs.readdirSync(root), ...(fs.existsSync(path.join(root, 'tests')) ? fs.readdirSync(path.join(root, 'tests')) : []).map(f => 'tests/' + f)].filter(f => f.endsWith('.html'));
let bad = 0, n = 0;
for (const page of pages) {
  const html = fs.readFileSync(path.join(root, page), 'utf8'); if (!/<!--GM-BOOT/.test(html)) continue; n++;
  const m = html.match(/FILES\s*=\s*(\[[^\]]*\])/); if (!m) { console.log('✗ ' + page + '：找不到 FILES 清单'); bad++; continue; }
  const listed = new Set(JSON.parse(m[1]));
  const missing = [...actual].filter(f => !listed.has(f)), extra = [...listed].filter(f => !actual.has(f));
  if (missing.length || extra.length) { bad++; console.log(`✗ ${page}：清单与实际不符，缺 ${missing.join(', ') || '无'}；多 ${extra.join(', ') || '无'}。请运行 npm run stamp`); }
}
console.log(bad ? '✗ 启动清单自检失败 ' + bad + ' 个页面' : `✓ 启动清单：${n} 个页面的 src js 清单与仓库一致（${actual.size} 个文件）`);
process.exit(bad ? 1 : 0);
