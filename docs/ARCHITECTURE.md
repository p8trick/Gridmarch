# 结构与约定

## 1. 分层

| 层 | 目录 | 谁改 | 说明 |
|---|---|---|---|
| 美术资产 | `src/art/` | 美术流程（新包进来整体替换） | 程序化模型：入口函数返回 `THREE.Group`；不含游戏规则 |
| 集成层 | `src/game/` | 开发 | 把美术接成世界：地图数据、通行、站位、开火、高度、校验 |
| 应用 | `src/app/` | 开发 | 当前是测试页（面板 / 相机），正式游戏替换这一层 |

规则：`art/` 不依赖 `game/` 和 `app/`；美术模块之间可以互相依赖（例如河口依赖海岸、桥依赖 `coast-performance.js`）。

## 2. 模块解析（importmap + 版本号启动脚本）

各页面（`index.html`、`tests/*.html`；`index.html` 用 `self="1"` 只生成 importmap，入口由 home.js 按需 import）的 `<head>` 里有一对注释 `<!--GM-BOOT entry="…" css="…"-->…<!--/GM-BOOT-->`，中间是 `tools/stamp.mjs` 生成的启动脚本。它启动时读网址里的 `?v=`（版本号只在 `index.html` 的 `GM_VERSION`，主页跳转时带上；直接打开无 `?v=` 就用时间戳），然后：
1. 用 `document.write` 写出 importmap：`three → src/vendor/three.module.js`、`palette → src/art/palette.js`，并把 `src/` 下**每个 js** 映射成 `路径?v=版本号`（three.js 不带版本，永远走缓存）；
2. 再写出样式表和入口模块的 `<script type="module">`。

美术模块里一律写 `import 'three'` / `import 'palette'`，其余是相对路径；浏览器按解析后的完整地址查 importmap，所以相对 import 也会被换成带版本号的地址。Node 测试用 `tools/loader.mjs` 做同样的裸名映射。新增 / 删除 / 重命名 js 后运行 `npm run stamp` 更新清单（清单漏了某个文件也不会坏，只是那个文件不带版本号）。新测试页：复制一个现有页面，改 `entry` / `css` 即可。

> 美术包的原文件里写的是 `./vendor/three.module.js` 和 `./palette.js`。放进仓库时只改这两种导入（其余相对导入若跨目录需要按新位置改）。换新版本时同名文件整体覆盖即可，不要手改美术文件。

## 3. 世界约定（所有模块共用，别随意改）

- 一格 = 2 个世界单位；格 `(cx,cz)` 的中心在世界 `(2cx, 0, 2cz)`，格内局部坐标 `[-1,1]²`。
- 高度：陆面 `y=0`，水面 `y=-0.3`（`WATER_Y`），棋盘底 `y=-1.6`（`BASE_Y`）。
- 草色**只由棋盘格色块决定**：`boardGrass(cx,cz)`（`(cx+cz)&1` 交错 `P.grass / P.grassAlt`）。水域组件里"草"的顶点色在装配时被统一改成它（`retintGrass`，沙 / 岩 / 土 / 水不动）。以后只改调色板，所有水岸地块自动跟随。
- 材质共用：全部模块从同一个 `palette.js` 取 `MAT_TERRAIN` 等，避免多份材质实例。

## 4. 地图 = 数据

`map-builder.js` 的 `PRESETS[名字]`：`x/z` 范围、`seed`、水域描述（`topology` / `mouth` / `corner`）、`bridges`、`layout`（山 / 路 / 林 / 建筑 / 单位）。

- 水域三条路径：**MT2 拓扑**（`topology`：给陆格集合，47 种邻接自动出岸线，`coastType: shoal | cliff | mixed`）、**河口**（`mouth`：MT2 海岸 + 河口 M2 + 入口段 + 上游河）、**海湾**（`corner`：旧的单转角海岸模块，保留作回归）。
- 陆地棋盘格由 `world.js` 自己画（只画 `typeAt === 'land'` 的格）；水域组件负责海面 / 岸线 / 河。
- `validateLayout()`：建筑 / 树 / 山 / 路 / 单位必须在平原上且互不重叠；单位不进海，只有步兵进河；桥格下面必须是对的地形。**违规直接抛错**，不会悄悄渲染出来。

