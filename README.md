# 方寸战线（GridMarch）

回合制战棋（高级战争类）。画面是 55° 俯视的 3D 低面数沙盘。美术以 Blender 制作的 glb 模型 + 色板贴图为主（`assets/`），地形、水面、棋盘边缘和部分单位仍由代码程序化生成（`src/art/`）。当前版本见 `index.html` 的 `GM_VERSION`。

## 现状（2.30）

- **玩法**：红蓝对战（单人 AI 还没做）。陆军单位的占领、合流、攻击 / 还击、间接火力、弹药、运输、补给、据点修理与收入、兵工厂生产、占总部 / 歼灭获胜。
- **燃料**（高战 2 设定，菜单可关，下一局生效）：按移动力消耗扣；运输车或己方城市 / 总部 / 兵工厂补满；步兵类不耗。参数卡上低于 1/3 标「燃料不足」；耗尽后点单位直接弹原地操作菜单。
- **天气**：晴 / 雨 / 雪，只影响移动力（菜单可关）。
- **Blender 模型**：步兵、反坦克兵、轻坦、中坦、装甲运输车，六种建筑，树、山、沼泽和沙漠装饰。重坦、侦察车、自行火炮、火箭车等仍是代码模型。
- **未开放**：海军、空军（船坞和机场已上图，点击提示即将开放）。
- **界面**：手机为主（系统竖屏时舞台自动转 90°，见 `src/battle/stage.js`），中 / 英文。

## 本地运行

```bash
npm run serve                 # python3 -m http.server 8080 → http://localhost:8080/index.html
```

手机测试：同一局域网打开 `http://<电脑IP>:8080/`；或部署到 GitHub Pages（Settings → Pages → 根目录，`.nojekyll` 已放好）。

调试网址参数：`?go=battle`（直达战场）、`&seed=N`（固定地图，不带则随机）、`&units=1`（测试钩子）、`&idle=0`（关待机动画，冒烟测试用）、`?debug=1`（帧率与面数）；测试页另有 `?map=…`、`?t=x,z`、`?s=视距`、`?a=转向°`、`?p=俯角°`。

## 目录

```
index.html, home.js, home.css   主页 + 战场（战场是 index.html 里的一个视图）
src/
  rules/     规则引擎：data.js（单位 / 地形 / 伤害表）、engine.js（移动 / 战斗 / 运输 / 补给 / 回合）、combat.js、weather.js、save.js；纯数据 + 纯函数
  game/      把美术接成「世界」：world.js（地块 / 单位 / 动画 / 建筑特效）、engine-map.js（引擎 ↔ 世界坐标）、map-builder.js、shell-fx.js、levels/（level1）、units/（坦克 / 轮式车 / 步兵适配层）、*-glb.js（Blender 模型加载）
  battle/    战场页：main.js（关卡→世界→触控→循环）、camera / stage / detail / intel / arsenal / sfx 等
  i18n/      中英语言包
  app/       单位×地形测试页的 UI
  art/       程序化美术（units/ terrain/ water/ board-edge.js palette.js）
  vendor/    three.module.js
assets/      Blender 模型与贴图（每类一个文件夹）、主页与图标素材
tools/       Node / Python 脚本：check-*.mjs（npm test）、smoke-*.py（浏览器冒烟）、pack / manifest / stamp / apply-package
tests/       测试页（units-terrain、ui-style、orientation 等）
docs/        HANDOFF（新窗口必读）、ARCHITECTURE、ART_PACKAGES、HOME、CHANGELOG、SIZES（单位车长）、manifests/、archive/
```

## 检查

```bash
npm test                      # 布局 / 水域 / 海岸接缝 / 规则 / 天气测试/ 关卡适配器 / 语言包
npm run stamp                 # 新增 / 删除 / 重命名 src/ 下的 js 后运行：重新生成各页面启动脚本里的文件清单
```

浏览器冒烟（`tools/smoke-*.py`）需要 Python Playwright + 无头 Chromium，先起静态服务（`python3 -m http.server 8099`）；用法与踩坑见 `docs/HANDOFF.md`「流程要点」。

## 版本号与缓存（不做 Service Worker）

- 版本号**只在 `index.html` 里**（`GM_VERSION`）；跳到测试页时带 `?v=版本`。
- 每个页面 `<head>` 里的 `<!--GM-BOOT …-->` 是自动生成的启动脚本：读 `?v=`，把 `src/` 下每个 js 映射成 `路径?v=版本` 再加载入口。改了文件只要改一下版本号，所有页面就拿新文件；没有 `?v=` 时用时间戳。three.js 不跟版本号走。
- 新增测试页：复制一个现有页面，改 `entry` / `css` 两个属性，运行 `npm run stamp`。

## 手机网页更新（自动应用升级包）

把 zip **直接传到仓库根目录**，`.github/workflows/apply-package.yml` 会自动解压、覆盖、按清单删文件，再把 zip 删掉。

- **升级包**（`升级包_x到y.zip`，只含改动的文件）：日常用这个；`升级说明.md` 写着改了什么，要删的文件在 `_delete.txt`。生成：`node tools/pack.mjs <你的版本> <新版本>`（需要 `docs/manifests/<你的版本>.json`，可以跳版本）。
- **完整包**（`Gridmarch_vX_XX.zip`，整个仓库）：机器人会让仓库和包**完全一致**（包里没有的文件会被删），包必须带 `index.html`。每传一次 zip 都留在 git 历史里，别频繁用；新开对话窗口时把它上传给 Claude 当起点，不一定要传 GitHub。
- 操作：手机浏览器打开仓库根目录 → Add file → Upload files → 选 zip（别在「文件」App 里点开解压）→ Commit changes；一两分钟后看 Actions 页 `apply-package` 绿勾，再刷新页面确认版本号。
- 机器人**没有权限改 `.github/workflows/`**，这类文件要手动上传；其他名字的 zip 一律不碰。脚本是 `tools/apply-package.py`，也能本地跑。

## 文档

- `docs/HANDOFF.md`：现状 + 已定决策 + 待决 + 下一步（新窗口唯一必读）
- `docs/CROSS_PLATFORM.md`：跨平台协作指南（换 PC 客户端 / 换 AI 时的工作习惯、固定流程、开场白模板）
- `docs/MODEL_STATUS.md`：单位与地块建模进展　`docs/BOARD_EDGE.md`：棋盘断层方案
- `docs/SIZES.md`：陆军单位建议车长
- `docs/ARCHITECTURE.md`：分层、模块解析、世界约定、集成契约、测试
- `docs/ART_PACKAGES.md`：美术包版本表与换包流程　`docs/HOME.md`：主页开发文档
- `docs/CHANGELOG.md` + `docs/manifests/`：每个版本改了什么 / 文件指纹（生成升级包用，只留最近 5 个）
- `docs/archive/`：历史文档，平时不用读
