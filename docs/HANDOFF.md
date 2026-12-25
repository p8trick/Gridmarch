# 方寸战线 Gridmarch 交接（2.03，本窗口结束）

新窗口从 **2.04** 起。旧版长文档：`docs/archive/HANDOFF_到2.03.md`（只在查细节时读）。

## 现状
- 2.03 真机测过，无明显问题。
- Blender 素材已接入：步兵、反坦克兵、总部、大小城市、兵工厂、树、山、沼泽装饰、沙漠装饰（v2，10 件）。
- 地表：沙丘沿用旧版（沙色 #F5BE56）；沙漠 / 沼泽用代码柔边 `desert-organic-edge.js`，只有挨水和棋盘外缘是直边。
- 沙漠装饰按连片分配，每片保底 1 棵仙人掌；沼泽浮叶约 25% 格子没有，其余 1–2 丛。
- 旧步兵 / 树 / 山代码已删，素材全部到齐才建世界。

## 下个窗口
1. **船坞、机场接入**。船坞 v2 素材包他手上有（dockyard.glb / dockyard_pontoon.glb / 阵营贴图），尚未进仓库。尺寸与节点约定见长文档 §2.9。
2. 两者接入后清掉旧建筑代码（`src/art/terrain/terrain-buildings.js` 一族）和 `&glbb=0`。
3. 「棋盘断层补丁」尚未应用（需要正确的文件）。

## 流程要点
- 日常只给 `升级包_x到y.zip`（`tools/pack.mjs`）；完整包 `Gridmarch_vX_XX.zip` 只在窗口结束时给。升级包名不能以 `Gridmarch_v` 开头。
- 每版：`node --check` → `npm run stamp` → CHANGELOG + `GM_VERSION` → `node tools/manifest.mjs <版本>`（留最近 5 个）→ `npm test` → 相关冒烟 → 打包。
- 动 `src/art` 前先备份。冒烟要自己在同一条命令里起 `python3 -m http.server 8099`。
- 读中文文件用 Python，别用 `cut -c / head -c`。
- 接新模型：读素材 README → 量尺寸 → 写适配层 → 冒烟。

## 已知
- `smoke-save.py`「回到主页且有存档」失败，改动前就有，未查。