## 5. 集成契约

- **站位与高度**：海岸格用 MT2 的 `groundAnchor`（`water.anchorAt`）；桥格用桥的 `getBridgeSurfaceY(group, x, z)`（静止取格心，行进中逐帧取脚下）；河里步兵按身高 27% 涉水（`WADE_DEPTH`，水面不透明，沉下去的部分被遮住）；山格用 `getMountainStandPoint`（有单位的山格切驻扎顶面）。
- **步兵批量绘制**：步兵 / 反坦克步兵是实例批量绘制，模型不在场景图里。`infantry-actors.js` 给世界一个 actor 接口（`setMode/advance/shoot/update/clip`），`actor.root` 是不可见包围盒占位；每帧渲染前 `world.beforeRender()` 把占位的世界变换同步给逻辑单位并刷新实例矩阵。阵营色是包内的四色（`faction`）。
- **坦克**：行进时 `advanceMotion(l,r)`（差速：yaw 增大 = 向左转 → 右履带多走）；开火前炮塔转向最近敌人（`setAim` 偏航相对车体），开火期间 `aimLock` 防止重绘把炮塔拉回。
- **按需渲染**：只有动画 / 移动 / 开火期间才持续出帧；`world.update` 返回是否仍在活动。
- **桥是叠加物**：桥格仍是水（河 / 海）地形，另有 `bridgeByCell`；`terrainAt` 返回 `'bridge'`，对陆军可通行。桥必须直线，编辑器放桥时校验"直的水段"即可。

## 6. 已知限制（以美术包自己的说明为准）

- 一格宽的陆条 / 岬角 / 孤礁：MT2 已支持，但站位圆盘没验证（单位身体可能探出水面）。
- 河口只支持直入海、两侧为直岸；与岛屿海岸的其他相接方式没有。
- 桥只支持直线；桥头旁必须是直岸。
- 水域面数偏高：群岛 / 形状陈列图约 13.7–15.2 万面（每个水域格约 2100 面），尚未做外海 LOD。
- 没有实机帧率对比数据。

## 7. 测试

`npm test`：`check-layout`（所有预设布局校验）、`check-water-seams`（每个预设里"不同组件相邻"的格边：高度与顶点色，每边 49 点）、`check-coast-blob47`（高战式 47 种邻域逐一喂给规划器，必须全部接受）。接缝检查里个别"超差"样本若落在沙 → 草过渡带，不是真接缝（颜色两侧相近）。

## 8. 发布时要做的（现在还没做）

当前是 80 多个 JS 模块按需加载（开发 / GitHub Pages 直接跑没问题）。iOS PWA 冷启动会发 80 多个请求。**现阶段不做 Service Worker、不做打包**（开发期要方便迭代；单个模型也要能单独升级）。游戏稳定后再评估：
1. 构建期合并成 4~5 个分块（three / terrain / water / units / game），源码仍保持分散；
2. Service Worker 预缓存分块，带版本号，换版本整体失效；
3. 美术包的版本记录进 `docs/ART_PACKAGES.md`，换包时同步更新。

## 9. 战场页与关卡

- `src/battle/main.js`：关卡 → `buildWorld({preset})` → 相机 → 触控 → 按需渲染循环。`camera.js`：战术相机（视距按“短边格数”，90° 旋转动画）。`stage.js`：虚拟横屏舞台（见 `docs/HANDOFF.md` §5）。
- `src/game/levels/level1.js`：第一关生成器，`makeLevel1(seed)` 返回一个 `PRESETS` 同格式的预设（含 `topology`、`river`、`bridges`、`layout`）；`levels/index.js` 把它注册进 `PRESETS` 供检查脚本使用。
- `buildWorld` 接受 `{preset}` 直接传入预设；棋盘范围随预设变化；`world.sunFollow(x,z)` / `setShadowRadius(r)` 让阴影跟着相机；纯陆地图（无水格）、内陆河（`preset.river`）都支持。

## 10. 文档与版本快照

`docs/HANDOFF.md`（现状 + 决策 + 下一步，唯一必读）、`docs/HOME.md`（主页）、`docs/ART_PACKAGES.md`、`docs/CHANGELOG.md`（每个版本改了哪些文件）、`docs/manifests/*.json`（每个版本的文件指纹，`tools/pack.mjs` 靠它生成升级包）、`docs/archive/`（历史文档，不读）。

