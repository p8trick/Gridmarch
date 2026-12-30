# 方寸战线 Gridmarch 交接（2.30，本窗口结束）

新窗口从 **2.31** 起。模型和地块进展见 `docs/MODEL_STATUS.md`。旧资料在 `docs/archive/`。

## 本窗口（2.23–2.30）
- Blender 轻坦接入并通过真机，旧代码轻坦已删。
- 燃料启用（高战 2 数值，菜单可关）：参数卡低燃料强化提示；耗尽点单位直接弹菜单 + 提示，有移动范围时保持原逻辑。头顶油泵角标他不要。
- 2.29 耗尽单位点一次取消即回未选中：**待真机确认**。
- 棋盘断层 2.24 仍不满意，暂时跳过；方案见 `docs/BOARD_EDGE.md`。
- 移动卡顿：延后。两条路线真机都有 30ms 左右尖峰，原因未定。

## 下一步（他来定）
- 重坦及其余 Blender 单位模型。
- 棋盘断层岩体模块（等他建模）。
- 清理：旧建筑代码与 `&glbb=0`、`board-strata` 旧断层、旧海水模块（需逐个核对是否在用）。

## 缺口（不含 AI）
- 防空炮、防空导弹无模型和战场接入（`engine-map.js` 的 `MODEL_OF`）；海空军未做。
- 只有第一关；中英帮助文档、背景音乐未做；`src` 里仍有写死中文。
- 老问题未查：`smoke-save.py`、`smoke-apc.py` 失败；雪天湖边断崖小绿边；`estuary` 测试图河口切面。
- 测试页 `units-terrain` 用到 Blender 车辆时要先 preload。

## 流程要点
- 日常只给 `升级包_x到y.zip`（`tools/pack.mjs`）；完整包 `Gridmarch_vX_XX.zip` 只在窗口结束时给。升级包名不能以 `Gridmarch_v` 开头。
- 每版：`npm run stamp` → CHANGELOG + `GM_VERSION` → `node tools/manifest.mjs <版本>`（留最近 5 个）→ `npm test` → 相关冒烟 → 打包。
- 单条命令超过 300 秒会被杀：测试、冒烟、打包分开跑。冒烟要在同一条命令里起 `python3 -m http.server 8099`。无头浏览器帧率低，动画类断言要留足等待时间。
- 动 `src/art` 前先备份。读中文文件用 Python，别用 `cut -c / head -c`。
- iOS Safari 不支持 canvas `filter`，做模糊用渐变。
- 接新模型：读素材 README → 量尺寸 → 写适配层 → 冒烟。
