# 方寸战线 Gridmarch 交接（2.40，本窗口结束）

新窗口从 **2.41** 起，先听 2.35–2.40 真机评价。模型进展见 `docs/MODEL_STATUS.md`，旧交接在 `docs/archive/`。

## 本窗口（2.35–2.40）
- 电脑对手：决策在 `src/rules/ai.js`（纯函数），演出在 `src/battle/main.js` 的 `aiTick`。不会装载 / 合流 / 补给，没有难度分级。
- 主页分层：单人（固定对电脑）；多人 → 同屏（开局可设双方玩家 / 电脑、天气、资金加成）、联机（即将开放）。存档 `gridmarch.save` / `gridmarch.save.hot`。
- 防空炮可生产；防空炮、导弹车是纯代码占位模型（`game/units/aa-placeholder.js`），导弹车仍不可生产。
- 坦克（燃料 / 弹药 / 移动）：轻 80/9/6，中 70/8/5，重 60/7/5。

## 主页与模式设想（已定方向）
- 单人以后做关卡战役。联机最多 4 人，沿用 BoxPusher 的 PeerJS 房主权威方案。
- 未做：地图预览和种子号、AI 难度、胜利方式、回合上限、建筑收入档位、3–4 人。不要战争迷雾选项。

## 待验收 / 待查
- AI：是否还送人头、是否缩着不出来、对中 / 重坦的出兵应对。
- 重坦移动 5 是否和中坦太像。若像，可考虑重坦在树林等地形多耗移动力。
- 旧存档里的坦克油弹可能高于新上限，补给后恢复正常（未实测）。
- PC Chrome 兵工厂出走最长帧约 500ms，待他录 Performance。
- 其余 Blender 模型、棋盘断层岩体、海空军、帮助文档、背景音乐。

## 流程要点
- 日常只给 `升级包_x到y.zip`（`tools/pack.mjs`）；完整包 `Gridmarch_vX_XX.zip` 只在窗口结束时给。升级包名不能以 `Gridmarch_v` 开头。
- 每版：CHANGELOG + `GM_VERSION` → `npm run stamp` → `npm test` → 相关冒烟（`smoke-home` / `smoke-ai` / `smoke-save`）→ `node tools/manifest.mjs <版本>`（留最近 5 个）→ 打包。
- 单条命令超过 300 秒会被杀。冒烟要在同一条命令里起 `python3 -m http.server 8099`。
- 开发直达 `?go=battle` 默认两边玩家，加 `&ai=1` 对电脑。
- 动 `src/art` 前先备份。读中文文件用 Python，别按字节切。iOS Safari 不支持 canvas `filter`。