## 11. 战场新增模块（0.91–1.00）

- `src/rules/save.js`：`serializeGame / restoreGame / terrainSig`，纯 JSON，存档 = 种子 + 引擎状态（地形由种子重生，签名不符拒绝恢复）。`engine.js` 的 `g.stats[玩家]`（生产 / 损失 / 击毁 / 占领 / 收入 / 军费 / 解散）、`summaryOf(g)`（现存 / 据点 / 中立据点）、`disband(g,id)`、`g.winReason / winCell`。
- `src/battle/result.js`（胜利结算：左胜利牌 + 右蓝红对照表；「看战场」收成底部横幅）、`intel.js`（战场情报，长按找单位键）：两者共用 `.res-*` 样式，数据都读 `summaryOf`。
- `src/battle/sfx.js`：WebAudio 合成音效，**两个声音库** `ui`（菜单：主页 / 设置 / 暂停菜单 / 结算）和 `game`（战场内操作 + 战斗 + 移动 + 兵工厂）。`install()` 在 `document` 捕获 click 统一出声（`kindOf` 按元素归类，`MENU` 选择器决定哪些算菜单）；棋盘点按、战斗、移动由 `main.js` / `world.js` 回调直接 `sfx.play(名, 库, 延迟, 音高)`。`world.setOnFire / setOnMove` 是世界给战场的两个出声钩子。开关 `gridmarch.sfx`。
- 存档键 `gridmarch.save`（单槽，带 `gid`）。`askConfirm(标题, 说明, 确定字, 回调)` 复用结束回合的确认框。

## 12. 1.30–1.38 新增模块
- `src/game/water-fx.js`：水面。`createWaterFx(water)` 在地图生成完旧水面网格后：量岸线 → 光栅化成距离图（RGBA8）→ 河格连成图算流向图（RGBA16F）→ 把海 / 浅滩 / 断崖和河面几何换成「每个水格一个四边形」→ 给材质注入现代水色着色器（`WATER_GLSL`：`wModern`）→ 给沙滩加湿沙。返回 `fx`：`u`（`uTime / uAct / uStyle / uSdf / uFlow / uBox`）、`on / riverOn / vis`、`boxes / riverBoxes`、`stats`。`world.js` 只剩 `wfx` / `flow` / `flowTick` / `waterTick` / `setWaterStyle`。
- `src/game/static-merge.js`：`mergeStaticGroup(group, {castShadow, name})`，把组里「建好后不动」的普通网格按材质合并（目前只用于道路）。
- `src/art/units/infantry/infantry-lod.js`：`setUnitLod(unit, kind, level)`，kind = `'at' | 'basic'`；低等级几何来自 `createAntiTankBaseline / createInfantryBaseline({detail})`，按「父关节名 / 网格名 / 金属度」配对，缓存在模块内。`infantry-actors.js` 的 `setInfantryLod(level)` 对全体步兵（含空闲池）切换，新造的单位先按 0 级加进批再切。`world.setUnitLod / unitLod`。
- `src/battle/main.js`：`pickLod()`（6 / 8 / 10 格 + 滞后）、性能仪表盘（`pm` / `rs` / `panelRender` / `panelTick`；`shadowMap.render` 被包了一层量阴影）、阴影按需更新（`shadowNeed` / `lastCamSig`）、菜单项 `水面风格` `单位细节`。
- `src/art/terrain/terrain-buildings.js`：`door` 标记（总部大门不亮）、附楼小房子的窗户矩形（`userData.windows`）。
- 测试：`tools/smoke-lod.py` `smoke-hud.py` `smoke-shadow.py`；`smoke-bldfx.py` 扩充（窗灯一组 / 水面几何减面 / 距离图 / 流向图 / 待机开关 / 风格开关）。`smoke-fps.py` 自 1.29 起失效（菜单点击目标已变），未修。
- 文档：`docs/backups/1.34-units-art/`（步兵模型改动前备份 + 还原说明）、`docs/ref/场景光影与环境效果方案建议.md`（光影方案原文）。

