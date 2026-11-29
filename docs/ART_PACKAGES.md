# 美术包版本表

> 版本号取自各包 README / 清单；有出入请以你的包为准并更正这里。`状态` = 当前集成层是否在用。

| 族 | 位置 | 版本 / 入口 | 状态 |
|---|---|---|---|
| 海 | `art/water/sea-*` | V08 性能版（`createSeaRegion`，relief 取 0 以与岸格水面同高） | 在用 |
| 海岸·基础 | `art/water/shoal-*`, `cliff-*`, `coast-final`, `coast-performance` | 浅滩 A7.3 / 断崖 C2（被 MT2、河口、海湾图调用） | 在用 |
| 海岸·MT2 | `art/water/coast47-*`, `coast-topology.js` | 47 种邻接 + 浅滩 / 断崖按格混合（`planCoast47`, `createCoast47`） | 在用（群岛、河口图） |
| 河流 | `art/water/river-performance`, `river-r61-*` | R6.1 性能版（256 种邻接已验证） | 在用 |
| 河口 | `art/water/river-mouth*.js` | M2（MT2 兼容；左右岸型可混合） | 在用（河口图） |
| 桥梁 | `art/terrain/bridges/` | A 型河桥 / B 型跨海桥 + 桥面高度 API（`getBridgeSurfaceY`） | 在用 |
| 山 | `art/terrain/mountain/` | AB 最终双版（A 单峰 / B 双峰 × 4 朝向，高度系数 0.90–1.10） | 在用（性能版） |
| 道路 | `art/terrain/terrain-batch1.js` | R1（含中线导向；R2 已收到未换） | 在用 |
| 六建筑 | `art/terrain/terrain-buildings / -transport`（原版）+ `building-performance / buildings-performance / dockyard-terrain / buildings-index`（性能版 + 港口地形） | V1.6 R3 双版本 + P1 性能版 + D1 港口地形（`mountDockyardOnTerrain`，自动选朝向） | 在用（群岛图有船坞） |
| 树林 | `art/terrain/forest/` | 树林包 V1.0 双版本（`createForestRegion` 按 3×3 地块合批） | 在用（静止合批，挤开 / 缓动时回到逐棵） |
| 自然（其余） / 交通 | `art/terrain/terrain-nature.js` 等 | 旧版 | 在用 |
| 轻坦 | `art/units/tank-light/` | V1.5 行进 + 开火动画，性能版 | 在用 |
| 中坦 | `art/units/tank-medium/` | V3.2 性能版 | 在用 |
| 重坦 | `art/units/tank-heavy/` | V1.2 性能版 | 在用 |
| 沙漠 / 沼泽 | `art/terrain/desert-swamp/` | V1.0 Final R3（性能版：3×3 格分区合批；游戏里沙漠用 varied（每格高度 / 朝向不同）×0.6，沼泽 standard + 按格道具；本仓库对 createSwampRegion 加了 propVariant 选项（按格选芦苇 / 枯木），其余源码未改） | 在用 |
| 步兵 | `art/units/infantry/` | V6.12P（F1 侧脸 + B1 军靴 + W2 左手 + 四色阵营），批量版 | 在用 |
| 反坦克步兵 | `art/units/infantry/anti-tank-*` | V1.6P，批量版 | 在用 |
| 自行火炮 | `art/units/artillery/`（`artillery-performance.js` 入口；`artillery-v2_1_1.js` 共同工厂、`artillery-original.js` 原版、`shared/` 履带运动 + 开火特效） | V2.1.1 动画双版本（静止外形同 V2.0；行进 + 开火动画，接口与坦克一致；战场用性能版） | 在用（1.07 起，替换 V2.0） |

| 快速侦察车 | `art/units/scout/`（`scout.js` 入口，调用时 `performance:true`） | V1.3（性能版：四轮、转向、机枪点射） | 在用（1.16 起，经 `game/units/wheel-family.js` 适配） |
| 装甲运输车 | `art/units/apc/`（`apc-performance.js` 入口） | V1.6.1（六轮、转向；`setDoors` 开门暂未接玩法） | 在用（1.16 起，经 `wheel-family.js` 适配） |
| 多管火箭车 | `art/units/mlrs/`（`mlrs-performance.js` 入口；`mlrs-animation.js` 展开 / 连射状态机、`wheel-motion.js` 轮式运动） | V1.5.1（展开 / 八管连射；模型自带的小火箭在游戏里隐藏，改由 `shell-fx.js` 的炮弹飞向目标） | 在用（1.17 起，经 `wheel-family.js` `createMLRSUnit` 适配成自行火炮接口） |

## 已收到、尚未接入

道路最终版 R2（现用 R1，R2 统一了标线节奏）。防空炮、防空导弹（陆军 11 种里仅剩这两个没建模）。

## 换包流程

1. 把新包里的运行文件放到对应族目录，**同名文件整体覆盖**，不手改。
2. 只把 `./vendor/three.module.js` 改成 `three`、`./palette.js` 改成 `palette`；若包里的相对导入与仓库目录结构不同，按新位置调整。
3. `npm test` 通过后再提交；在这张表里更新版本。
