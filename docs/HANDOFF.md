# 方寸战线 Gridmarch 交接（2.34，本窗口结束）

新窗口从 **2.35** 起，主题：**做 AI（电脑对手）**。模型进展见 `docs/MODEL_STATUS.md`，旧交接在 `docs/archive/`。

## 本窗口（2.31–2.34）
- 修好 `smoke-save`、`smoke-apc`。
- 删经典棋盘断层、开发预览页（`blur-tip.html` 是玩家用的提示页，保留）、旧建筑建模和「新建筑模型」切换。
- 2.34 待真机验收：进局与继续旧档、船坞 / 机场、兵工厂小窗、长按详细面板、占领换色。

## 待查：PC 端 Chrome 严重卡顿
- 中坦从兵工厂出发最长帧约 500ms；平地约 33ms。面板里更新 1–2ms、渲染 2–4ms，其余 212–496ms。
- 撤销后重走仍卡（多次），基本排除只是首次编译。是否 2.34 引入未验证；手机端未做同样测试。
- 下一步：他晚上用 PC 录 Chrome Performance 发来。他认为解决后手机端也能减轻（未证实）。

## 其他待办
- 重坦及其余 Blender 模型、棋盘断层岩体（等他建模）。
- 防空炮、防空导弹未接入；海空军未做；只有第一关；帮助文档、背景音乐未做。
- 雪天湖边断崖小绿边；`estuary` 测试图河口切面。

## 流程要点
- 日常只给 `升级包_x到y.zip`（`tools/pack.mjs`）；完整包 `Gridmarch_vX_XX.zip` 只在窗口结束时给。升级包名不能以 `Gridmarch_v` 开头。
- 每版：`npm run stamp` → CHANGELOG + `GM_VERSION` → `node tools/manifest.mjs <版本>`（留最近 5 个）→ `npm test` → 相关冒烟 → 打包。
- 单条命令超过 300 秒会被杀，测试、冒烟、打包分开跑。冒烟要在同一条命令里起 `python3 -m http.server 8099`。无头浏览器加载慢，等待要留足。
- 动 `src/art` 前先备份。读中文文件用 Python，别用 `cut -c / head -c`。
- iOS Safari 不支持 canvas `filter`。
- 接新模型：读素材 README → 量尺寸 → 写适配层 → 冒烟。