## 13. 新步兵模型（1.69–1.73，Blender 蒙皮 glb）
- `src/game/units/glb-lite.js`：轻量 glb 加载器（只实现用到的：二进制 glb、骨骼蒙皮、线性插值动画、单张贴图；`loadGlb` / `instantiate` / `loadTexture`）。官方 `GLTFLoader` 不在仓库里。**蒙皮绑定矩阵用单位阵**（网格挂在旋转了 90° 的 Armature 下）；`mixamorig:` 冒号替换成下划线；每个单位 `instantiate` 出独立骨骼。
- `src/game/units/infantry-anim.js`：动作状态机 `InfantryAnimator`（idle / aim / walk / run(=冲刺) / 开火 / 阵亡，淡入淡出）+ `pickDeath(relDeg, kind, seed)`（按攻击者方位选阵亡片段，左侧用 `body.scale.x` 取负镜像）+ `rateFor` / `GAIT_REF`（播放倍率）。
- `src/game/units/infantry-glb-actors.js`：战场 actor，接口和旧实例批步兵一致；预加载 `preloadGlbInfantry()`（`battle/main.js` 建世界前最多等 8 秒，失败退回旧模型）；`GLB_SCALE`；3 档 LOD（游戏 0..3 档 → 0/1/2/2）；变灰（首次变灰复制材质打 `art/gray.js` 补丁）；枪口火光 Sprite；对象池；`createGlbInfantryPreview(team)` 给 `battle/unit-models.js`（兵工厂转台、长按详细面板）。
- 开关：画质菜单「新步兵模型」（`gridmarch.glbInf`，下一局生效），网址 `&glb=0` 强制旧模型（1.81 起反坦克兵也受它管）。**测旧模型内部的冒烟（smoke-lod / smoke-idle）URL 要带 `&glb=0`。**
- 素材：`assets/infantry/`（glb ×7 + 4 张阵营贴图），不嵌进代码。尺寸约定见 `docs/SIZES.md`。

### 13.1 新反坦克兵（1.81）
- 素材 `assets/infantry/`：`at_infantry_lod0/1/2.glb`（8.4k / 4.6k / 3.1k 面，27 根骨 = 步兵 26 根 + `WeaponSocket_Back`）、`at_infantry_anims.glb`（14 个 `at_*` 片段）、`weapon_launcher_lod0/1/2.glb`、`projectile_rocket.glb`；**贴图和步枪复用步兵的**（同一张 UV）。
- 实现：还是 `infantry-glb-actors.js`，`createGlbInfantryActor(team, 'at')`（`kind`）；素材在 `loadAT()` 里单独加载、单独兜底（失败只让反坦克兵退回旧实例批）；`glbATReady()`；池 key `glbat:<team>`。`InfantryAnimator` 新增 `opts.names`（片段名覆盖）/ `opts.prefix`（阵亡片段前缀 `at_`）。
- 武器：火箭筒在 `WeaponSocket_R`、步枪在 `WeaponSocket_Back`（零偏移）；3 档 LOD 同时切身体 / 火箭筒 / 步枪。**换枪（1.83 起是持续状态）**：`actor.setWeapon('rifle')` = 枪到右手、筒挂到 `WeaponSocket_Back`（素材补丁 v2.1 的两组偏移：稍息 `idle` / 战斗 `combat`，切换 0.12 秒平滑），动画名换成步兵的 `idle_aim` / `fire_stand` / `idle_stand` / `idle_stand_alt`（clips 里合并了这四个）；只有 `setMode('walk'|'run')` 和阵亡才换回火箭筒。战场侧（`main.js`）用 `unit.wpn` 记录并随存档走：警戒时按面向的敌人选（`wpnVs`），实际开火 / 还击用什么就保持什么。对步兵（副武器）开火 = 步枪。
- 火箭弹：`shoot(2, delay, {launch})` 在开火第 3 帧（约 0.067 秒）调 `launch(枪口世界坐标)`，`world.playAttack` 里用 `shellFx.launch(..., {mesh: glbRocketMesh(), scale: 1.8, arc: .3, T, boom: .75})` 近乎平射飞向目标、落点爆炸；`shellFx.launch` 新增 `mesh / scale / arc / T / boom` 选项（自带弹体不 dispose 共用材质）。**注意 `shoot` 的第一个参数是倒数计数器，2 = 实际只放 1 发**（传 1 一发都不放）。筒口 / 筒尾后焰位置取素材 README §4（枪口 `(0,.1441,.5956)`，后喷 `(0,.1441,-.5737)`，挂点局部坐标）。
- 兵工厂 / 详细面板特写：`createGlbATPreview(team)`（LOD0 + 火箭筒 + 背后步枪，`at_idle` 第 0 帧静态姿势）。
- 测试：`tools/smoke-atglb.py`（挂点 / LOD / 换枪 / 火箭弹放出并落地 / 阵亡片段 / 特写）。
- **坑（1.84）**：`WeaponSocket_Back` 的 rest 位置不是零（挂在 Spine2 下，约 (0.21, −0.30, −0.09) + 旋转）。素材 README 的「复位成 0」是错的——持枪时（步兵动作没有这个挂点的轨道）置零会让火箭筒穿过身体。只能还原成出厂值（`sockBRest`）。

