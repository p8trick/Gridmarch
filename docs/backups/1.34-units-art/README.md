# 步兵模型备份（1.34，改动前）

1.35 给步兵生成器加了「细节等级」参数（`detail`），本目录是**改动前**的 `src/art/units/infantry/` 整个目录的原样拷贝（不会被页面加载，只是留档）。

## 1.35 改了哪些文件
- `soldier-v5_2.js`：加 `options.detail`（0 = 原样，输出与改动前逐位相同；1 / 2 = 精简版）。
- `soldier-rig.js`：`createSoldier` 多一个 `detail` 参数，≥1 时不套 B1 军靴轮廓。
- `anti-tank-performance.js` / `infantry-performance.js`：`createAntiTankBaseline` / `createInfantryBaseline` 多一个 `detail` 参数，≥1 时不套侧脸修形。
- `infantry-factions.js`：只是把 `geometryFor` 加了 `export`。
- 新文件：`infantry-lod.js`（运行时按等级换几何）；`src/game/units/infantry-actors.js`、`src/game/world.js`、`src/battle/main.js` 接了切换。

## 怎么还原到 1.34 的模型
1. 把本目录 `infantry/` 里的 5 个文件（上面前四项 + `infantry-factions.js`）拷回 `src/art/units/infantry/` 覆盖。
2. 不想要自动细节等级：画质菜单「单位细节」选「最高」（始终完整模型），或在 `main.js` 里把 `ulodMode` 默认值改成 `'0'`。
3. 要彻底拿掉：删 `src/art/units/infantry/infantry-lod.js`，去掉 `infantry-actors.js` 里的 `setInfantryLod` / `setUnitLod`、`world.js` 里的 `setUnitLod` / `unitLod`、`main.js` 里的 `ULOD_KEY` ... `ulodRender` 与「单位细节」菜单行，然后 `npm run stamp`。