## 14. 性能 / 视觉实现细节（1.80 窗口结束时从 HANDOFF §2 搬来，原文未改）
**格子渲染规则（`world.js` `buildTiles` / `edgeStrip`）**：所有格子底色和轮廓画在同一高度的「虚拟地面」`GRID_Y = .1`（桥格跟桥面）；山 / 海岸浅滩峭壁 / 河 / 海 / 沙丘 / 沼泽（`isRough`）关深度测试、整格铺满，平地 / 树林 / 建筑 / 道路开深度测试。代价：粗糙地形上的单位 / 树会被淡淡罩色；水面格色块略高于水面（有悬空感，【未验证】）。**点击判定原则【已定】**：点在哪个格子的**地面**范围内就算哪一格，山峰凸进邻格只是画面（`cellFromRay` 只对桥面再取一次；别再按「屏幕上看到的山」判定——1.10 改反过一次，1.11 撤回）。
- **水面（现代风格，1.32–1.34）**：海 / 浅滩 / 断崖 / 河的几何已换成「每个水格一个四边形」，水色全部在着色器里实时算（`src/game/water-fx.js`）。用两张小图：距离图（RGBA8，每世界单位 5 像素，R 离海岸 / A 离河岸）+ 河流向图（RGBA16F，s = 沿河坐标往下游增大 / n = 偏离河中线）；**先从旧水面网格量出这两张图再把旧网格丢掉**（所以加载仍先生成旧网格，多花约 0.15–0.4 秒【未验证真机】）。风格只剩 平滑 / 卡通（画质菜单「水面风格」，默认卡通，存 `gridmarch.waterStyle` = 1 / 2）；「经典」「海浪推进」已删。河：和海同一个蓝但更浅、强流向、岸边白沫；深浅水交界用噪声扭曲（不是海岸线的平行等高线）。沙滩湿沙（`aBeach`，潮位约 12 秒）。**河口 / 引水段（`mouth` / `approach`）仍是旧画法**（战场关卡不用，只有测试页 estuary 预设）。时间 uniform 共用，`waterTick` 20 帧/秒、`flowTick` 30 帧/秒，跟「待机动画」开关。测试页 `tests/sea-modern.html`（入口：单位×地形测试页「现代海水」）是现代海水的独立预览（整张图 2 个三角形）。
- **步兵 LOD（1.35–1.36）**：生成器 `soldier-v5_2.js` 加 `options.detail`（0 = 原样，输出与 1.34 逐位相同；1 / 2 / 3 精简：倒角盒子→12 面方块、圆柱 / 管 / 头盔带减段、迷彩色块放大、丢小零件）；`infantry-lod.js` 运行时按「父关节名 / 网格名 / 金属度」把部件的 `geometry` 换成低等级版本，批量绘制 `sync()` 自动换桶；阵营色用 `geometryFor`（已导出）。档位按缩放：< 6 格 0 级、6–8 格 1 级、8–10 格 2 级、≥ 10 格 3 级（滞后 ±0.15 格）。**相机是正交的，屏幕各处同大小，所以 LOD 只看缩放，不分中心 / 边角。** 画质菜单「单位细节」：自动 / 最高（= 0 级）/ 最低（= 3 级），存 `gridmarch.unitLod`。面数：步兵 29.5k → 11.7k / 8.7k / 6.6k，反坦克兵 37.1k → 15.3k / 11.8k / 8.8k；5 / 11 格并排截图几乎看不出区别。**模型改动前的原样备份在 `docs/backups/1.34-units-art/`（有还原说明）**。单位×地形测试页不接 LOD（始终 0 级）。
- **阴影（1.37）**：`shadowMap.autoUpdate = false`，只在镜头 / 视距 / 朝向变了（出帧前直接比较）、单位在动、`mark()`、兵工厂转台 / 详细面板开着时更新（`shadowNeed`）；水 / 河 / 蓝格 / 光圈的重画不更新阴影；待机动画的影子约 5 次 / 秒；阴影相机半径贴合视野（`world.fitShadow`：3.5 / 7 / 11 格 → 12 / 20 / 28，原来固定 33）。**阴影那一遍比画面还重**（7 格、种子 1 + 8 个测试单位：画面约 7.8 万、阴影约 12.6–13.6 万三角形；three 的 `info.render` 在阴影那一遍之后会清零，所以它只是画面那一遍，阴影靠包一层 `shadowMap.render` 单独量）。
- **地形细节档**（1.40 山、1.41 森林 + 沼泽）：生成器各加 `detail`（0 = 原样、逐位相同；已用哈希 / 顶点对比证明），按缩放自动换：`main.js` 的 `TERRAIN_LOD = [0, 0, 1, 2]`（跟步兵 LOD 档走：< 8 格原样、8–10 格 1 档、≥ 10 格或手动「最低」2 档；山 / 森林 / 沼泽 / 车辆共用）。种子 1：山 34,872 → 25,056 → 14,256；森林 15,176 → 10,764 → 7,838；沼泽 11,506 → 8,092 → 4,980。森林区域整片重建（跨档时一次），沼泽 1 / 2 档第一次用到才建并缓存。**改动前原样备份**：`docs/backups/1.38_mountain/`、`docs/backups/1.40_forest-swamp/`。
- **车辆远景简化**（1.43，`src/game/vehicle-lod.js`）：对名字像行走部分的网格（`/wheel|roll|track|pads|links|tire|tyre|road/i`）做**顶点聚类**简化，车身 / 炮塔 / 炮管不动；原几何保留，换档只换 `mesh.geometry`；太细长的零件（履带橡胶带）用粗网格会塌成空，自动换更细重试、仍不行保留原几何。每辆车 1 档约 −40%~−60% 面。**车辆远景阴影（1.44，取代 1.42 的方盒替身——太丑）**：8 格以上行走部分不投影，车身 / 炮塔 / 炮管仍真投影，影子形状和近处一致。40 辆混编 11 格：画面 75.7 万 → 48.5 万面、阴影 75.4 万 → 42.7 万面。
- **雪天积雪（1.77–1.79）**：`cloud-fx.js` `SNOWD`，插在 `normal_fragment_maps` 之后改 `diffuseColor`（光影 / 云影 / 接触阴影照常作用在雪上）。【已定】平原几乎盖满（基础量 0.97，雪量固定 90%，`SNOW_AMT`；他要「雪天全军行动力下降 → 地面一眼是雪」）；**格子感换成雪面棋盘明暗 7.5% + 细格线 6%**（只画地面）；公路薄（0.22）；**沙漠 / 沼泽整格不积雪**（`uSnowMask`：66×66 格子许可图，`setSnowMask()` 在 `world.js` 换关卡时按 `SAND_SET + SWAMP_SET` 重建，按世界 xz 查，站在这些格上的树 / 石头也不积）；**每棵树冠都有雪**（绿色 + 离地高，细噪声）；陡屋面也挂雪（高处放宽 0.18–0.50）、背阴面加底光 `SNOW_LIFT`；水面不积；闪点很轻。**所有作战部队不积雪**：材质 `userData.noSnow`，`uSnowK` 用 getter 活读，雪天每 12 帧 `markNoSnow()` 扫全部单位（老模型步兵换 LOD 会产生新材质，只在建模时标会漏）。调试 `&precip=snow&snowk=1`；`tools/smoke-snow.py`。雪天仍用晴天光照、不推进云影。
