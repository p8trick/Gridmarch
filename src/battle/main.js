import * as THREE from 'three';
import {buildWorld} from '../game/world.js';
import {preloadGlbInfantry} from '../game/units/infantry-glb-actors.js';
import {preloadGlbTrees} from '../game/trees-glb.js';
import {preloadGlbMountains} from '../game/mountains-glb.js';
import {preloadGlbSwamp} from '../game/swamp-glb.js';
import {preloadGlbDesert} from '../game/desert-glb.js';
import {preloadGlbHq} from '../game/hq-glb.js';
import {preloadGlbDock} from '../game/dock-glb.js';
import {preloadGlbApc} from '../game/units/apc-glb.js';
import {preloadGlbLtTank} from '../game/units/ltank-glb.js';
import {preloadGlbMdTank} from '../game/units/mdtank-glb.js';
import {preloadGlbAirport} from '../game/airport-glb.js';
import {makeLevel1, TEST_ARMY} from '../game/levels/level1.js';
import {TacticalCamera, CAMERA} from './camera.js';
import {stageDebug, onLongPress} from './stage.js';
import {createCursor} from './cursor.js';
import {createArsenal} from './arsenal.js';
import {createDetail} from './detail.js';
import {createResult} from './result.js';
import {createIntel} from './intel.js';
import {sfx, weaponSound, hitSound, deathSound} from './sfx.js';
import {createLoading, lastBuildMs, saveBuildMs} from './loading.js';
import {t as tr, getLang, applyI18n, OWN} from '../i18n/index.js';   // 别名 tr：main.js 里好几处局部变量就叫 t（回合方），不能盖住翻译函数
import {createGameFromPreset, specOfUnit, TEAM_OF} from '../game/engine-map.js';
import {serializeGame, restoreGame, terrainSig} from '../rules/save.js';
import {UNITS as RULE_UNITS, TERRAINS as RULE_TERRAINS} from '../rules/data.js';
import {strike, pickWeapon} from '../rules/combat.js';
import {weatherOf} from '../rules/weather.js';
import {nextPlan} from '../rules/ai.js';
import {dispHp, unitAt, produce as engineProduce, canProduce, endTurn as engineEndTurn, reachable as engineReach, footprint as engineFoot, pathOf, move as engineMove, undoMove as engineUndo, wait as engineWait, capture as engineCapture, disband as engineDisband, canCapture, attack as engineAttack, targetsOf, forecast, atUnitCap, join as engineJoin, joinTargetOf, load as engineLoad, unload as engineUnload, supply as engineSupply, supplyNeighbors, unloadCells, loadTargetOf, canLoadInto, relocated} from '../rules/engine.js';

// 战场（正式游戏的页面层）：关卡 → 世界 → 相机 → 触控。规则引擎接入前，这里只负责把战场"摆出来、看得清、转得动"。
// 0.30 起战场不再是独立 html，而是主页（index.html）里的一个"视图"：mountBattle 把战场挂进 host、unmountBattle 拆掉并释放显存。
// 整个游戏始终只有一个 html 文档，不发生页面跳转 —— 这样 iOS 的左 / 右边缘滑动（系统前进 / 后退手势）没有历史可翻，自然不会触发。
// 舞台（虚拟横屏）由主页创建，全程共用同一个 Stage，这里只借用，不创建、不销毁。
let current = null;   // 当前挂着的战场（同时只会有一个）
const ROT_SVG = '<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M20 12a8 8 0 1 1-2.9-6.2"/><path d="M20.6 3.6v5.2h-5.2"/></svg>';   // 顺时针旋转图标（0.57：字符 ⟳ 比 ☰ 小，改成 SVG，大小可控）
const NEXT_SVG = '<svg viewBox="0 0 24 24" width="33" height="33" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 1.5V5M12 19v3.5M1.5 12H5M19 12h3.5"/></svg>';   // 0.86 准星图标；0.87 放大（33px）、去掉中心点——未行动单位的数字放进圆圈正中
export function unmountBattle() { if (current) { current.destroy(); current = null; } }

// host：容纳战场的容器（#battle）；stage：共用的舞台；opts：{seed, debug, onExit, loading（home.js 已经开始显示的进度条，没有就自己建）}
export async function mountBattle(host, stage, opts = {}) {
  unmountBattle();
  const ld = opts.loading || createLoading(tr('loading.building'));   // 0.63：进度条；换图时没有现成的，自己建（模块已下载好，从 0 开始只剩生成这一段）
  let alive = true, raf = 0, wheelTimer = 0, renderer = null, world = null;
  const handle = {destroy};
  current = handle;
  host.innerHTML = `<div id="ui">
  <div id="hudL" class="hud"><span id="hDay"></span><i class="sep"></i><span class="team"><i id="hDot" class="dot b"></i><span id="hTeam"></span></span><i class="sep"></i><span class="coin"></span><b id="hFunds"></b><span class="endchip" aria-hidden="true"></span></div>
  <div id="hudR"><button class="gbtn" id="bSpeed" style="display:none"><span><b id="nSpd">1x</b></span></button><button class="gbtn" id="bNext" aria-label="找下一个还没行动的单位" data-i18n-aria="hud.aria.next"><span>${NEXT_SVG}<b class="cnt" id="nCnt"></b></span></button><button class="gbtn" id="bRot" aria-label="旋转画面" data-i18n-aria="hud.aria.rotate"><span>${ROT_SVG}</span></button><button class="gbtn" id="bMenu" aria-label="菜单" data-i18n-aria="hud.aria.menu"><span class="burger"><i></i><i></i><i></i></span></button></div>
  <div id="dp" class="dpanel r" hidden><div id="uCard" class="dcard" hidden></div><div id="tCard" class="dcard"></div></div>
  <div id="dBtns" class="dbtns" hidden><button class="rbtn" data-k="move"><span data-i18n="rng.move">移动范围</span></button><button class="rbtn" data-k="atk"><span data-i18n="rng.atk">攻击范围</span></button></div>
  <div id="dbg"></div>
</div>
<div id="pause" class="pmask" hidden><div class="ppanel" role="dialog" aria-modal="true">
  <header class="phead"><h2 id="pTitle" data-i18n="menu.pause">暂停</h2><em id="pInfo"></em></header>
  <ul class="pmenu" id="pMain">
    <li><button class="item" data-act="resume"><span class="txt"><span class="main" data-i18n="menu.resume">继续</span></span></button></li>
    <li><button class="item" data-act="quality"><span class="txt"><span class="main" data-i18n="menu.quality">画质</span></span></button></li>
    <li><button class="item" data-act="fuel"><span class="txt"><span class="main" data-i18n="menu.fuel">燃料</span><span class="pst" id="pFuelSt">开</span></span></button></li>
    <li class="pnote" data-i18n="menu.fuelNote">开：车辆每走 1 点移动力耗 1 点燃料，耗尽走不动；靠运输车或己方城市 / 总部 / 兵工厂补满。步兵不耗。下一局生效</li>
    <li><button class="item" data-act="weather"><span class="txt"><span class="main" data-i18n="menu.weather">天气</span><span class="pst" id="pWeatherSt">开</span></span></button></li>
    <li class="pnote" data-i18n="menu.weatherNote">开：每天随机天气（晴为主，偶尔下雨 / 下雪），不预告；雨 / 雪整天有效，两方回合都结束后消失。雪：陆军移动力 −1；雨：轮式单位离开公路后移动力 −1。关：永远晴。下一局生效（关卡规定的天气不受影响）</li>
    <li><button class="item" data-act="sfx"><span class="txt"><span class="main" data-i18n="menu.sfx">界面音效</span><span class="pst" id="pSfxSt">开</span></span></button></li>
    <li id="mSideLi" hidden><button class="item" id="bSide" data-act="side" aria-label="画面上下颠倒时点这里换边" data-i18n-aria="menu.sideAria"><span class="txt"><span class="main" data-i18n="menu.side">换边</span></span></button></li>
    <li><button class="item" data-act="cmd"><span class="txt"><span class="main" data-i18n="menu.command">军务</span></span></button></li>
    <li><button class="item" data-act="home"><span class="txt"><span class="main" data-i18n="menu.home">返回主页</span></span></button></li>
  </ul>
  <ul class="pmenu" id="pCmd" hidden>
    <li><button class="item" data-act="disband"><span class="txt"><span class="main" data-i18n="menu.disband">解散部队</span></span></button></li>
    <li class="pnote" data-i18n="menu.disbandNote">选一个己方单位解散：单位消失，不返还资金，不算战损。用来腾出单位上限</li>
    <li><button class="item" data-act="surrender"><span class="txt"><span class="main" data-i18n="menu.surrender">投降撤退</span></span></button></li>
    <li class="pnote" data-i18n="menu.surrenderNote">不存档，直接回主页（这一局作废）</li>
    <li><button class="item" data-act="reroll"><span class="txt"><span class="main" data-i18n="menu.reroll">换图重开</span></span></button></li>
    <li><button class="item" data-act="back"><span class="txt"><span class="main" data-i18n="menu.back">返回</span></span></button></li>
  </ul>
  <ul class="pmenu" id="pQual" hidden>
    <li><button class="item" data-act="canim"><span class="txt"><span class="main" data-i18n="menu.combatAnim">作战动画</span><span class="pst" id="pCombatSt">开</span></span></button></li>
    <li><button class="item" data-act="mshadow"><span class="txt"><span class="main" data-i18n="menu.mshadow">移动中阴影</span><span class="pst" id="pMShadowSt">简易</span></span></button></li>
  <li><button class="item" data-act="hptuck"><span class="txt"><span class="main" data-i18n="menu.hpTuck">血量角标左移</span><span class="pst" id="pTuckSt">40%</span></span></button></li>
    <li class="pnote" data-i18n="menu.tuckNote">角标左边压进模型的量（占角标宽度）：0% = 角标整块在模型右下角外面，数值越大越贴向模型。点一下换下一档</li>
    <li><button class="item" data-act="idle"><span class="txt"><span class="main" data-i18n="menu.idleAnim">待机动画</span><span class="pst" id="pIdleSt">开</span></span></button></li>
    <li class="pnote" data-i18n="menu.idleNote">单位原地呼吸、偶尔转头，炮塔缓扫，车辆排气冒烟；约 15 帧/秒，会多耗一些电。已行动的单位静止，移动 / 战斗时暂停</li>
    <li><button class="item" data-act="fx"><span class="txt"><span class="main" data-i18n="menu.fx">光影增强</span><span class="pst" id="pFxSt">开</span></span></button></li>
    <li class="pnote" data-i18n="menu.fxNote">建筑、树、山脚和单位脚下的接触阴影，加上偏暖的阳光与偏蓝的暗部、海面阳光反射。关掉就是原来的画面</li>
    <li><button class="item" data-act="glint"><span class="txt"><span class="main" data-i18n="menu.glint">海面反光</span><span class="pst" id="pGlintSt">碎光</span></span></button></li>
    <li><button class="item" data-act="cloud"><span class="txt"><span class="main" data-i18n="menu.cloud">云影天气</span><span class="pst" id="pCloudSt"></span></span></button></li>
    <li class="pnote" data-i18n="menu.cloudNote">地面、建筑、树、单位上飘过的云影，每局随机天气（晴 / 少云 / 多云 / 阴）、风向和云的厚薄。自然 = 随机天气；测试 = 云影必现、较深较快，用来确认功能；关 = 没有云影、不额外重画。只有影子，看不到云；有云时约 9 帧/秒重画，会多耗一点电</li>
    <li><button class="item" data-act="precip"><span class="txt"><span class="main" data-i18n="menu.precip">雨雪画面特效</span><span class="pst" id="pPrecipSt">开</span></span></button></li>
    <li class="pnote" data-i18n="menu.precipNote">下雨 / 下雪那一天的雨丝、水花、飘雪和积雪。关掉只是不画特效，天气规则照常生效；下雨 / 下雪时约 30 帧/秒重画，会多耗一些电</li>
    <li><button class="item" data-act="wstyle"><span class="txt"><span class="main" data-i18n="menu.wstyle">水面风格</span><span class="pst" id="pWStyleSt">卡通</span></span></button></li>
    <li class="pnote" data-i18n="menu.wstyleNote">平滑：柔和渐变；卡通：分层色阶、硬边白沫。整片水面实时流动，河更浅、流向更强。海 / 河在镜头里时约 20~30 帧/秒重画，每个像素算得比较多，更耗电</li>
    <li><button class="item" data-act="ulod"><span class="txt"><span class="main" data-i18n="menu.ulod">单位细节</span><span class="pst" id="pULodSt">自动</span></span></button></li>
    <li class="pnote" data-i18n="menu.ulodNote">自动：镜头拉远后步兵自动换成面数更少的版本（6 格以上 −60%，8 格以上 −70%，10 格以上 −78%），拉近时用完整模型；最高：始终完整模型；最低：始终最精简。省电、省帧率，外观几乎看不出区别</li>
    <li><button class="item" data-act="fps"><span class="txt"><span class="main" data-i18n="menu.fps">帧率显示</span><span class="pst" id="pFpsSt">关</span></span></button></li>
    <li class="pnote" data-i18n-html="menu.fpsNote">右上角菜单按钮右侧的小标：<i class="g">绿 ≥50</i> <i class="y">黄 40–49</i> <i class="o">橙 30–39</i> <i class="r">红 &lt;30</i> <i class="n">灰 = 画面静止（按需渲染，不出帧）</i></li>
    <li><button class="item" data-act="back"><span class="txt"><span class="main" data-i18n="menu.back">返回</span></span></button></li>
  </ul>
</div></div>
<div id="endm" class="emask" hidden><div class="endp" role="dialog"><div class="et" id="eTitle"></div><div class="ee" id="eNote" hidden></div><div class="eb"><button class="sbtn" data-act="cancel" data-i18n="end.cancel">取消</button><button class="sbtn gold" data-act="ok" data-i18n="end.ok">结束回合</button></div></div></div>
<div id="banner" class="banner" hidden><div class="bb"><div class="bs"><i class="bshine"></i><i class="bline"></i></div><span class="bday" id="bDay"></span><span class="bteam"><i class="dot b" id="bDot"></i><span id="bTeam"></span></span></div></div>
<div id="err"></div>
<div id="abar" class="abar" hidden><button class="abtn" data-act="join" hidden><span data-i18n="act.join">合流</span></button><button class="abtn" data-act="load" hidden><span data-i18n="act.load">装载</span></button><button class="abtn" data-act="unload" hidden><span data-i18n="act.unload">卸载</span></button><button class="abtn" data-act="supply" hidden><span data-i18n="act.supply">补给</span></button><button class="abtn" data-act="capture" hidden><span data-i18n="act.capture">占领</span></button><button class="abtn" data-act="attack" hidden><span data-i18n="act.attack">攻击</span></button><span class="ahint m" hidden></span><button class="abtn" data-act="wait"><span data-i18n="act.wait">待命</span></button><span class="ahint u" data-i18n="act.hintUndo">点空白处撤销</span><span class="ahint t" data-i18n="act.hintTarget">点红格攻击 · 点空白处返回</span><span class="ahint n" data-i18n="act.hintUnload">点蓝格卸载 · 点空白处返回</span></div>
<div id="fpsb" class="fpsb" hidden><b>--</b></div>
<div id="fpsp" class="fpsp" hidden></div>
`;
ld.attach(host).label(tr('loading.building'));
  const $ = id => host.querySelector('#' + id);
  applyI18n(host); host.dataset.lang = getLang();   // 1.03：静态模板里的 data-i18n 在这里按当前语言替换；dataset.lang 给 CSS 做英文排版微调用
  const err = $('err');
  const showErr = m => { err.style.display = 'block'; err.textContent = tr('err.prefix') + m; };
  const onErr = e => showErr(e.message || e.error), onRej = e => showErr(e.reason && e.reason.message || e.reason);
  addEventListener('error', onErr); addEventListener('unhandledrejection', onRej);

  // 建世界要同步算 2–3 秒（水域最重）：先让"正在生成战场…"画到屏幕上，再开始算
  // 生成战场占进度条的 40%–92%（下载模块占前 40%）：下面这段是一大段同步计算，页面卡住时进度条靠合成器缓动继续走
  // 2.01 起只有 Blender 模型、没有旧模型可退：等素材全部到齐；失败再试一次，仍失败就报错。建筑开关只管建筑（旧建筑代码还在）
  const loadAll = async () => (await Promise.all([preloadGlbInfantry(), preloadGlbHq(), preloadGlbTrees(), preloadGlbMountains(), preloadGlbSwamp(), preloadGlbDesert(), preloadGlbDock(), preloadGlbAirport(), preloadGlbApc(), preloadGlbMdTank(), preloadGlbLtTank()])).every(Boolean);
  if (!await loadAll() && !await loadAll()) throw new Error('模型素材加载失败，请检查网络后重新打开');
  const buildT0 = performance.now(); ld.to(92, lastBuildMs());
  await new Promise(r => requestAnimationFrame(() => setTimeout(r, 30)));
  if (!alive) return handle;

// ── 关卡：opts.seed 固定地图（网址 index.html?go=battle&seed=N）；不给就每次随机一个种子（左下角会显示，想复现就记下来）──
const resume = opts.resume || null;   // 0.99 存档：主页「继续」传进来的存档对象（种子 + 引擎状态 + 镜头）；地形由种子重新生成，再把引擎状态写回去
const seed = resume ? Math.max(1, parseInt(resume.seed) || 1) : Math.max(1, parseInt(opts.seed) || (1 + Math.floor(Math.random() * 999999)));
const army = resume ? !!resume.army : !!opts.army;
let preset = makeLevel1(seed, {army: army ? TEST_ARMY : undefined});   // 0.86：默认没有起始单位；网址加 &units=1 给每方 4 个（冒烟测试用）
let fuelOn = true; try { fuelOn = localStorage.getItem('gridmarch.fuel') !== '0'; } catch (e) {}
let weatherOn = true; try { weatherOn = localStorage.getItem('gridmarch.weather') !== '0'; } catch (e) {}   // 1.80 菜单「天气」开关（下一局生效；存档的这一局用开局时定下的设置）
if (opts.setup) weatherOn = opts.setup.weather;
{ const q = /[?&]wx=(clear|rain|snow|random)/.exec(location.search); if (q) preset.weather = q[1] === 'random' ? {mode: 'random'} : {mode: 'fixed', kind: q[1]}; }   // 调试 / 冒烟：&wx=clear|rain|snow 整局锁死那种天气，&wx=random 强制随机
if (resume) for (const old of [{airport: false}, {airport: false, dock: false}]) {   // 旧存档：2.04 没有机场，更早的连船坞也没有
  if (resume.game?.sig === terrainSig(createGameFromPreset(preset, {weatherOn, seed}).game)) break;
  preset = Object.assign(makeLevel1(seed, {army: army ? TEST_ARMY : undefined, ...old}), {weather: preset.weather});
}
const {game, specs, toEngine, toWorld} = createGameFromPreset(preset, {weatherOn, seed});   // 0.40：关卡 → 规则引擎（建筑归属、开局资金、起始部队）；目前只显示，还不能操作
game.config.fuel = fuelOn;   // 2.25 菜单「燃料」开关（存档局沿用开局时的设置）
let resumed = false, resumeBad = false;
if (resume) {
  if (restoreGame(game, resume.game)) {   // 引擎状态写回；渲染层的单位规格和建筑归属按它重排（单位位置 / 血量 / 行动状态在后面 syncActed 里补）
    resumed = true; specs.length = 0;
    for (const u of game.units) { const s = specOfUnit(u, toWorld); if (s) specs.push(s); }
    for (const b of preset.layout.buildings) { const o = game.owners[toEngine(b.cell).join(',')]; b.owner = o === undefined ? 'neutral' : TEAM_OF[o]; }
  } else resumeBad = true;   // 地图和存档对不上（生成器改过）：开新局，见下面的提示
}
const gid = resumed ? resume.gid : Date.now().toString(36) + Math.random().toString(36).slice(2, 6);   // 这一局的身份：存档里带着它，投降 / 分出胜负 / 换图时只清掉「自己的」存档
game.config.ai = opts.mode === 'single';   // 2.37 单人固定对电脑
if (!resumed) { const su = opts.setup; game.config.aiSides = su ? su.ai : game.config.ai ? [1] : []; if (su && su.bonus) game.funds = game.funds.map(f => f + su.bonus); }
preset.layout.units = specs; preset.resumed = resumed;   // 1.00：继续存档时放宽「单位不能站在建筑上」的开局布局校验
world = buildWorld({preset}); world.setOnFire((name, delay) => sfx.play(name, 'game', delay));   // 0.97 开火声由世界在开火那一刻回调
const PITCH = {light: 1.1, medium: 1, heavy: .85, art: .95, scout: 1.25, apc: .95, mlrs: .9};   // 0.98 移动声：重型更低沉
world.setOnMove((ev, u) => { const k = u.spec.k, v = PITCH[u.spec.type] || (k === 'art' ? PITCH.art : 1);
  if (k === 'inf') { if (ev === 'step') sfx.play('foot', 'game'); }
  else if (ev === 'step') sfx.play('tread', 'game', 0, v); else if (ev === 'start') sfx.play('rev', 'game', 0, v); else sfx.play('settle', 'game', 0, v); });
const L = preset.layout;
world.setShadowRadius(33);   // 视距 11 格时画面对角约 ±22：阴影范围放大到 ±33（2048 贴图下约每格 62 像素；原 9 格 ±27 时是 80）

renderer = new THREE.WebGLRenderer({antialias: true}); renderer.localClippingEnabled = true;   // 0.78：占领「染色」样式用裁剪面做从左到右的擦除
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.shadowMap.autoUpdate = false; renderer.shadowMap.needsUpdate = true;
  { const sm = renderer.shadowMap, orig = sm.render.bind(sm); sm.render = (a, b, c) => { const t0 = renderer.info.render.triangles, c0 = renderer.info.render.calls; orig(a, b, c); pm.shTri += renderer.info.render.triangles - t0; pm.shCalls += renderer.info.render.calls - c0; }; }   // 1.36 性能仪表盘：把阴影那一遍的三角形 / 绘制调用单独记下来
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.prepend(renderer.domElement);
const cv = renderer.domElement;

// ── 相机：棋盘外缘 = 平移范围；开局看蓝方基地一侧 ──
const bounds = {x0: preset.x[0] * 2 - 1, x1: preset.x[1] * 2 + 1, z0: preset.z[0] * 2 - 1, z1: preset.z[1] * 2 + 1};
const hq = L.buildings.find(b => b.type === 'bld_hq' && b.owner === 'blue').cell;
const CELLS_KEY = 'gridmarch.camCells';   // 0.86：视距（短边格数）存本地，默认 7 格；双指 / 滚轮缩放后吸附到的档位自动保存
let camCells = 7; try { const v = parseFloat(localStorage.getItem(CELLS_KEY)); if (v >= CAMERA.CELLS[0] && v <= CAMERA.CELLS[1]) camCells = v; } catch (e) {}
const cam = new TacticalCamera({bounds, target: [hq[0] * 2 + 10, hq[1] * 2], cells: camCells});
// 生产（0.55）：兵工厂界面点「生产」→ 引擎 produce（扣钱、标记本回合已造、单位本回合不能动）→ 战场里在这座兵工厂上摆出新单位
// 0.65：引擎里每个单位的 acted → 战场单位头顶「休」标记（生产、换回合后同步；以后移动 / 待命也走这里）
const TEAM = ['blue', 'red'];
// 0.77：占领进度同步到战场（建筑脚下的进度环 + 灯带渐变）：引擎里 cap > 0 的单位 = 正在占领；单位走开 / 被打死 / 占完后进度归零，这里会自动把建筑恢复本色
const syncCaps = () => world.setCaptureMarks(game.units.filter(u => u.cap > 0).map(u => { const o = game.owners[u.x + ',' + u.y]; return {cell: toWorld([u.x, u.y]), f: u.cap / RULE_TERRAINS[game.terrain[u.y][u.x]].capture, cap: u.cap, need: RULE_TERRAINS[game.terrain[u.y][u.x]].capture, team: TEAM[u.owner], from: o === undefined ? 'neutral' : TEAM[o]}; }));
const holdHp = new Set();   // 0.81：回合开始修理动画还没演到的单位，血量角标先不更新（飘 +N 的那一刻才变）
// 1.22 步兵警戒（只是画面表现，不进存档）：alerts：id → 面向的敌人格 [x, y]（敌人死了也保持当时的方向）；lastHit：id → 最近交过手的敌人 id。
// 进入警戒：① 自己接近敌人后「待命」/「占领」（只有靠近的一方瞄准，被靠近的一方保持放松）；② 被攻击还击时转身瞄准（打死攻击方也保持）；③ 轮到自己时原地待命 / 没下命令就结束回合。
// 解除：自己开始移动；待命 / 结束回合时邻格已经没有敌人；主动攻击把目标歼灭。
const alerts = new Map(), lastHit = new Map(), isInf = u => u.type === 'inf' || u.type === 'mech';
function pickFaceTarget(u) {   // 邻格有多个敌人时面向谁：① 刚交过手的 ② 威胁最大的（能对我打出最大伤害）③ 我能打出最大伤害的 ④ 离当前朝向最近的（转身最少）
  const adj = game.units.filter(q => q.owner !== u.owner && Math.abs(q.x - u.x) + Math.abs(q.y - u.y) === 1); if (!adj.length) return null;
  const last = adj.find(q => q.id === lastHit.get(u.id)); if (last) return last;
  const w = world.unitById(u.id), yaw = w ? w.yaw : 0, dmg = (a, d) => { const s = strike(game, a, d); return s ? s.damage : 0; };
  const turn = q => { const t = toWorld([q.x, q.y]), me = toWorld([u.x, u.y]); let d = Math.atan2(t[0] - me[0], t[1] - me[1]) - yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); return Math.abs(d); };
  return adj.map(q => ({q, k: [-dmg(q, u), -dmg(u, q), turn(q)]})).sort((a, b) => a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.k[2] - b.k[2])[0].q;
}
// 1.83 反坦克兵（mech）手里的武器是持续状态，存在 unit.wpn（'rifle' = 持枪，没有 = 火箭筒；随存档走，纯画面不参与规则）：
//   · 警戒瞄准时跟着「面向的那个敌人」走（pickFaceTarget 的优先级：刚交过手的 → 威胁最大的 → 我能打出最大伤害的 → 转身最少的）：打步兵 / 反坦克兵（或弹尽）用步枪，打车辆且有弹用火箭筒；
//   · 实际开火 / 还击用什么就保持什么（目标歼灭后回稍息也保持）；开始移动才换回火箭筒。
const wpnVs = (u, foe) => u.type === 'mech' && foe ? (pickWeapon(u, foe.type, game.config).weapon === 'secondary' ? 'rifle' : 'launcher') : undefined;
const wpnUsed = (u, weapon) => u.type === 'mech' ? (weapon === 'secondary' ? 'rifle' : 'launcher') : undefined;
const setWpn = (u, w) => { if (u.type !== 'mech' || !w) return; if (w === 'rifle') u.wpn = 'rifle'; else delete u.wpn; };
const enemyAt = (u, c) => c ? game.units.find(q => q.owner !== u.owner && q.x === c[0] && q.y === c[1]) : null;
function engage(u) { if (!isInf(u)) return; const e = pickFaceTarget(u); if (e) alerts.set(u.id, [e.x, e.y]); else alerts.delete(u.id); const w = wpnVs(u, e); setWpn(u, w); world.setThreat(u.id, e ? toWorld([e.x, e.y]) : null, w); }
const syncThreats = () => {   // 1.21 步兵邻格有敌军 = 站立瞄准朝向敌人；多管火箭车射程环里有敌军 = 自动架起炮箱转向最近的那个（敌人跑了不自动收，下次行驶才收）
  for (const u of game.units) {
    if (isInf(u)) { const a = alerts.get(u.id), w = wpnVs(u, enemyAt(u, a)); setWpn(u, w); world.setThreat(u.id, a ? toWorld(a) : null, w); if (u.type === 'mech') world.setWeapon(u.id, u.wpn === 'rifle' ? 'rifle' : 'launcher'); }
    else if (u.type === 'rocket') {
      const [mn, mx] = RULE_UNITS.rocket.range; let best = null, bd = 1e9;
      for (const q of game.units) { if (q.owner === u.owner) continue; const d = Math.abs(q.x - u.x) + Math.abs(q.y - u.y); if (d >= mn && d <= mx && d < bd) { bd = d; best = q; } }
      if (best) world.readyArt(u.id, toWorld([best.x, best.y]));
    }
  }
};
const fuelLevel = u => { const max = RULE_UNITS[u.type].fuel; return !game.config.fuel || max === Infinity ? 0 : u.fuel <= 0 ? 2 : u.fuel * 3 < max ? 1 : 0; };
const syncActed = () => { world.setBuilt([...game.built]); for (const id of [...alerts.keys()]) if (!game.units.some(q => q.id === id)) { alerts.delete(id); lastHit.delete(id); } syncThreats(); for (const u of game.units) { world.setActed(u.id, game.winner !== null ? game.winner >= 0 && u.owner !== game.winner : u.acted && u.owner === game.turn); if (!holdHp.has(u.id)) world.setHp(u.id, dispHp(u.hp)); } syncCaps(); };   // 0.73：同时同步血量角标（显示血量 < 10 才挂数字牌）；0.91：胜负已分 = 败方全部压灰、胜方恢复原色
const produceHere = (type, cell) => {
  const [ex, ey] = toEngine(cell), r = engineProduce(game, ex, ey, type);
  if (r.ok) { const spec = specOfUnit(r.unit, toWorld); if (spec) world.addUnit(spec); syncActed(); hud(); infoUpdate(); mark(); }
  return r;
};
const ars = createArsenal({THREE, renderer, host, stage, game, onProduce: produceHere});   // 兵工厂界面（0.42）
const result = createResult({host, game,   // 0.91 胜利结算面板（右盒数据来自引擎统计表 summaryOf）；再来一局 = 同一张图重开，回主页 = 退出战场
  onAgain: () => { dropSave(); mountBattle(host, stage, {...opts, army, resume: null, loading: null, seed}); },
  onHome: () => { dropSave(); unmountBattle(); if (opts.onExit) opts.onExit(); }});
const showCursor = c => cursor.show(c[0] * 2, c[1] * 2, world.bldMap.has(key(c)) ? 'building' : 'cell', (px, pz) => world.surfaceY(c[0], c[1], px, pz));
// 长按详细面板（0.60；0.61 加展示窗：面板开着时光圈先藏起来——光圈有动画会让战场每秒重画 30 次，展示窗不需要）
const detail = createDetail({THREE, renderer, host, stage, game, toEngine,
  onOpen: () => cursor.hide(), onClose: () => { if (picked) showCursor(picked); mark(); }});

const intel = createIntel({host, game, onOpen: () => cursor.hide(), onClose: () => { if (picked) showCursor(picked); mark(); }});   // 0.93 战场情报：长按「找未行动单位」键打开

let shadowNeed = true, lastShadowIdle = 0, lastCamSig = '';   // 1.37 阴影贴图按需更新：只有相机 / 单位 / 建筑等「会改变影子」的变化才重画阴影，水 / 河 / 蓝格 / 光圈这些只有颜色在变的重画不重画阴影
let dirty = true, lastQuarter = -1, lastCur = 0, lastIdle = 0, lastFlow = 0, lastWater = 0, lastCloud = 0, lastSwamp = 0;
const mark = () => { dirty = true; shadowNeed = true; };   // 其他地方调 mark() 一律保守地连阴影一起重画
function applyView() {   // 视角象限变化时才重排建筑朝向 / 附楼（旋转动画里只在过 45° 的那一刻发生一次）
  if (cam.quarter !== lastQuarter) { lastQuarter = cam.quarter; world.apply(cam.camA); }
}
function resize() { renderer.setSize(stage.w, stage.h); cam.resize(stage.w, stage.h); mark(); }

// ── 点格子：显示地形信息 + 黄框 ──
const key = c => c[0] + ',' + c[1];
const sets = {road: new Set(L.roads.map(key)), mountain: new Set(L.mountain.map(key)), bridge: new Set((preset.bridges || []).flatMap(b => b.cells).map(key)), desert: new Set((L.desert || []).map(key)), swamp: new Set((L.swamp || []).map(key)), forest: new Set(L.forestExtra.map(key))};
const WATER = {sea: '海', shoal: '浅滩', cliff: '断崖', river: '河'};
function describe(c) {
  const k = key(c), b = world.bldMap.get(k), w = world.water.typeAt(c[0], c[1]);
  const t = b ? b.name : sets.bridge.has(k) ? '桥' : sets.mountain.has(k) ? '山地' : sets.desert.has(k) ? '沙漠' : sets.swamp.has(k) ? '沼泽' : sets.forest.has(k) ? '树林' : WATER[w] || (sets.road.has(k) ? '公路' : '平原');
  const OWN = ['蓝方', '红方'], bo = game.owners[toEngine(c).join(',')], eu = unitAt(game, ...toEngine(c));
  let txt = `(${c[0]}, ${c[1]}) ${t}` + (b && RULE_TERRAINS[game.terrain[toEngine(c)[1]][toEngine(c)[0]]].property ? ` · ${bo === undefined ? '中立' : OWN[bo]}` : '');
  if (eu) { const d = RULE_UNITS[eu.type]; txt += `\n${OWN[eu.owner]}${d.name} · 血量 ${eu.hp}/100 · 弹药 ${d.ammo ? eu.ammo + '/' + d.ammo : '—'}`; }
  return txt;
}
const cursor = createCursor(THREE); world.scene.add(cursor.group);   // 格子光圈（见 cursor.js）
let picked = null;
const raycaster = new THREE.Raycaster();
function selectAt(px, py) {   // 屏幕坐标 → 选中格子 + 光圈；棋盘外 = 取消选中。返回选中的格子（没有 = null）
  raycaster.setFromCamera(new THREE.Vector2(px / stage.w * 2 - 1, -(py / stage.h) * 2 + 1), cam.cam);
  const c = world.cellFromRay(raycaster.ray);
  const inside = c && c[0] >= preset.x[0] && c[0] <= preset.x[1] && c[1] >= preset.z[0] && c[1] <= preset.z[1];
  picked = inside ? c : null;
  if (picked) showCursor(c); else cursor.hide();
  return picked;
}
// ── 单位操作（0.67，高战式）：点自己没动过的单位 → 蓝格（引擎算的移动范围）→ 点蓝格直接走 → 单位旁出小浮条「待命」→ 已行动。点自己脚下 = 原地不动（直接出浮条）；点别处 = 取消选中。
//    攻击下一版接（浮条里再加「攻击」）。走完之后点浮条以外的地方（浮条周围 36px 不算）= 撤销这次移动（0.68），镜头还能拖。
let sel = null, reach = null, acting = null, lastPul = 0, wasBusy = false;
const clearSel = () => { sel = null; reach = null; world.deselect(); };
// 1.12 远程单位（射程最大 > 1：自行火炮 / 火箭炮 / 防空导弹）的攻击范围格子 = 射程环 [最近, 最远]（曼哈顿距离，从单位现在站的格子算）；
// 比最近射程还近的盲区（自行火炮贴身十字 5 格）不在里面。近战 / 直射单位 = null（不给攻击范围键）。不再自动画，只在详细面板里按住「攻击范围」键时才显示。
function atkRangeOf(eu) {
  const sp = RULE_UNITS[eu.type]; if (!sp || sp.range[1] <= 1) return null;
  const mn = sp.range[0], mx = sp.range[1], cells = [];
  for (let dy = -mx; dy <= mx; dy++) for (let dx = -mx; dx <= mx; dx++) {
    const d = Math.abs(dx) + Math.abs(dy), x = eu.x + dx, y = eu.y + dy;
    if (d < mn || d > mx || !game.terrain[y] || game.terrain[y][x] === undefined) continue;
    cells.push(toWorld([x, y]));
  }
  return cells;
}
function pickUnit(eu) {
  sel = eu; reach = engineReach(game, eu);
  world.showRange([...engineFoot(game, eu)].map(k => toWorld(k.split(',').map(Number))), world.unitById(eu.id));   // 1.14 底色铺到被单位占着的格子（点友军单位 = 重新选它；这些格子不在 reach 里，所以不会被当成落点）
}
function startMove(ex, ey) {
  const u = sel, inPlace = ex === u.x && ey === u.y, path = pathOf(game, u, ex, ey), w = world.unitById(u.id);   // inPlace：点自己所在的格 = 原地待命 / 开火，并没有真的移动
  if (!path || !engineMove(game, u.id, ex, ey).ok) { clearSel(); return; }
  // 1.86 原地点一下（弹出「攻击 / 待命」菜单）不改变单位的任何姿势 / 警戒 / 武器，等玩家选了攻击或待命再按选择做动作；只有真的离开原格才：1.22 解除警戒、1.83 反坦克兵换回火箭筒
  if (!inPlace) { alerts.delete(u.id); world.setThreat(u.id, null); if (u.type === 'mech') delete u.wpn; }
  clearSel(); acting = u; hideBar(); syncCaps();   // 离开正在占领的建筑 = 进度清零，建筑恢复本色
  world.moveAlong(w, path.map(toWorld), () => { syncThreats(); if (acting === u) { showBar(); mark(); } });
}
const bar = $('abar');
// 1.24 弹药提示：主炮弹药耗尽时，在「攻击」按钮下面的空隙写一行小字。有副武器（还能用机枪打）= 按钮照常、小字说明改用副武器；没有副武器（火箭车 / 自行火炮…）而射程内有敌人 = 「攻击」变灰，点一下弹提示。没耗尽时什么都不加。
function ammoNote(only) {
  const u = acting, ut = RULE_UNITS[u.type], btn = bar.querySelector('[data-act=attack]'), mh = bar.querySelector('.ahint.m'); let note = '', dis = false;
  if (!only && ut.primary && game.config.ammo && u.ammo <= 0) {
    const hasT = targetsOf(game, u).length > 0;
    if (hasT && ut.secondary) note = tr('act.hintNoMain');
    else if (!hasT && !ut.secondary && !(ut.indirect && relocated(u)) && game.units.some(q => { if (q.owner === u.owner) return false; const d = Math.abs(q.x - u.x) + Math.abs(q.y - u.y); return d >= ut.range[0] && d <= ut.range[1]; })) { btn.hidden = false; dis = true; note = tr('act.hintNoAmmo'); }
  }
  btn.classList.toggle('dis', dis); mh.hidden = !note; mh.textContent = note;
}
// ── 电脑对手（2.35）：决策在 rules/ai.js，这里只负责一步步照着演（走的是和玩家同一套动作函数）──
const aiSides = () => game.config.aiSides || (game.config.ai ? [1] : []);   // 2.38 任一方都可以交给电脑
function aiTurn() { return aiSides().includes(game.turn) && game.winner === null; }
let aiPlan = null;
function aiTick() {
  if (!alive) return;
  if (!aiTurn()) { aiPlan = null; return; }
  if (world.busy() || econBusy || !$('banner').hidden || !$('pause').hidden || !$('endm').hidden || ars.isOpen || detail.isOpen || intel.isOpen) return;
  if (aiPlan) {   // 走完了：执行后续动作
    const p = aiPlan, u = acting; aiPlan = null;
    if (u && u.id === p.id) {
      const t = p.then === 'attack' && targetsOf(game, u).find(e => e.id === p.target);
      if (t) doAttack(t);
      else if (p.then === 'join' && joinTargetOf(game, u)) doJoin();
      else if (p.then === 'capture' && canCapture(game, u)) doCapture();
      else { engineWait(game, u.id); engage(u); acting = null; hideBar(); syncActed(); hud(); infoUpdate(); mark(); }
      return;
    }
  }
  if (acting) { undoMove(); clearAct(); return; }
  const p = nextPlan(game);
  if (p.kind === 'end') { doEndTurn(); return; }
  const c = toWorld([p.x, p.y]);
  if (p.kind === 'produce') { cam.panTo(c[0] * 2, c[1] * 2, .4); window.battle.produce(p.type, p.x, p.y); if (!unitAt(game, p.x, p.y)) game.built.add(p.x + ',' + p.y); return; }
  const u = game.units.find(o => o.id === p.id), from = toWorld([u.x, u.y]);
  cam.panTo(from[0] * 2, from[1] * 2, .4);
  clearSel(); sel = u; aiPlan = p; startMove(p.x, p.y);
  if (!acting) { aiPlan = null; u.moved = u.acted = true; syncActed(); }   // 走不了也要往下推进，避免卡死
}
const aiTimer = setInterval(aiTick, 450);
function showBar() {
  if (aiTurn()) return;   // 0.89：走到「可合流」的友军格上 = 浮条只有「合流」（这格不能待命 / 占领 / 攻击）；撤销照旧（点别处）
  if (loadPend) { for (const b of bar.querySelectorAll('.abtn')) b.hidden = b.dataset.act !== 'load'; bar.classList.remove('pick', 'unl'); bar.querySelector('.ahint.m').hidden = true; bar.hidden = false; barPlace(); return; }   // 1.21 还没走：浮条只有「装载」
  const jt = joinTargetOf(game, acting), lt = loadTargetOf(game, acting), only = !!(jt || lt); bar.querySelector('[data-act=join]').hidden = !jt; bar.querySelector('[data-act=load]').hidden = !lt; bar.querySelector('[data-act=wait]').hidden = only;   // 1.20 走到运输车上 = 浮条只有「装载」
  bar.querySelector('[data-act=capture]').hidden = only || !canCapture(game, acting); bar.querySelector('[data-act=attack]').hidden = only || !targetsOf(game, acting).length; bar.querySelector('[data-act=unload]').hidden = only || !unloadCells(game, acting).length; bar.querySelector('[data-act=supply]').hidden = only || !supplyNeighbors(game, acting).length; bar.classList.remove('pick', 'unl');
  ammoNote(only); bar.hidden = false; barPlace(); }
function hideBar() { bar.hidden = true; }
function barPlace() {   // 浮条贴在单位右边（单位在屏幕右侧 40% 时放左边），相机移动 / 旋转后跟着走
  if (bar.hidden || !acting) return;
  if (targeting || unloading) { bar.style.left = Math.round(stage.w / 2 - (bar.offsetWidth || 160) / 2) + 'px'; bar.style.top = '66px'; return; }   // 选目标时提示条放在屏幕上方中间，别压住红格
  const w = world.unitById(acting.id); if (!w) return;
  const v = new THREE.Vector3(w.x, world.surfaceY(w.cell[0], w.cell[1]) + .9, w.z).project(cam.cam), sx = (v.x + 1) / 2 * stage.w, sy = (1 - v.y) / 2 * stage.h;
  const left = sx > stage.w * .6, bw = bar.offsetWidth || 90;
  bar.style.left = Math.round(left ? sx - 34 - bw : sx + 34) + 'px'; bar.style.top = Math.round(Math.max(30, Math.min(stage.h - 30, sy))) + 'px';
}
function clearAct() { exitTargeting(); exitUnloading(); loadPend = null; acting = null; hideBar(); }
let targeting = null;   // 选目标阶段：Map('x,y' → 敌方引擎单位)
function enterTargeting() {
  const list = targetsOf(game, acting); if (!list.length) return;
  targeting = new Map(list.map(e => [e.x + ',' + e.y, e]));
  world.showTargets(list.map(e => toWorld([e.x, e.y])), world.unitById(acting.id)); bar.classList.add('pick'); barPlace(); showForecast(list);
}
function exitTargeting() { if (!targeting) return; clearForecast(); targeting = null; world.clearRange(); bar.classList.remove('pick'); barPlace(); }
function unitScreen(w, up = 1.1) {
  const v = new THREE.Vector3(w.x, world.surfaceY(w.cell[0], w.cell[1]) + up, w.z).project(cam.cam);
  return [(v.x + 1) / 2 * stage.w, (1 - v.y) / 2 * stage.h];
}
const fmtHp = d => String(Math.round(d) / 10);   // 伤害点数（0–100）→ 显示血量（0.1 为单位）
// 伤害预估（0.73）：触屏上「点一下目标 → 出预估 → 再点确认」太拖沓，所以进入选目标时，每个红格上方直接标出预估：大字 = 预计伤害（会打死就显示「击破」），小字 = 对方反击伤害；点哪个就直接打
let fcEls = [];
function clearForecast() { for (const f of fcEls) f.el.remove(); fcEls = []; }
function showForecast(list) {
  clearForecast();
  for (const t of list) {
    const f = forecast(game, acting.id, t.id); if (!f) continue;
    const el = document.createElement('div'); el.className = 'fc' + (f.kill ? ' kill' : '');
    el.innerHTML = '<b>' + (f.kill ? tr('fc.kill') : '-' + fmtHp(f.damage)) + '</b>' + (f.counter > 0 ? '<i' + (f.counterKill ? ' class="die"' : '') + '>' + tr('fc.counter', {n: fmtHp(f.counter)}) + (f.counterKill ? tr('fc.counterKill') : '') + '</i>' : '');
    el.addEventListener('click', ev => { ev.stopPropagation(); const tgt = targeting && [...targeting.values()].find(e => e.id === t.id); if (tgt && !world.busy()) { sfx.play('ok', 'game'); doAttack(tgt); } });   // 1.14 点预估面板 = 点这个目标
    host.appendChild(el); fcEls.push({el, id: t.id});
  }
  fcPlace();
}
function fcPlace() {
  for (const f of fcEls) { const w = world.unitById(f.id); if (!w) continue; const [x, y] = unitScreen(w, 1.75); f.el.style.left = Math.round(x) + 'px'; f.el.style.top = Math.round(y) + 'px'; }
}
function popup(id, text, cls = '') {   // 单位头顶飘一个伤害数字（出现位置固定在被打那一刻的屏幕位置）；cls：占领用 'cap b' / 'cap r'
  const w = world.unitById(id); if (!w) return;
  const el = document.createElement('div'); el.className = 'dmg ' + cls; el.textContent = text; const [x, y] = unitScreen(w);
  el.style.left = Math.round(x) + 'px'; el.style.top = Math.round(y) + 'px'; host.appendChild(el); setTimeout(() => el.remove(), 1300);
}
function showWinner() {   // 胜负已分：先放换回合横幅样式的「胜利」，败方压灰 + 镜头平移到被占的总部 + 缓缓绕场，1.5 秒后弹出结算面板（0.91）
  const w = game.winner; if (w === null || result.exists) return;
  dropSave();   // 0.99 这一局结束了：清掉自己的存档（主页「继续」不再指向它）
  const b = $('banner'); $('bDay').textContent = tr(w < 0 ? 'banner.mutual' : 'banner.win'); $('bTeam').textContent = w < 0 ? tr('banner.allDead') : tr('banner.winner', {team: OWN[w]});
  $('bDot').className = 'dot ' + (w === 1 ? 'r' : 'b'); b.className = 'banner ' + (w === 1 ? 'r' : 'b'); b.hidden = false; void b.offsetWidth; b.classList.add('play');
  clearTimeout(bannerT); bannerT = setTimeout(() => { b.hidden = true; b.classList.remove('play'); }, 1700 / spd());
  syncActed();
  const wc = game.winCell || (w >= 0 && (game.units.find(u => u.owner === w) || {}).x !== undefined ? [game.units.find(u => u.owner === w).x, game.units.find(u => u.owner === w).y] : null);   // 0.92：占领 = 被占总部；歼灭 = 打出最后一击的我方单位；沼泽拖垮没有「最后一击」= 随便一个胜方单位
  if (wc) { const c = toWorld(wc); cam.panTo(c[0] * 2, c[1] * 2, .8); }
  orbitOn = true; resT = setTimeout(() => result.open(), 1500); mark();
}
function doAttack(tgt) {   // 规则立刻结算（engineAttack），画面按顺序演：攻击方开火 → 伤害数字 / 目标倒下 → 目标反击 → 伤害数字 / 攻击方倒下
  const att = acting, aid = att.id, tid = tgt.id, r = engineAttack(game, aid, tid);
  if (!r.ok) { exitTargeting(); return; }
  exitTargeting(); hideBar();
  const anim = combatOn, tdead = tgt.hp <= 0, adead = att.hp <= 0, fmt = d => '-' + fmtHp(d);
  lastHit.set(aid, tid); lastHit.set(tid, aid);
  const wA = wpnUsed(att, r.hit.weapon), wD = r.counter ? wpnUsed(tgt, r.counter.weapon) : undefined; setWpn(att, wA); setWpn(tgt, wD);   // 1.83 这次实际用的武器 = 之后保持的武器
  if (isInf(att)) { if (tdead || adead) { alerts.delete(aid); world.setThreat(aid, null); } else { alerts.set(aid, [tgt.x, tgt.y]); world.setThreat(aid, toWorld([tgt.x, tgt.y]), wA); } }   // 1.22 主动攻击：目标没死就继续瞄准，歼灭了就放松
  const sndA = weaponSound(att.type, r.hit.weapon), sndD = r.counter ? weaponSound(tgt.type, r.counter.weapon) : null;   // 0.97 战斗音：开火声按兵种 + 武器；命中 = 机枪叮叮 / 炮火爆炸；被消灭 = 机械大爆炸 / 步兵「噗」
  const fin = () => { acting = null; if (tdead) world.releaseAim(aid); if (adead) world.releaseAim(tid); syncActed(); hud(); infoUpdate(); mark(); if (game.winner !== null) showWinner(); };   // 1.22 目标被歼灭 = 炮塔回正；没歼灭就继续朝着
  const counter = () => {
    if (!r.counter) return fin();
    if (isInf(tgt)) { alerts.set(tid, [att.x, att.y]); world.setThreat(tid, toWorld([att.x, att.y]), wD); }   // 1.22 还击：转身瞄准攻击方（攻击方被反击打死也保持当前方向）
    const go = () => { popup(aid, fmt(r.counter.damage)); sfx.play(hitSound(sndD), 'game', anim ? 0 : .14); if (adead) sfx.play(deathSound(att.type), 'game', anim ? .1 : .26); syncActed(); if (adead) world.removeUnit(aid, anim); fin(); };
    if (anim) world.playAttack(tid, aid, go, sndD); else { sfx.play(sndD, 'game'); go(); }
  };
  const first = () => { popup(tid, fmt(r.hit.damage)); sfx.play(hitSound(sndA), 'game', anim ? 0 : .14); if (tdead) sfx.play(deathSound(tgt.type), 'game', anim ? .1 : .26); syncActed(); if (tdead) world.removeUnit(tid, anim); counter(); };
  if (anim) world.playAttack(aid, tid, first, sndA); else { sfx.play(sndA, 'game'); first(); }
}
// 0.77 占领：规则立刻结算（engineCapture），画面演：进度环从旧进度走到新进度、灯带颜色渐变 + 头顶飘「占领 x/20」；占满 = 灯带闪白换色 + 冲击波 + 「占领成功！」。占领总部 = 获胜（见 CONFIG.hqWin）
function doCapture() {
  const u = acting, id = u.id, cell = toWorld([u.x, u.y]), prev = game.owners[u.x + ',' + u.y], r = engineCapture(game, id);
  if (!r.ok) return;
  hideBar();
  const team = TEAM[u.owner], from = prev === undefined ? 'neutral' : TEAM[prev];
  const fin = () => { acting = null; engage(u); syncActed(); hud(); infoUpdate(); mark(); if (game.winner !== null) showWinner(); };
  popup(id, r.done ? tr('pop.captured') : tr('pop.capture', {cur: r.cap, need: r.need}), 'cap ' + (u.owner === 0 ? 'b' : 'r'));
  if (combatOn) world.playCapture(cell, {team, from, f0: (r.cap - r.gain) / r.need, f1: r.done ? 1 : r.cap / r.need, need: r.need, done: r.done}, fin);
  else { if (r.done) world.setBuildingOwner(cell, team); fin(); }
}
// 1.20 运输：装载 = 步兵走到运输车格上点「装载」（规则立刻结算），画面演：车门张开 → 步兵缩进车里（模型拿掉）→ 关门；
// 卸载 = 点「卸载」→ 相邻可卸的格子变蓝 → 点蓝格：车门张开 → 步兵从车尾走到那一格（头顶变灰 = 本回合行动完）→ 关门；运输车也变灰。
let unloading = null;   // 卸载选格阶段：Map('x,y' → [引擎 x, y])
function enterUnloading() {
  const cells = unloadCells(game, acting); if (!cells.length) return;
  unloading = new Map(cells.map(c => [c[0] + ',' + c[1], c]));
  world.showRange(cells.map(toWorld), world.unitById(acting.id)); bar.classList.add('pick', 'unl'); barPlace();
}
function exitUnloading() { if (!unloading) return; unloading = null; world.clearRange(); bar.classList.remove('pick', 'unl'); barPlace(); }
// 1.20→1.21 装载流程：点运输车格 = 不先走过去，直接在步兵旁弹出「装载」（loadPend）；点「装载」→ 步兵走到车上、车门张开、步兵进车、关门，一气呵成；点别处 = 取消回到选中。
let loadPend = null;
function enterLoadPend(u, apc) { clearSel(); acting = u; loadPend = {apc}; showBar(); mark(); }
function cancelLoadPend() { const u = acting; loadPend = null; clearAct(); if (u) { picked = toWorld([u.x, u.y]); showCursor(picked); pickUnit(u); } }
function doLoadPend() {
  const u = acting, apc = loadPend.apc, path = pathOf(game, u, apc.x, apc.y); loadPend = null;
  if (!path || !engineMove(game, u.id, apc.x, apc.y).ok) { clearAct(); return; }
  const r = engineLoad(game, u.id); if (!r.ok) { engineUndo(game, u.id); clearAct(); return; }
  const id = u.id, w = world.unitById(id), fin = () => { syncActed(); hud(); infoUpdate(); mark(); };
  hideBar(); acting = null; sfx.play('go', 'game');
  world.loadInto(id, r.apcId, path.slice(0, -1).map(toWorld), {anim: combatOn, onDone: fin});   // 1.23 走到车旁 → 绕到车尾 → 车尾门张开 → 走进车厢 → 关门
  syncActed(); mark();
}
// 1.25 手动补给：规则立刻结算（engineSupply），相邻被补给的友军头顶飘「补给」，运输车变灰（行动结束）
function doSupply() {
  const r = engineSupply(game, acting.id); if (!r.ok) { toast(r.err); return; }
  hideBar(); acting = null; sfx.play('ok', 'game'); if (combatOn) for (const id of r.ids) popup(id, tr('pop.supply'), 'heal');
  syncActed(); hud(); infoUpdate(); mark();
}
function doLoad() {
  if (loadPend) { doLoadPend(); return; }
  const u = acting, id = u.id, apc = loadTargetOf(game, u); if (!apc) return;
  const r = engineLoad(game, id); if (!r.ok) return;
  hideBar(); acting = null;
  const fin = () => { syncActed(); hud(); infoUpdate(); mark(); };
  world.loadInto(id, r.apcId, [world.unitById(id).cell], {anim: combatOn, onDone: fin});
  syncActed(); mark();
}
function doUnload(cell) {
  const apc = acting, aid = apc.id, from = toWorld([apc.x, apc.y]), r = engineUnload(game, aid, cell[0], cell[1]); if (!r.ok) return;
  exitUnloading(); hideBar(); acting = null;
  const cargo = game.units.find(q => q.id === r.cargoId), to = toWorld([cell[0], cell[1]]);
  const fin = () => { syncActed(); hud(); infoUpdate(); mark(); };
  const spec = specOfUnit(cargo, toWorld); if (!spec) { fin(); return; }
  spec.c = from;
  world.unloadFrom(aid, spec, to, {anim: combatOn, onDone: fin});   // 1.23 车尾门张开 → 步兵从车厢走出到车尾 → 关门 → 绕过车体走到所选格
  syncActed(); mark();
}
// 0.89 合流：规则立刻结算（engineJoin），画面演：移动的单位拿掉（并进目标了），目标头顶飘绿色「+N」（和回血同款）、血量角标更新；
// 超出 100 的血量折成资金退还时，状态条下方飘金色「+退款」，资金数字滚上去（和回合开始收入同一套）
function playRefund(from, gain) {
  const tok = ++econTok; econBusy = true; econShown = from; hud(); fxMoney('+' + gain, 'in');
  econTimers.push(setTimeout(() => { if (alive && tok === econTok) tweenFunds(from, from + gain, 600, () => { econShown = null; econBusy = false; hud(); mark(); }); }, 250));
}
function doJoin() {
  const u = acting, id = u.id, t = joinTargetOf(game, u), f0 = game.funds[u.owner]; if (!t) return;
  const r = engineJoin(game, id); if (!r.ok) return;
  hideBar(); acting = null;
  if (r.gained > 0) popup(r.targetId, '+' + fmtHp(r.gained), 'heal');
  world.removeUnit(id, false);
  syncActed(); hud(); infoUpdate(); mark();
  if (r.refund > 0 && combatOn) playRefund(f0, r.refund);
}
bar.addEventListener('click', e => {
  const b = e.target.closest('.abtn'); if (!b || !acting) return;
  if (b.dataset.act === 'join') { doJoin(); return; }
  if (b.dataset.act === 'load') { doLoad(); return; }
  if (b.dataset.act === 'unload') { enterUnloading(); return; }
  if (b.dataset.act === 'supply') { doSupply(); return; }
  if (b.dataset.act === 'capture') { doCapture(); return; }
  if (b.dataset.act === 'attack') { if (b.classList.contains('dis')) { sfx.play('deny', 'game'); toast(tr('toast.noAmmo')); return; } enterTargeting(); return; }
  if (b.dataset.act === 'wait') { const wu = acting; engineWait(game, acting.id); clearAct(); engage(wu); syncActed(); hud(); infoUpdate(); mark(); }
});
function undoMove() {   // 撤销：单位退回原格，回到「选中」状态（蓝格重新出现，可以重新选落点）
  const u = acting; if (!u || !u.origin) return;
  const from = [u.origin.x, u.origin.y];
  if (!engineUndo(game, u.id).ok) return;
  clearAct(); world.placeAt(world.unitById(u.id), toWorld(from)); picked = toWorld(from); showCursor(picked);
  if (fuelLevel(u) !== 2) pickUnit(u);   // 2.29 燃料耗尽没有可选落点：取消一次就回到未选中
  syncActed(); hud(); infoUpdate(); mark();
}
function nearBar(px, py) {   // 浮条周围留一圈 36px 的缓冲：想点「待命」却点偏了，不算撤销
  const l = bar.offsetLeft, t = bar.offsetTop - bar.offsetHeight / 2, M = 36;
  return px > l - M && px < l + bar.offsetWidth + M && py > t - M && py < t + bar.offsetHeight + M;
}
function handleTap(px, py) {
  if (world.busy() || econBusy || previewing || aiTurn()) return;
  if (disbandMode) {   // 0.99 解散部队：点己方单位 → 确认；点别处 = 取消
    const c = selectAt(px, py), eu = c && unitAt(game, ...toEngine(c));
    if (eu && eu.owner === game.turn) askConfirm(tr('confirm.disband.title', {name: RULE_UNITS[eu.type].name}), tr('confirm.disband.body'), tr('confirm.disband.ok'), () => { endDisband(); doDisband(eu.id); });
    else { sfx.play('back', 'game'); endDisband(); }
    return;
  }
  if (acting) {
    if (unloading) { const c = selectAt(px, py), t = c && unloading.get(toEngine(c).join(',')); if (t) { sfx.play('ok', 'game'); doUnload(t); } else { sfx.play('back', 'game'); exitUnloading(); infoUpdate(); mark(); } return; }
    if (targeting) { const c = selectAt(px, py), t = c && targeting.get(toEngine(c).join(',')); if (t) { sfx.play('ok', 'game'); doAttack(t); } else { sfx.play('back', 'game'); exitTargeting(); infoUpdate(); mark(); } return; }
    if (loadPend) { if (!nearBar(px, py)) { sfx.play('back', 'game'); cancelLoadPend(); infoUpdate(); hud(); mark(); } return; }
    if (!nearBar(px, py)) { sfx.play('back', 'game'); undoMove(); }
    return;
  }
  const c = selectAt(px, py);
  if (c) {
    const [ex, ey] = toEngine(c), eu = unitAt(game, ex, ey);
    if (sel && reach.has(ex + ',' + ey) && eu && eu !== sel && canLoadInto(game, sel, eu)) { sfx.play('select', 'game'); enterLoadPend(sel, eu); infoUpdate(); hud(); return; }   // 1.21 点能载自己的运输车：先弹「装载」，不先走过去
    if (sel && reach.has(ex + ',' + ey)) { sfx.play('go', 'game'); startMove(ex, ey); infoUpdate(); hud(); mark(); return; }
    const wasSel = !!sel; clearSel();   // 0.95 棋盘点按的游戏音效：选单位 / 点格 / 取消选中 / 走 / 撤销 / 开兵工厂（和菜单的声音是两套，见 sfx.js）
    if (eu && eu.owner === game.turn && !eu.moved && !eu.acted && game.winner === null) { pickUnit(eu);
      if (fuelLevel(eu) === 2) { sfx.play('deny', 'game'); startMove(ex, ey); toast(tr('toast.noFuel'), 3000); }   // 2.27 燃料耗尽：直接弹操作菜单（原地），提示几秒后淡出
      else sfx.play('select', 'game'); }
    else if (game.terrain[ey][ex] === 'factory' && game.owners[ex + ',' + ey] === game.turn) { if (atUnitCap(game)) { toast(tr('toast.unitCap', {n: game.config.maxUnits})); sfx.play('deny', 'game'); } else { sfx.play('gear', 'game'); ars.open(c, game.turn === 0 ? 'blue' : 'red'); } }   // 0.98 兵工厂打开 = 齿轮机械声
    else if (game.terrain[ey][ex] === 'port' && !eu) { toast(tr('toast.dockSoon')); sfx.play('cell', 'game'); }   // 2.04 海军还没做
    else if (game.terrain[ey][ex] === 'airport' && !eu) { toast(tr('toast.airSoon')); sfx.play('cell', 'game'); }   // 2.05 空军还没做
    else sfx.play(wasSel ? 'back' : 'cell', 'game');   // 0.88：满员不开生产界面，直接提示
  } else { if (sel) sfx.play('back', 'game'); clearSel(); }
  infoUpdate(); hud(); mark();
}
function handleLong(px, py) {   // 长按（0.60）：同样选中这一格，但出完整版详细面板（自己的兵工厂也是看详情，不开生产界面）
  if (econBusy) return;
  const c = selectAt(px, py);
  infoUpdate(); hud(); mark();
  if (c) { sfx.play('open', 'game'); detail.open(c); }
}

// ── 详细信息面板（0.57）：点格子后，面板出现在光圈所在位置的【另一侧】（光圈在左半屏 → 面板在右下，反之亦然；中间 46%–54% 不切换，免得抖）。
//    单位卡（名字 / 血量 / 燃料 / 弹药）在上，地形卡（名字 / 防御星 / 归属）在下；数据全部来自引擎（rules/engine + data）。 ──
let infoSide = 'r';
function infoUpdate() {
  const dp = $('dp');
  if (!picked) { dp.hidden = true; rngBtns(null); return; }
  const [ex, ey] = toEngine(picked), T = RULE_TERRAINS[game.terrain[ey][ex]], eu = unitAt(game, ex, ey), o = game.owners[ex + ',' + ey];
  $('uCard').hidden = !eu;
  if (eu) {
    const d = RULE_UNITS[eu.type], hp = dispHp(eu.hp);
    $('uCard').innerHTML = `<h3><i class="dot ${eu.owner === 0 ? 'b' : 'r'}"></i>${d.name}</h3>` +
      `<div class="drow"><span>${tr('card.hp')}</span><span class="hpbar"><i style="width:${eu.hp}%;background:${hp >= 7 ? '#6ee06e' : hp >= 4 ? '#ffd45a' : '#ff6b5e'}"></i></span><b>${eu.hp}/100</b></div>` +
      `<div class="drow${['', ' fwarn', ' fcrit'][fuelLevel(eu)]}"><span>${tr('card.fuel')}${fuelLevel(eu) ? `<em>${tr(fuelLevel(eu) > 1 ? 'card.fuelEmpty' : 'card.fuelLow')}</em>` : ''}</span><b>${d.fuel === Infinity ? '∞' : eu.fuel + '/' + d.fuel}</b></div>` +
      `<div class="drow"><span>${tr('card.ammo')}</span><b${d.ammo && eu.ammo <= 0 ? ' class="zero"' : ''}>${d.ammo ? eu.ammo + '/' + d.ammo : '—'}</b></div>` +
      (d.carry ? `<div class="drow"><span>${tr('card.cargo')}</span><b>${eu.cargo ? RULE_UNITS[eu.cargo.type].name + ' ' + eu.cargo.hp + '/100' : tr('card.cargoEmpty')}</b></div>` : '');   // 1.20 运输车显示载员
  }
  $('tCard').innerHTML = `<h3>${T.name}</h3><div class="drow"><span>${tr('card.def')}</span><b class="stars">${T.stars ? '★'.repeat(T.stars) : '—'}</b></div>` + (T.property ? `<div class="drow"><span>${tr('card.owner')}</span><b>${o === undefined ? tr('card.neutral') : OWN[o]}</b></div>` + (eu && eu.cap > 0 ? `<div class="drow"><span>${tr('card.capture')}</span><b>${eu.cap}/${T.capture}</b></div>` : '') : '');
  rngBtns(eu);
  dp.hidden = false; infoPlace();
}
function infoPlace() {   // 相机移动 / 旋转后光圈在屏幕上的位置会变，面板跟着换边
  const dp = $('dp'); if (!picked || dp.hidden) return;
  const v = new THREE.Vector3(picked[0] * 2, world.surfaceY(picked[0], picked[1]), picked[1] * 2).project(cam.cam), sx = (v.x + 1) / 2 * stage.w;
  if (sx < stage.w * .46) infoSide = 'r'; else if (sx > stage.w * .54) infoSide = 'l';
  dp.className = 'dpanel ' + infoSide + (infoSide === 'r' && !$('dBtns').hidden ? ' hasb' : '');   // 面板在右边、按钮也在右下角时，面板整体抬高让出按钮的位置
}

// ── 范围预览（1.12）：点任何单位（己方已行动 / 敌方也行），详细面板底部有两个「按住显示、松手关闭」的键：「移动范围」（这个单位下一步能走到哪）和「攻击范围」（只有远程单位有）。
//    面板永远在光圈的另一侧，所以按住的手指不会挡住范围。自己选中的单位（蓝格已经在显示）不再给移动范围键。预览只画格子，不影响选中 / 行动状态；松手后恢复按之前的显示（选中中的单位 = 蓝格回来）。
const dBtns = $('dBtns');
let previewing = null;
function rngBtns(eu) {
  const show = !!eu && !acting && !targeting && !disbandMode && game.winner === null;
  const mv = show && sel !== eu, at = show && !!atkRangeOf(eu);
  dBtns.querySelector('[data-k=move]').hidden = !mv; dBtns.querySelector('[data-k=atk]').hidden = !at; dBtns.hidden = !(mv || at);
  if (!show) previewOff();
}
function previewOn(k) {
  const eu = picked && unitAt(game, ...toEngine(picked)), w = eu && world.unitById(eu.id); if (!eu || !w || acting || world.busy()) return;
  if (k === 'atk') { const cells = atkRangeOf(eu); if (!cells) return; world.showPreview(cells, w, 'atk'); }
  else world.showPreview([...engineFoot(game, eu)].map(q => toWorld(q.split(',').map(Number))), w, 'move');
  previewing = k; mark();
}
function previewOff() {
  if (!previewing) return; previewing = null; world.clearRange();
  if (sel) pickUnit(sel);
  mark();
}
for (const b of dBtns.querySelectorAll('.rbtn')) {
  b.addEventListener('pointerdown', e => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch (x) {} b.classList.add('on'); previewOn(b.dataset.k); });
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(t, () => { b.classList.remove('on'); previewOff(); });
  b.addEventListener('contextmenu', e => e.preventDefault());
}

// ── HUD ──
const debug = !!opts.debug;
let fps = 0, frames = 0, t0 = performance.now();
const cellsTxt = () => Math.round(cam.cells * 10) / 10;
let econBusy = false, econShown = null, econTok = 0, econTimers = [];   // 0.81：回合开始「收入 → 修理」动画期间：econShown = 状态条上显示的资金（null = 跟引擎走），econBusy 挡住操作
let orbitOn = false, orbitAcc = 0, resT = 0;   // 0.91：胜负分出后镜头缓慢绕场（用户一碰战场 / 点旋转就停）；resT = 结算面板延迟弹出的计时
let cellsSaveT = 0, hudSig = '', lastCells = null, zoomT = 0, zoomOn = false, hudReady = false, hudStuck = false, bannerT = 0;
// 视距提示（0.56）：缩放时右上「旋转」按钮临时变成当前视距（格数），随缩放实时变化；停手 2 秒后淡出，变回旋转图标（双指还按着就继续等）
const rotSpan = $('bRot').firstElementChild;
function showZoom() {
  rotSpan.style.opacity = 1; rotSpan.textContent = cellsTxt(); rotSpan.classList.add('zoom'); zoomOn = true;
  clearTimeout(zoomT); zoomT = setTimeout(hideZoom, 2000);
}
function hideZoom() {
  if (!alive || !zoomOn) return;
  if (pts.size > 1) { zoomT = setTimeout(hideZoom, 600); return; }
  rotSpan.style.opacity = 0;
  zoomT = setTimeout(() => { rotSpan.innerHTML = ROT_SVG; rotSpan.classList.remove('zoom'); rotSpan.style.opacity = 1; zoomOn = false; }, 200);
}
function hud() {   // 左上角：第 N 天 · 当前回合方 · 金币（0.55 起战场上不再有左下角说明面板；点格子的详细信息面板另行设计，describe() 先留着）
  const t = game.turn, shown = econShown !== null ? econShown : game.funds[t], idle = game.winner === null ? game.units.filter(u => u.owner === t && !u.acted).length : 0, wx = weatherOf(game), sig = game.day + '|' + t + '|' + shown + '|' + idle + '|' + wx;
  if (sig !== hudSig) { hudSig = sig; $('hDay').textContent = tr('hud.day', {n: game.day}) + (wx === 'clear' ? '' : ' · ' + tr('weather.' + wx)); $('hTeam').textContent = OWN[t]; $('hDot').className = 'dot ' + (t === 0 ? 'b' : 'r'); $('hFunds').textContent = shown; $('nCnt').textContent = idle > 99 ? '99' : (idle || ''); $('nCnt').classList.toggle('two', idle > 9); $('bNext').classList.toggle('off', !idle); }
  // 0.69：两档提醒。① 本方单位全部行动完 = 状态条脉冲（可以结束回合了，但可能还想造兵）；② 脉冲的同时再也没有有效操作了（没有能造兵的兵工厂：都造过了 / 被单位占着 / 钱不够最便宜的单位）= 才自动弹出结束确认。
  const mine = game.units.filter(u => u.owner === game.turn), ready = game.winner === null && mine.every(u => u.acted), stuck = ready && !canProduce(game) && !aiTurn(), pulse = ready && mine.length > 0 && !aiTurn();   // 0.86：开局没有单位时不脉冲（还没东西可「行动完」），但钱不够造兵 = 无事可做，照样弹确认
  if (pulse !== hudReady) { hudReady = pulse; $('hudL').classList.toggle('ready', pulse); }
  if (!stuck) hudStuck = false;
  else if (!hudStuck) {   // 刚刚变成「无事可做」的这一刻：弹出确认；兵工厂 / 详细面板 / 暂停菜单开着就先等着（它们关上时会再检查一次）；确认已经开着就不重复弹
    if (!$('endm').hidden) hudStuck = true;
    else if ($('pause').hidden && !ars.isOpen && !detail.isOpen && !intel.isOpen && !econBusy) { hudStuck = true; openEnd(); }
  }
  infoPlace();
  if (lastCells !== cam.cells) { if (lastCells !== null) { showZoom(); clearTimeout(cellsSaveT); cellsSaveT = setTimeout(() => { try { localStorage.setItem(CELLS_KEY, String(Math.round(cam.cells * 100) / 100)); } catch (e) {} }, 500); } lastCells = cam.cells; world.setHpView({k: Math.max(1, cam.cells / 9)}); }   // 视距变了（双指 / 滚轮 / 松手吸附）：旋转按钮临时变成视距数字
  if (debug) $('dbg').textContent = `${fps.toFixed(0)}fps · ${renderer.info.render.triangles}△ · ${renderer.info.render.calls}绘制`;
}
// 结束回合（0.58）：点左上状态条 → 状态条下方弹出确认；点「结束回合」才真正结束：引擎 endTurn（换人 / 天数 / 单位恢复 / 收入 / 兵工厂可再生产）→ 中央大横幅「第 N 天」
let cfmAct = null;   // 0.99 通用确认框（复用结束回合的那个）：askConfirm 设置它，点「确定」时执行；openEnd 清掉它
function askConfirm(title, note, okText, fn) { $('eTitle').textContent = title; const n = $('eNote'); n.hidden = !note; n.textContent = note || ''; $('endm').querySelector('[data-act=ok]').textContent = okText; cfmAct = fn; $('endm').hidden = false; }
function openEnd() {
  cfmAct = null; $('endm').querySelector('[data-act=ok]').textContent = tr('end.ok');
  const t = game.turn, f = [...Object.keys(game.owners)].filter(k => game.owners[k] === t && !game.built.has(k)).filter(k => { const [x, y] = k.split(',').map(Number); return game.terrain[y][x] === 'factory' && !unitAt(game, x, y); }).length;
  $('eTitle').textContent = tr('end.title', {n: game.day, team: OWN[t]});
  const note = $('eNote'); note.hidden = !(f && game.funds[t] >= 1000); note.textContent = tr('end.note', {n: f});   // 单位没行动这一项，等移动 / 攻击接入后再加
  $('endm').hidden = false;
}
const closeEnd = () => { $('endm').hidden = true; cfmAct = null; $('endm').querySelector('[data-act=ok]').textContent = tr('end.ok'); };
// 0.88 每一方记住自己上次的镜头位置：结束回合时存下结束方的镜头（正在「找单位」轮流时存轮流之前的位置），换边后镜头平滑移到新一方上次的位置；
// 还没存过的一方（红军第一回合）去自己的总部附近。这样换边后不用再手动把镜头拖回自己阵营才好操作。
const camMem = resumed && resume.camMem ? [resume.camMem[0] || null, resume.camMem[1] || null] : [null, null];
const homeCam = side => {
  const k = Object.keys(game.owners).find(q => game.owners[q] === side && game.terrain[+q.split(',')[1]][+q.split(',')[0]] === 'hq'); if (!k) return null;
  const [x, y] = k.split(',').map(Number), c = toWorld([x, y]); return {x: c[0] * 2 + (x < game.w / 2 ? 10 : -10), z: c[1] * 2};
};
let toastT = 0;
function toast(text, ms = 1900) {   // 0.88：屏幕上方一条短提示（红色底，1.8 秒后淡出）
  let el = $('gmToast'); if (!el) { el = document.createElement('div'); el.id = 'gmToast'; $('hudL').parentNode.appendChild(el); }
  el.textContent = text; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => el.classList.remove('on'), ms);
}
// ── 存档 / 投降 / 解散（0.99）──
const SAVE_KEY = opts.mode === 'hot' ? 'gridmarch.save.hot' : 'gridmarch.save';   // 只有一个存档位：主页「继续」读它。里面带 gid，投降 / 分出胜负 / 换图时只清自己这一局的
function saveGame() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({v: 1, gid, seed, army, ver: window.GM_VERSION || '', savedAt: Date.now(), game: serializeGame(game), cam: {x: cam.target.x, z: cam.target.z, yaw: cam.yaw}, camMem})); return true; } catch (e) { return false; }
}
function clearSave() { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} }   // 投降撤退：不管存档属于哪一局，一律清空（1.00）
function dropSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && s.gid === gid) localStorage.removeItem(SAVE_KEY); } catch (e) {} }
function saveAndHome() {   // 暂停菜单「返回主页」：先存档再退出（选中 / 走到一半的单位先退回原位）；分出胜负的局不存、顺手清掉自己的旧存档
  pause.hidden = true;
  if (world.busy() || econBusy) { toast(tr('toast.busy')); return; }
  if (game.winner !== null) dropSave();
  else { clearSel(); if (acting) undoMove(); clearAct(); if (!saveGame()) { toast(tr('toast.saveFail')); return; } }
  unmountBattle(); if (opts.onExit) opts.onExit();
}
let disbandMode = false;   // 解散部队：从暂停菜单「军务」进来，点一个己方单位 → 确认 → 解散；点空白取消
function setHint(text) { let el = $('gmHint'); if (!el) { el = document.createElement('div'); el.id = 'gmHint'; $('hudL').parentNode.appendChild(el); } el.textContent = text || ''; el.hidden = !text; }
function startDisband() { if (game.winner !== null) return; clearSel(); if (acting) undoMove(); clearAct(); disbandMode = true; setHint(tr('hint.disband')); mark(); }
function endDisband() { disbandMode = false; setHint(''); clearSel(); mark(); }
function doDisband(id) {
  const r = engineDisband(game, id); if (!r.ok) return;
  sfx.play('poof', 'game'); world.removeUnit(id, combatOn); toast(tr('toast.disbanded', {name: RULE_UNITS[r.unit.type].name}));
  syncActed(); hud(); infoUpdate(); mark(); if (game.winner !== null) showWinner();
}
function doEndTurn() {
  if (loadPend) { clearAct(); clearSel(); }
  for (const u of game.units) if (u.owner === game.turn && !u.acted) engage(u);   // 1.22 没下命令就结束回合：邻格有敌人就自动转向瞄准，没有就放松   // 1.21 装载菜单开着就结束回合 = 取消
  if (acting && (joinTargetOf(game, acting) || loadTargetOf(game, acting))) undoMove();   // 停在合流格上没点合流就结束回合：先把画面里的单位退回原位（引擎的 endTurn 也会退）
  const prev = game.turn, r = engineEndTurn(game); if (!r.ok) return;
  // 0.99：记下结束方的镜头。只在「纯浏览」时用轮流前的位置——镜头还停在「找单位」跳过去的地方、而且那个单位没行动过；
  // 跳过去之后行动了（或者手动拖过镜头），就记当前位置，不然换边再换回来镜头会回到错的地方
  const browsing = cycleHome && lastJump && Math.hypot(cam.target.x - lastJump.x, cam.target.z - lastJump.z) < .6 && game.units.some(q => q.id === nextFocus && !q.acted);
  camMem[prev] = browsing ? {...cycleHome} : {x: cam.target.x, z: cam.target.z};
  if (game.winner === null) { const m = camMem[game.turn] || homeCam(game.turn); if (m) cam.panTo(m.x, m.z, .7); }
  hudReady = false; hudStuck = false; $('hudL').classList.remove('ready'); clearSel(); clearAct();
  nextFocus = 0; cycleHome = null; lastJump = null;
  const swamp = r.swamp || [], reps = r.repairs || [];
  const fx = combatOn && ((r.income || 0) > 0 || reps.length > 0 || swamp.length > 0 || (r.supplied || []).length > 0);   // 关了「作战动画」就不演，直接到账
  if (fx) { if (r.fundsBefore !== undefined) econShown = r.fundsBefore; econBusy = true; for (const q of reps) holdHp.add(q.id); for (const q of swamp) if (!q.dead) holdHp.add(q.id); }
  else for (const q of swamp) if (q.dead) world.removeUnit(q.id, false);   // 沼泽扣死的单位：引擎里已经没了，画面里也要拿掉
  precipSync(); if (r.newDay && r.weather !== 'clear' && game.winner === null) toast(tr('weather.toast.' + r.weather));   // 1.80 新的一天开始：换天气画面；恶劣天气弹一条规则提示（不预告）
  syncActed(); hud(); infoUpdate(); mark();
  if (game.winner === null) playBanner();   // 沼泽把轮到的这一方扣光：对方直接获胜，不放「第 N 天」横幅，演完直接报胜负
  if (fx) playEconomy(r); else if (game.winner !== null) showWinner();
}
// 0.81 回合开始的经济动画（规则在 engineEndTurn 里已经结算好，这里只是演）：横幅快滑出时 → 状态条下方飘「+收入」，资金数字滚动涨上去 →
// 然后所有在己方建筑上回血的单位「同时」飘绿色「+N」（和被打时的伤害飘字同一套动画，只是变成加），同时状态条下方飘「-修理费合计」，资金数字同步滚动扣下来。
// 期间 econBusy 挡住点击；全部演完才解除，再检查一次「无事可做」提醒。
function fxMoney(text, cls) {   // 状态条下方、资金数字正下方飘一个数字（只动 transform / opacity）
  const bar = $('hudL'), f = $('hFunds'), el = document.createElement('div');
  el.className = 'fxm ' + cls; el.textContent = text;
  el.style.left = Math.round(bar.offsetLeft + f.offsetLeft + f.offsetWidth / 2) + 'px'; el.style.top = Math.round(bar.offsetTop + bar.offsetHeight + 16) + 'px';
  bar.parentNode.appendChild(el); setTimeout(() => el.remove(), 1500);
}
function tweenFunds(from, to, ms, done) {
  const tok = econTok, f = $('hFunds'), t0 = performance.now(); f.classList.remove('up', 'down'); f.classList.add(to > from ? 'up' : 'down');
  const step = now => {
    if (!alive || tok !== econTok) return;
    const k = Math.max(0, Math.min(1, (now - t0) / ms)), e = 1 - (1 - k) * (1 - k);   // rAF 时间戳可能比 t0 早一点点，k 不夹下限第一帧会冒出反向的数（测试抓到 3010）
    econShown = Math.round(from + (to - from) * e); f.textContent = econShown;
    if (k < 1) requestAnimationFrame(step); else { f.classList.remove('up', 'down'); done(); }
  };
  requestAnimationFrame(step);
}
function playEconomy(r) {
  const tok = ++econTok, later = (fn, ms) => econTimers.push(setTimeout(() => { if (alive && tok === econTok) fn(); }, ms / spd()));
  const after = (r.income || 0) > 0 ? r.fundsBefore + r.income : r.fundsBefore, reps = r.repairs || [], swamp = r.swamp || [], sup = r.supplied || [];
  const finish = () => { econShown = null; econBusy = false; holdHp.clear(); syncActed(); hud(); infoUpdate(); mark(); if (game.winner !== null) showWinner(); };
  const repairPhase = () => {
    if (!reps.length && !swamp.length && !sup.length) return finish();
    // 0.83：回血（绿 +N）和沼泽掉血（红 -N，与被打同款；掉到 0 的单位倒下）在同一刻一起演
    for (const q of swamp) { popup(q.id, '-' + fmtHp(q.damage), 'hurt'); holdHp.delete(q.id); if (q.dead) world.removeUnit(q.id, true); }
    for (const q of reps) popup(q.id, '+' + fmtHp(q.heal), 'heal');
    for (const id of sup) if (!reps.some(q => q.id === id)) popup(id, tr('pop.supply'), 'heal');   // 1.25 运输车回合开始自动补给
    for (const q of reps) holdHp.delete(q.id);
    syncActed(); mark();
    if (r.repairCost > 0) { fxMoney('-' + r.repairCost, 'out'); later(() => tweenFunds(after, after - r.repairCost, 700, () => later(finish, 350)), 250); }
    else later(finish, 1000);
  };
  const incomePhase = () => {
    if (!(r.income > 0)) return repairPhase();   // （没有收入就直接进下一段）
    fxMoney('+' + r.income, 'in');
    later(() => tweenFunds(r.fundsBefore, after, 700, () => later(repairPhase, 450)), 250);
  };
  later(incomePhase, 650);
}
function playBanner() {   // 换回合的大横幅：深蓝斜切横幅从左滑入、金色大字「第 N 天」缩放落下、扫光一闪、停一下再向右滑出；期间挡住触摸
  const b = $('banner'), t = game.turn;
  $('bDay').textContent = tr('hud.day', {n: game.day}); $('bTeam').textContent = tr('banner.turn', {team: OWN[t]}); $('bDot').className = 'dot ' + (t === 0 ? 'b' : 'r'); b.className = 'banner ' + (t === 0 ? 'b' : 'r');
  b.hidden = false; void b.offsetWidth; b.classList.add('play');
  clearTimeout(bannerT); bannerT = setTimeout(() => { b.hidden = true; b.classList.remove('play'); }, 1700 / spd());
}
$('hudL').onclick = () => { if (game.winner !== null || aiTurn()) return; if (!world.busy() && !econBusy && $('pause').hidden && !ars.isOpen && !detail.isOpen && !intel.isOpen) openEnd(); };
$('endm').addEventListener('click', e => {
  if (e.target.id === 'endm') return closeEnd();   // 点外面 = 取消
  const b = e.target.closest('button'); if (!b) return;
  const fn = cfmAct; closeEnd(); if (b.dataset.act === 'ok') { if (fn) fn(); else doEndTurn(); }
});
// 右上角两个图标按钮：旋转画面（顺时针 90°）+ 暂停菜单（继续 / 视距 / 换边 / 换图 / 返回主页，样式同主页菜单）
$('pInfo').textContent = tr('menu.mapSeed', {name: preset.name, seed});
const pause = $('pause');
// 0.86 找未行动单位：本回合自己「还没行动过」（没待命 / 没攻击 / 没占领）的单位，按编号轮流切换，镜头平滑平移到它身上；没有时按钮变灰
let nextFocus = 0, cycleHome = null, lastJump = null;   // lastJump：最近一次「找单位」镜头跳到的位置   // cycleHome：开始轮流找单位那一刻的镜头位置；轮完一圈后再点一下，镜头回到这里（不用手动拖回自己阵营），再点才重新从第一个开始
// 0.93 长按这个键（约 0.45 秒）= 战场情报；按住时按钮外圈金环慢慢扩开。长按触发后抬手那一下不再算「点一下找单位」
let intelLp = 0, intelFired = false; const bNext = $('bNext');
// 2.45 AI 对 AI 时的倍速键：1 / 2 / 4 / 8，记在本机
let speed = 1; try { speed = +localStorage.getItem('gm.speed') || 1; } catch (e) {}
const spd = () => aiSides().length > 1 ? speed : 1;
if (aiSides().length > 1) { $('bSpeed').style.display = ''; $('nSpd').textContent = speed + 'x'; }
$('bSpeed').onclick = () => { speed = speed >= 8 ? 1 : speed * 2; $('nSpd').textContent = speed + 'x'; try { localStorage.setItem('gm.speed', speed); } catch (e) {} };
const canIntel = () => !world.busy() && !econBusy && $('pause').hidden && !ars.isOpen && !detail.isOpen && !intel.isOpen && game.winner === null;
const intelEnd = () => { clearTimeout(intelLp); intelLp = 0; bNext.classList.remove('charge'); };
bNext.addEventListener('pointerdown', () => { intelFired = false; intelEnd(); if (!canIntel()) return; bNext.classList.add('charge'); intelLp = setTimeout(() => { intelLp = 0; bNext.classList.remove('charge'); if (!alive || !canIntel()) return; intelFired = true; sfx.play('open', 'game'); intel.open(); }, 450); });
['pointerup', 'pointercancel', 'pointerleave'].forEach(t => bNext.addEventListener(t, intelEnd));
bNext.oncontextmenu = e => e.preventDefault();
$('bNext').onclick = () => {
  if (intelFired) { intelFired = false; return; }
  if (world.busy() || econBusy || !$('pause').hidden || ars.isOpen || detail.isOpen || intel.isOpen || game.winner !== null || aiTurn()) return;
  const list = game.units.filter(u => u.owner === game.turn && !u.acted).sort((a, b) => a.id - b.id); if (!list.length) return;
  // 1.01 重写：镜头只在闲置单位之间轮换，不再有「回到开始前位置 / 基地视角」这一步。
  // 多个闲置单位：每按一下去下一个（轮完回到第一个）；镜头已经停在某个单位身上时这一下直接看下一个。只有一个：每按一下都对准它。
  // cycleHome 只留给「结束回合时的镜头记忆」用（见 endTurn），按键本身不再回去
  const here = {x: cam.target.x, z: cam.target.z}, AIM = .6, near = (p, q) => p && q && Math.hypot(p.x - q.x, p.z - q.z) < AIM;
  const at = q => { const w = world.unitById(q.id); return w ? {x: w.x, z: w.z} : null; };
  let u = list.find(q => q.id > nextFocus) || list[0];
  for (let i = 0; i < list.length && list.length > 1 && u && near(here, at(u)); i++) { nextFocus = u.id; u = list.find(q => q.id > nextFocus) || list[0]; }
  const w = at(u); if (!w) return;
  if (!cycleHome) cycleHome = here;
  nextFocus = u.id; lastJump = w; cam.panTo(w.x, w.z); mark();
};
$('bRot').onclick = () => { orbitOn = false; if (zoomOn) { clearTimeout(zoomT); rotSpan.innerHTML = ROT_SVG; rotSpan.classList.remove('zoom'); rotSpan.style.opacity = 1; zoomOn = false; } cam.rotate(1); mark(); };   // 正显示视距数字时点一下 = 立刻变回图标并旋转
// 画质（0.66）：暂停菜单第二页；目前只有「帧率显示」开关（存 localStorage gridmarch.showFps）
const FPS_KEY = 'gridmarch.showFps';
let fpsOn = false; try { fpsOn = localStorage.getItem(FPS_KEY) === '1'; } catch (e) {}
const fpsEl = $('fpsb'), fpsNum = fpsEl.firstElementChild;
let fpsSum = 0, fpsN = 0, fpsPrev = 0, fpsT = 0, fpsLast = null, fpsChain = false;   // 采样：只统计「连续出帧」的相邻帧间隔；光圈 30 帧/秒是设计值，不计入
function fpsRender() {
  fpsEl.hidden = !fpsOn; if (!fpsOn && fpsPanelOpen) panelSet(false); $('pFpsSt').textContent = tr(fpsOn ? 'menu.on' : 'menu.off'); $('pFpsSt').classList.toggle('on', fpsOn);
  if (!fpsOn) return;
  const v = fpsLast, lv = v === null ? 'n' : v >= 50 ? 'g' : v >= 40 ? 'y' : v >= 30 ? 'o' : 'r';
  fpsNum.textContent = v === null ? '--' : Math.min(999, Math.round(v)); fpsEl.className = 'fpsb lv-' + lv + (fpsStale && !fpsPanelOpen ? ' idle' : '') + (fpsPanelOpen ? ' open' : '');
}
let fpsStale = true;
// 2.18 卡顿记录：单位移动中，相邻两帧间隔超过 25ms 记一条（记的是拖慢它的上一帧里 CPU 花在哪；「其余」≈ GPU / 系统）
const jank = {frames: 0, slow: 0, list: [], prev: null, trace: [], id: null, tail: 0};   // trace = 最近一次移动的逐帧记录（含到达后 6 帧）
const JANK_KIND = {light: 'tank', medium: 'mdtank', heavy: 'neotank', scout: 'recon', apc: 'apc', mlrs: 'rocket', art: 'arty', inf: 'inf', at: 'mech'};
function jankCheck(gap) {
  const p = jank.prev; jank.prev = null; if (!p || document.hidden) return;
  if (p.fresh) jank.trace = [];
  if (jank.trace.length < 240) jank.trace.push({...p, gap});
  if (p.tail) return;
  jank.frames++; if (gap <= 25) return;
  jank.slow++; jank.list.unshift({...p, gap}); jank.list.length = Math.min(jank.list.length, 5);
}
// 逐帧小柱：上排帧间隔（红 = 超 25ms），下排单位这一帧走的距离；蓝 = 最后一格，黄 = 到达帧，灰 = 到达后
function traceHtml() {
  const t = jank.trace; if (!t.length) return '';
  const bars = (val, max, color) => `<div style="display:flex;align-items:flex-end;gap:0;height:34px;margin:2px 0">${t.map(j => `<i style="flex:1;min-width:0;height:${Math.max(1, Math.min(34, val(j) / max * 34)).toFixed(1)}px;background:${color(j)}"></i>`).join('')}</div>`;
  const base = j => j.arrive ? '#ffd34d' : j.tail ? '#6b7785' : j.last ? '#5aa9ff' : '#cfe0f0';
  const worst = Math.round(Math.max(...t.map(j => j.gap))), top = Math.max(.001, ...t.map(j => j.step));
  return `<div class="fr"><span>${tr('hud.trace')} ${t[0].who} · ${t[0].sh}</span><b>${tr('hud.traceMax', {n: t.length, ms: worst})}</b></div>`
    + bars(j => j.gap, 50, j => j.gap > 25 ? '#ff6b5e' : base(j))
    + `<div class="fr sub"><span>${tr('hud.traceStep')}</span></div>` + bars(j => j.step, top, base);
}
const jankHtml = () => traceHtml() + `<div class="fr"><span>${tr('hud.jank')}</span><b>${jank.slow} / ${jank.frames}</b></div>`
  + jank.list.map(j => `<div class="fr sub"><span>${j.who} ${Math.round(j.gap)}ms</span><b>${tr('hud.jankRow', {u: j.upd.toFixed(0), r: j.ren.toFixed(0), o: Math.max(0, j.gap - j.upd - j.ren).toFixed(0)})}</b></div>`).join('');
// 1.36 性能仪表盘：点帧率小标展开 / 收起（玻璃底板）。「实际帧率」= 每秒真正出了多少帧（含水 / 河 / 待机 / 光圈这些动画的重画；静止不重画就是 0）；
// 三角形 = 刚画完的那一帧 GPU 实际画的，拆成「画面 / 阴影」两遍（three 的 info.render 在阴影那一遍之后会清零，所以它只是画面那一遍，阴影另外量、再加起来）；重画来源 = 每秒各来源触发了多少次重画。
const fpsPanel = $('fpsp'); let fpsPanelOpen = false;
const pm = {renders: 0, cpu: 0, tri: 0, calls: 0, shTri: 0, shCalls: 0, shT: 0, shC: 0, shU: 0, shLast: 0, since: performance.now()}, rs = {cam: 0, move: 0, idle: 0, flow: 0, water: 0, cloud: 0, pulse: 0, cursor: 0};   // shTri / shCalls：阴影那一遍的累加器（每次 render 前清零）；shT / shC：主画面那一帧渲染完立刻锁定的值；rs：本 0.5 秒内各来源触发的重画次数
const fmt = n => Math.round(n).toLocaleString('en-US');
function panelRender(real, cpuMs, rsPerSec) {
  const src = [['cam', 'hud.sCam'], ['move', 'hud.sMove'], ['idle', 'hud.sIdle'], ['flow', 'hud.sFlow'], ['water', 'hud.sWater'], ['cloud', 'hud.sCloud'], ['pulse', 'hud.sPulse'], ['cursor', 'hud.sCursor']].filter(([k]) => rsPerSec[k] >= 1).map(([k, t]) => tr(t) + ' ' + Math.round(rsPerSec[k])).join('　') || tr('hud.none');
  const row = (k, v, cls) => `<div class="fr${cls ? ' ' + cls : ''}"><span>${tr(k)}</span><b>${v}</b></div>`;
  fpsPanel.innerHTML = row('hud.real', Math.round(real) + ' fps') + row('hud.cont', fpsLast === null ? '--' : Math.round(fpsLast) + ' fps') + row('hud.cpu', cpuMs ? cpuMs.toFixed(1) + ' ms' : '--')
    + row('hud.tri', fmt(pm.tri + pm.shT)) + row('hud.triSplit', fmt(pm.tri) + ' / ' + fmt(pm.shT), 'sub') + row('hud.calls', fmt(pm.calls + pm.shC) + ' (' + fmt(pm.calls) + ' / ' + fmt(pm.shC) + ')')
    + row('hud.shU', Math.round(rsPerSec.shU || 0) + ' / s') + row('hud.shLast', fmt(pm.shLast), 'sub') + row('hud.src', src, 'src') + row('hud.lod', tr('hud.lodN', {n: ulodLevel}) + ' · ' + cam.cells.toFixed(1) + ' ' + tr('hud.cells'), 'sub') + row('hud.cloud', cloudText(), 'sub') + jankHtml() + `<div class="fn">${tr('hud.note')}</div>`;
}
function panelSet(open) { fpsPanelOpen = open && fpsOn; fpsPanel.hidden = !fpsPanelOpen; fpsEl.classList.toggle('open', fpsPanelOpen); if (fpsPanelOpen) { pm.renders = 0; pm.cpu = 0; pm.since = performance.now(); for (const k in rs) rs[k] = 0; panelRender(0, 0, rs); } }
fpsEl.onclick = () => panelSet(!fpsPanelOpen); fpsPanel.onclick = () => panelSet(false);
function panelTick(now) {   // 每 0.5 秒刷新一次
  const dt = (now - pm.since) / 1000; if (dt < .5) return;
  const per = {}; for (const k in rs) { per[k] = rs[k] / dt; rs[k] = 0; } per.shU = pm.shU / dt; pm.shU = 0;
  panelRender(pm.renders / dt, pm.renders ? pm.cpu / pm.renders : 0, per); pm.renders = 0; pm.cpu = 0; pm.since = now;
}
function fpsTick(now) {   // 每 0.5 秒结算一次：攒够 3 个样本就算；攒不够且 1 秒没有新样本 = 画面静止（显示上一次的数字并变灰）
  if (now - fpsT < 500) return; fpsT = now;
  if (fpsN >= 3) { fpsLast = 1000 / (fpsSum / fpsN); fpsStale = false; fpsSum = 0; fpsN = 0; }
  else if (now - fpsPrev > 1000) { fpsStale = true; fpsSum = 0; fpsN = 0; }
  if (fpsOn) fpsRender();
  if (fpsPanelOpen) panelTick(now);
}
// 作战动画（0.70）：开 = 攻击时单位转向目标、播放模型自带的开火动画、被打掉的单位缩小消失；关 = 全部跳过，只飘伤害数字（存 localStorage gridmarch.combatAnim）
const CANIM_KEY = 'gridmarch.combatAnim';
let combatOn = true; try { combatOn = localStorage.getItem(CANIM_KEY) !== '0'; } catch (e) {}
function canimRender() { $('pCombatSt').textContent = tr(combatOn ? 'menu.on' : 'menu.off'); $('pCombatSt').classList.toggle('on', combatOn); }
canimRender();
// 1.26 待机动画（画质菜单里的开关，默认开）：约 15 帧/秒驱动 world.animate；移动 / 战斗 / 开门中、页面在后台、菜单盖着时不跑
const IDLE_KEY = 'gridmarch.idleAnim';
let idleOn = true; try { idleOn = localStorage.getItem(IDLE_KEY) !== '0'; } catch (e) {}
if (/[?&]idle=0\b/.test(location.search)) idleOn = false;   // 冒烟测试用：软件渲染下持续出帧太慢，旧测试都带 &idle=0
const ULOD_KEY = 'gridmarch.unitLod';   // auto | 0 最高 | low 最低（旧版存过 '2'，按 low 处理）
let ulodMode = 'auto'; try { const v = localStorage.getItem(ULOD_KEY); ulodMode = v === '0' ? '0' : (v === 'low' || v === '2') ? 'low' : 'auto'; } catch (e) {}
let ulodLevel = 0;
const LOD_AT = [6, 8, 10], LOD_HYS = .15, LOD_MAX = 3;   // 视距 < 6 格 0 级；6~8 格 1 级；8~10 格 2 级；≥ 10 格 3 级（各留 ±0.15 格滞后，免得卡在边界上来回换）
function pickLod() {   // 按「步兵在屏幕上有多大」分档（正交相机，屏幕各处一样大，所以只看缩放）
  if (ulodMode === '0') return 0; if (ulodMode === 'low') return LOD_MAX;
  const c = cam.cells; let L = ulodLevel;
  while (L < LOD_MAX && c >= LOD_AT[L] + LOD_HYS) L++;
  while (L > 0 && c < LOD_AT[L - 1] - LOD_HYS) L--;
  return L;
}
const TERRAIN_LOD = [0, 0, 1, 2];   // 1.40 山（1.41 起加上森林、沼泽）的细节档跟着步兵档走：0~1 级（< 8 格）原样；2 级（8~10 格）约 -29% 面；3 级（≥ 10 格 / 手动最低）约 -50% ~ -60% 面
function applyLod() { const L = pickLod(); if (L !== ulodLevel) { ulodLevel = L; world.setUnitLod(L); world.setMountainLod(TERRAIN_LOD[L]); world.setVegLod(TERRAIN_LOD[L]); world.setVehicleLod(TERRAIN_LOD[L]); mark(); } }
function ulodRender() { $('pULodSt').textContent = tr(ulodMode === 'auto' ? 'menu.ulodAuto' : ulodMode === '0' ? 'menu.ulodHigh' : 'menu.ulodLow'); $('pULodSt').classList.toggle('on', ulodMode !== '0'); applyLod(); }
const WSTYLE_KEY = 'gridmarch.waterStyle';   // 1 平滑 2 卡通（默认 2；1.33 以前存过的 0 = 经典已退役，按 2 处理）
let wstyle = 2; try { const v = localStorage.getItem(WSTYLE_KEY); if (v === '1' || v === '2') wstyle = +v; } catch (e) {}
function wstyleRender() { $('pWStyleSt').textContent = tr(wstyle === 1 ? 'menu.wsSmooth' : 'menu.wsCel'); $('pWStyleSt').classList.toggle('on', true); world.setWaterStyle(wstyle); mark(); }
function idleRender() { $('pIdleSt').textContent = tr(idleOn ? 'menu.on' : 'menu.off'); $('pIdleSt').classList.toggle('on', idleOn); world.setIdle(idleOn); mark(); }
idleRender();
const CLOUD_KEY = 'gridmarch.cloud';   // 1.46 云影天气三档：'0' 关 / '1' 自然（默认）/ '2' 测试；和「待机动画」无关
let cloudMode = 'natural'; try { const v = localStorage.getItem(CLOUD_KEY); cloudMode = v === '0' ? 'off' : v === '2' ? 'test' : 'natural'; } catch (e) {}
{ const qw = /[?&]weather=(\w+)/.exec(location.search); if (qw) cloudMode = qw[1] === 'test' ? 'test' : qw[1] === 'off' ? 'off' : 'natural'; else if (/[?&]idle=0\b/.test(location.search)) cloudMode = 'off'; }   // URL 强制：&weather=test|off|clear|few|broken|overcast；没带 weather 的旧冒烟（带 &idle=0）关云影，免得画面一直重画   // 冒烟测试用：旧测试都带 &idle=0，不希望云影让画面一直重画（要测云影就带 &weather=...）
const cloudCode = {off: '0', natural: '1', test: '2'}, cloudLabel = {off: 'menu.off', natural: 'menu.cloudNat', test: 'menu.cloudTest'};
function cloudRender() { $('pCloudSt').textContent = tr(cloudLabel[cloudMode]); $('pCloudSt').classList.toggle('on', cloudMode !== 'off'); world.setCloud(cloudMode); mark(); }
cloudRender();
const FX_KEY = 'gridmarch.fx';   // 1.52 光影增强，默认开
let fxOn = true; try { fxOn = localStorage.getItem(FX_KEY) !== '0'; } catch (e) {}
if (/[?&]fx=0\b/.test(location.search)) fxOn = false;
function fxRender() { $('pFxSt').textContent = tr(fxOn ? 'menu.on' : 'menu.off'); $('pFxSt').classList.toggle('on', fxOn); world.setFx(fxOn); mark(); }
let glintStar = false; try { glintStar = localStorage.getItem('gridmarch.glint') === 'star'; } catch (e) {}
function glintRender() { $('pGlintSt').textContent = tr(glintStar ? 'menu.glintStar' : 'menu.glintShard'); world.setGlint(glintStar); mark(); }
fxRender(); glintRender();
// 1.80 雨雪画面跟着规则走：今天的天气（引擎算的）= rain / snow 就画，晴天不画；画质里的「雨雪画面特效」只管画不画（规则照算）。网址 &precip=rain|snow|off 仍可强制画面（调试 / 旧冒烟）
let precipFxOn = true; try { precipFxOn = localStorage.getItem('gridmarch.precipFx') !== '0'; } catch (e) {}
let precipForce = null; { const q = /[?&]precip=(rain|snow|off)/.exec(location.search); if (q) precipForce = q[1]; }
let precipMode = 'off', lastPrecip = 0;
const WX_MODE = {clear: 'off', rain: 'rain', snow: 'snow'};
function precipRender() { $('pPrecipSt').textContent = tr(precipFxOn ? 'menu.on' : 'menu.off'); $('pPrecipSt').classList.toggle('on', precipFxOn); precipSync(); }
function precipSync() { const m = precipForce || (precipFxOn ? WX_MODE[weatherOf(game)] : 'off'); precipMode = m; world.setPrecip(m); mark(); }
function fuelRender() { $('pFuelSt').textContent = tr(fuelOn ? 'menu.on' : 'menu.off'); $('pFuelSt').classList.toggle('on', fuelOn); }
function weatherRender() { $('pWeatherSt').textContent = tr(weatherOn ? 'menu.on' : 'menu.off'); $('pWeatherSt').classList.toggle('on', weatherOn); }
precipRender(); weatherRender(); fuelRender();
function cloudText() { const w = world.cloudInfo(); return w.mode === 'off' ? tr('menu.off') : w.mode === 'test' ? tr('cloud.k.test') : tr('cloud.k.' + w.kind) + ' · ' + Math.round(w.cov * 100) + '%'; }
wstyleRender();
ulodRender();
// 血量角标左移（0.75；0.76 改成 0 / 25 / 40 / 50%，默认 40%——再大就贴到脚上了）：轮换，存 localStorage gridmarch.hpTuck；视距超过 9 格时角标按 视距/9 放大，屏幕上保持 9 格时的大小
const TUCK_KEY = 'gridmarch.hpTuck', TUCKS = [0, 25, 40, 50];
let tuckPct = 40; try { const v = +localStorage.getItem(TUCK_KEY); if (TUCKS.includes(v) && localStorage.getItem(TUCK_KEY) !== null) tuckPct = v; } catch (e) {}
const tuckRender = () => { $('pTuckSt').textContent = tuckPct + '%'; world.setHpView({tuck: tuckPct / 100}); mark(); };
tuckRender();
// 2.18 棋盘边缘：新版（干净切割）/ 旧版（地质切面），方便真机对比
// 2.21 移动中阴影：默认「简易」（移动单位暂时不投影、脚下换柔和影子，整张阴影贴图不重画）；「实时」= 每帧重画（旧做法，对比用）
let mShadow = 'blob'; try { if (localStorage.getItem('gridmarch.mshadow2') === 'every') mShadow = 'every'; } catch (e) {}
const mShadowRender = () => { $('pMShadowSt').textContent = tr('menu.mshadow.' + mShadow); };
mShadowRender();
const blob = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d');
  // 径向渐变做虚边（iOS Safari 不支持 canvas 的 filter 模糊，2.21 因此画成了实边方块）
  const rg = g.createRadialGradient(32, 32, 0, 32, 32, 32); rg.addColorStop(0, '#fff'); rg.addColorStop(.35, '#d0d0d0'); rg.addColorStop(.7, '#555'); rg.addColorStop(1, '#000');
  g.fillStyle = '#000'; g.fillRect(0, 0, 64, 64); g.fillStyle = rg; g.fillRect(0, 0, 64, 64);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({color: 0x0d1a10, alphaMap: new THREE.CanvasTexture(c), transparent: true, opacity: .42, depthWrite: false}));
  m.visible = false; m.renderOrder = 1; return m;
})();
let frozen = null, wasMoving = false;
function freezeShadow(unit) {
  const list = []; unit.model.traverse(o => { if (o.isMesh && o.castShadow) { o.castShadow = false; list.push(o); } });
  frozen = {model: unit.model, list}; shadowNeed = true;
  if (!blob.parent) world.scene.add(blob);
  blob.visible = true;
}
function thawShadow() { if (!frozen) return; for (const o of frozen.list) o.castShadow = true; frozen = null; blob.visible = false; shadowNeed = true; }
function placeBlob(u) {   // 尺寸跟着占地，朝背光方向稍微偏一点
  const k = u.baseScale;
  blob.position.set(u.x + .1, u.baseY + .035, u.z - .1); blob.rotation.y = u.yaw;
  const foot = !!u.actors;   // 步兵影子小一些、淡一些；车辆的大部分被车身盖住
  blob.material.opacity = foot ? .4 : .5;
  blob.scale.set(Math.max(.6, u.msz.x * k * (foot ? 1.05 : 1.5)), 1, Math.max(.6, u.msz.z * k * (foot ? 1.05 : 1.45)));
}
const sfxRender = () => { $('pSfxSt').textContent = tr(sfx.enabled ? 'menu.on' : 'menu.off'); $('pSfxSt').classList.toggle('on', sfx.enabled); }; sfxRender();
function setPage(name) { $('pMain').hidden = name !== 'main'; $('pQual').hidden = name !== 'quality'; $('pCmd').hidden = name !== 'cmd'; $('pTitle').textContent = tr({main: 'menu.pause', quality: 'menu.quality', cmd: 'menu.command'}[name]); $('pInfo').hidden = name !== 'main'; pause.querySelectorAll('.item').forEach(b => b.classList.remove('is-sel')); }
fpsRender();
$('bMenu').onclick = () => { setPage('main'); pause.hidden = false; };
pause.addEventListener('pointerdown', e => { const b = e.target.closest('.item'); if (b) pause.querySelectorAll('.item').forEach(x => x.classList.toggle('is-sel', x === b)); });   // 按下变金色，同主页
pause.addEventListener('click', e => {
  if (e.target === pause) { pause.hidden = true; return; }   // 点面板外 = 继续
  const b = e.target.closest('.item'); if (!b) return;
  const a = b.dataset.act;
  if (a === 'resume') pause.hidden = true;
  else if (a === 'quality') setPage('quality');
  else if (a === 'cmd') setPage('cmd');
  else if (a === 'back') setPage('main');
  else if ((a === 'disband' || a === 'surrender') && aiTurn()) toast(tr('toast.aiTurn'));
  else if (a === 'disband') { pause.hidden = true; startDisband(); }
  else if (a === 'surrender') { pause.hidden = true; askConfirm(tr('confirm.surrender.title'), tr('confirm.surrender.body'), tr('confirm.surrender.ok'), () => { clearSave(); unmountBattle(); if (opts.onExit) opts.onExit(); }); }
  else if (a === 'ulod') { ulodMode = ulodMode === 'auto' ? '0' : ulodMode === '0' ? 'low' : 'auto'; try { localStorage.setItem(ULOD_KEY, ulodMode); } catch (e) {} ulodRender(); }
  else if (a === 'wstyle') { wstyle = wstyle === 1 ? 2 : 1; try { localStorage.setItem(WSTYLE_KEY, String(wstyle)); } catch (e) {} wstyleRender(); }
  else if (a === 'cloud') { cloudMode = cloudMode === 'natural' ? 'test' : cloudMode === 'test' ? 'off' : 'natural'; try { localStorage.setItem(CLOUD_KEY, cloudCode[cloudMode]); } catch (e) {} cloudRender(); }   // 自然 → 测试 → 关 → 自然
  else if (a === 'precip') { precipFxOn = !precipFxOn; try { localStorage.setItem('gridmarch.precipFx', precipFxOn ? '1' : '0'); } catch (e) {} precipRender(); }
  else if (a === 'fuel') { fuelOn = !fuelOn; try { localStorage.setItem('gridmarch.fuel', fuelOn ? '1' : '0'); } catch (e) {} fuelRender(); toast(tr('toast.fuelNext')); }
  else if (a === 'weather') { weatherOn = !weatherOn; try { localStorage.setItem('gridmarch.weather', weatherOn ? '1' : '0'); } catch (e) {} weatherRender(); toast(tr('toast.weatherNext')); }
  else if (a === 'glint') { glintStar = !glintStar; try { localStorage.setItem('gridmarch.glint', glintStar ? 'star' : 'shard'); } catch (e) {} glintRender(); }
  else if (a === 'fx') { fxOn = !fxOn; try { localStorage.setItem(FX_KEY, fxOn ? '1' : '0'); } catch (e) {} fxRender(); }
  else if (a === 'idle') { idleOn = !idleOn; try { localStorage.setItem(IDLE_KEY, idleOn ? '1' : '0'); } catch (e) {} idleRender(); }
  else if (a === 'canim') { combatOn = !combatOn; try { localStorage.setItem(CANIM_KEY, combatOn ? '1' : '0'); } catch (e) {} canimRender(); }
  else if (a === 'mshadow') { mShadow = mShadow === 'blob' ? 'every' : 'blob'; try { localStorage.setItem('gridmarch.mshadow2', mShadow); } catch (e) {} mShadowRender(); }
  else if (a === 'hptuck') { tuckPct = TUCKS[(TUCKS.indexOf(tuckPct) + 1) % TUCKS.length]; try { localStorage.setItem(TUCK_KEY, String(tuckPct)); } catch (e) {} tuckRender(); }
  else if (a === 'fps') { fpsOn = !fpsOn; try { localStorage.setItem(FPS_KEY, fpsOn ? '1' : '0'); } catch (e) {} fpsChain = false; fpsRender(); }
  else if (a === 'sfx') { sfx.setEnabled(!sfx.enabled); sfxRender(); }   // 0.94 界面音效开关（同主页设置里的「音效」）
  else if (a === 'side') stage.toggleSide();
  else if (a === 'reroll') { pause.hidden = true; askConfirm(tr('confirm.reroll.title'), tr('confirm.reroll.body'), tr('confirm.reroll.ok'), () => { dropSave(); mountBattle(host, stage, {...opts, army, resume: null, loading: null, seed: 1 + Math.floor(Math.random() * 999999)}); }); }   // 换图：原地重建（不刷新页面、不产生历史记录）
  else if (a === 'home') saveAndHome();
});

// ── 触控：单指平移，双指缩放（松手吸附最近一档），轻点选格 ──
// clientX/Y 是物理屏幕坐标：舞台被旋转时要先用 stage.toLogical 换成舞台坐标，位移、间距都从换算后的坐标算
const P = e => stage.toLogical(e.clientX, e.clientY);
const pts = new Map(); let prevD = 0, tap = null, pinched = false;
// 长按（0.60）：单指按住约 0.45 秒、手指没动（< 8px）→ 选中这一格并打开详细面板；触发后这次触摸不再平移 / 不算点按，抬手时也不会再点一次
const LONG_MS = 450; let lpT = 0, lpFired = false;
const lpClear = () => { clearTimeout(lpT); lpT = 0; };
cv.onpointerdown = e => {
  const p = P(e); pts.set(e.pointerId, [p.x, p.y]); cv.setPointerCapture(e.pointerId); prevD = 0; tap = pts.size === 1 ? {x: p.x, y: p.y, t: performance.now(), moved: 0} : null;
  lpClear(); lpFired = false;
  if (tap) lpT = setTimeout(() => { lpT = 0; if (!alive || !tap || tap.moved >= 8 || pts.size !== 1) return; lpFired = true; tap = null; handleLong(p.x, p.y); }, LONG_MS);
};
cv.onpointermove = e => {
  if (!pts.has(e.pointerId)) return;
  const p = P(e), old = pts.get(e.pointerId); pts.set(e.pointerId, [p.x, p.y]);
  if (lpFired) return;   // 长按已经打开了详细面板：手指还按着时的移动不再拖动战场
  if (tap) { tap.moved = Math.max(tap.moved, Math.hypot(p.x - tap.x, p.y - tap.y)); if (pts.size > 1) tap = null; }
  if (!tap) lpClear(); else if (tap.moved >= 8) lpClear();
  if (pts.size === 2) {
    const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    pinched = true; if (prevD) cam.zoomBy(prevD / d); prevD = d; hud(); mark();
  } else { cam.pan(p.x - old[0], p.y - old[1], stage.w); cycleHome = null; nextFocus = 0; mark(); }   // 手动拖动镜头 = 轮流重新开始（旧的「回到原位」作废）   // 位移 < 8px 且很快抬手算点按（见 endPointer）
};
const endPointer = (e, allowTap) => {
  lpClear(); const t = tap; pts.delete(e.pointerId); prevD = 0; tap = null;
  if (lpFired) { if (!pts.size) lpFired = false; return; }   // 长按触发过：这次抬手不算点按
  if (pinched && pts.size < 2) { pinched = false; cam.snap(); mark(); }
  if (allowTap && t && t.moved < 8 && performance.now() - t.t < 500) { const p = P(e); handleTap(p.x, p.y); }
};
cv.onpointerup = e => endPointer(e, true);
cv.onpointercancel = e => endPointer(e, false);
cv.onwheel = e => { e.preventDefault(); cam.zoomBy(Math.exp(e.deltaY * .001)); hud(); mark(); clearTimeout(wheelTimer); wheelTimer = setTimeout(() => { if (alive) { cam.snap(); mark(); } }, 180); };
stage.onChange(resize);   // 舞台尺寸 / 旋转变化时重设画布和相机宽高比
// 「换边」按钮：只在舞台被旋转时出现；画面上下颠倒了就点一下（选择会记住）
const syncSide = () => { $('mSideLi').hidden = !stage.rot; };
stage.onChange(syncSide); syncSide();
onLongPress($('bSide'), () => stageDebug(stage));   // 长按「换边」0.8 秒：现场诊断（排查竖屏黑边用）

// ── 主循环（按需渲染：没有动画 / 没有操作时不出帧）──
let lastT = performance.now();
function loop(now) {
  if (!alive) return;
  raf = requestAnimationFrame(loop);
  const gap = now - lastT; lastT = now; jankCheck(gap);
  // 2.21 步子对齐刷新节奏：时间戳抖几毫秒时按整帧算，移动距离才均匀（真掉帧 / 高刷屏的间隔照实用）
  const beats = Math.round(gap / (1000 / 60)), dt = Math.min(.05, (beats >= 1 && Math.abs(gap - beats * 1000 / 60) < 5 ? beats * 1000 / 60 : gap) / 1000);
  let camChanged = cam.update(dt);
  if (camChanged) applyLod();   // 1.35 缩放变了才重新选步兵细节等级
  if (!orbitOn) orbitAcc = 0; else if (!cam.rot && !cam.glide && (orbitAcc += dt) > .033) { cam.yaw += orbitAcc * .1; orbitAcc = 0; camChanged = true; }   // 0.91：约 30 帧 / 秒、每秒转 ~6°
  if (camChanged) { applyView(); hud(); barPlace(); dirty = true; shadowNeed = true; rs.cam++; }
  const mover = world.units.find(u => u.path), t2 = performance.now();
  const mx = mover ? mover.x : 0, mz = mover ? mover.z : 0, last = !!mover && (mover.path.length - 1) * 2 - mover.dist <= 2;
  if (frozen && (!mover || frozen.model !== mover.model)) thawShadow();
  if (mover && mShadow === 'blob' && !frozen) freezeShadow(mover);
  const up = world.update(dt, cam.camA); for (let i = spd(); i > 1; i--) if (world.update(dt, cam.camA).moving) up.moving = true; const updMs = performance.now() - t2; let renMs = 0; if (up.moving) { dirty = true; rs.move++; if (mShadow === 'every') shadowNeed = true; }
  else if (wasMoving) { dirty = true; shadowNeed = true; }   // 附楼 / 树滑完：阴影补画一次
  wasMoving = up.moving;
  if (frozen && mover) placeBlob(mover);
  if (frozen && !frozen.model.parent) thawShadow();
  if (mover && !mover.path) { thawShadow(); shadowNeed = true; }
  let cursorOnly = false;
  if (cursor.update(now / 1000) && now - lastCur > 30) { cursorOnly = !dirty; dirty = true; lastCur = now; rs.cursor++; }   // 光圈有动画：显示时约 30 帧/秒重画，没有光圈时仍然按需渲染
  if (idleOn && now - lastIdle > 66 && !document.hidden && !world.busy() && !document.querySelector('#battle .pmask:not([hidden])')) { world.animate(now / 1000); lastIdle = now; cursorOnly = cursorOnly || !dirty; dirty = true; rs.idle++; if (world.units.length && now - lastShadowIdle > 190) { shadowNeed = true; lastShadowIdle = now; } }   // 1.26 待机动画：约 15 帧/秒（不计入帧率）   // 待机动画是单位的小动作：影子每秒只跟着更新约 5 次
  if (idleOn && now - lastFlow > 30 && !document.hidden && !document.querySelector('#battle .pmask:not([hidden])') && world.flowTick(now / 1000)) { cursorOnly = cursorOnly || !dirty; dirty = true; lastFlow = now; rs.flow++; }   // 1.30 河流流动：河在镜头里时约 30 帧/秒（同光圈，不计入帧率；跟「待机动画」开关）
  if (idleOn && now - lastWater > 48 && !document.hidden && !document.querySelector('#battle .pmask:not([hidden])') && world.waterTick(now / 1000)) { cursorOnly = cursorOnly || !dirty; dirty = true; lastWater = now; rs.water++; }   // 1.31 海 / 浅滩 / 断崖水面动画：水在镜头里约 20 帧/秒（同光圈，不计入帧率；跟「待机动画」开关）
  if (idleOn && now - lastSwamp > 40 && !document.hidden && !document.querySelector('#battle .pmask:not([hidden])') && world.swampTick(now / 1000)) { cursorOnly = cursorOnly || !dirty; dirty = true; lastSwamp = now; }   // 1.56 沼泽冒泡
  if (cloudMode !== 'off' && precipMode === 'off' && now - lastCloud > 33 && !document.hidden && !document.querySelector('#battle .pmask:not([hidden])') && world.cloudTick(now / 1000)) { cursorOnly = cursorOnly || !dirty; dirty = true; lastCloud = now; rs.cloud++; }   // 1.45 云影 / 1.48 光束：约 30 帧/秒（1.45~1.47 是 9 帧/秒，云影一格一格跳像幻灯片；只重画主画面，不重画阴影；和「待机动画」无关）
  if (precipMode !== 'off' && now - lastPrecip > 30 && !document.hidden && !document.querySelector('#battle .pmask:not([hidden])') && world.precipTick(now / 1000)) { cursorOnly = cursorOnly || !dirty; dirty = true; lastPrecip = now; }   // 1.62 雨雪
  if (world.pulseRange(now / 1000) && now - lastPul > 30) { cursorOnly = cursorOnly || !dirty; dirty = true; lastPul = now; rs.pulse++; }   // 蓝格呼吸：有蓝格时约 30 帧/秒（同光圈，不计入帧率）
  { const busy = ars.isOpen || detail.isOpen || intel.isOpen || !$('pause').hidden; if (wasBusy && !busy) hud(); wasBusy = busy; }   // 兵工厂 / 详细面板 / 暂停菜单刚关上：补查一次「是不是无事可做」
  if (ars.isOpen) { dirty = true; shadowNeed = true; }   // 兵工厂转台每帧都要重画（先画战场，再把转台画进右侧留空区）
  if (detail.needsFrame()) { dirty = true; shadowNeed = true; }   // 详细面板的展示窗：刚打开 / 拖动后画几帧，静止时不出帧
  if (dirty) {
    dirty = false; cam.place(); if (world.fitShadow((cam.cam.right - cam.cam.left) / 2, (cam.cam.top - cam.cam.bottom) / 2, CAMERA.PITCH)) shadowNeed = true; world.sunFollow(cam.target.x, cam.target.z); world.cull(cam.cam); world.beforeRender();
    { const sig = cam.target.x.toFixed(3) + ',' + cam.target.z.toFixed(3) + ',' + cam.cells.toFixed(3) + ',' + cam.camA.toFixed(4); if (sig !== lastCamSig) { lastCamSig = sig; shadowNeed = true; } }   // 镜头位置 / 视距 / 朝向变了就重画阴影（不依赖各条输入路径都记得调 mark）
    if (shadowNeed) { renderer.shadowMap.needsUpdate = true; shadowNeed = false; pm.shU++; }
    { const t1 = performance.now(); pm.shTri = 0; pm.shCalls = 0; world.cloudBegin(cam.cam, cam.cells); world.precipBegin(cam.cam, renderer); renderer.render(world.scene, cam.cam); world.precipEnd(); world.cloudEnd(); renMs = performance.now() - t1; pm.cpu += renMs; pm.renders++; pm.tri = renderer.info.render.triangles; pm.calls = renderer.info.render.calls; pm.shT = pm.shTri; pm.shC = pm.shCalls; if (pm.shT) pm.shLast = pm.shT; } frames++;   // 1.36 仪表盘：量这一遍 render 的 CPU 耗时、GPU 三角形和绘制调用（紧跟着读，后面兵工厂 / 详细面板的预览会再 render）
    barPlace(); if (fcEls.length) fcPlace();   // 0.68：浮条每次出帧都跟着单位走（拖镜头时 cam.update 不一定报变化）；0.73：伤害预估同理
if (mover) {
      const id = mover.spec.id, fresh = jank.id !== id || jank.tail !== 6; jank.id = id; jank.tail = 6;
      jank.prev = {who: tr('unit.' + JANK_KIND[mover.spec.k === 'tank' || mover.spec.type === 'mlrs' ? mover.spec.type : mover.spec.k]), upd: updMs, ren: renMs, step: Math.hypot(mover.x - mx, mover.z - mz), last, arrive: !mover.path, fresh, sh: tr('menu.mshadow.' + mShadow)};
      if (!mover.path) jank.id = null;
    } else if (jank.tail > 0 && jank.trace.length) { jank.tail--; jank.prev = {who: jank.trace[0].who, upd: updMs, ren: renMs, step: 0, tail: true}; }
        if (cursorOnly) fpsChain = false; else { if (fpsChain) { fpsSum += now - fpsPrev; fpsN++; } fpsPrev = now; fpsChain = true; }   // 0.66 帧率采样：连续两个 rAF 都出帧才算一个样本（再慢也算，不会漏掉卡顿）
    renderer.shadowMap.autoUpdate = true;   // 兵工厂转台 / 详细面板的展示窗有自己的场景和光，每次渲染都要自己更新阴影
    if (ars.isOpen) ars.renderPreview(dt);
    if (detail.isOpen) detail.renderPreview();
    renderer.shadowMap.autoUpdate = false;   // 战场画完后，把详细面板的展示窗（同一个场景换近景相机）画进各自的矩形
  } else fpsChain = false;
  fpsTick(now);
  if (now - t0 > 1000) { fps = frames * 1000 / (now - t0); frames = 0; t0 = now; if (debug) hud(); }
}
if (resumed) {   // 0.99 继续存档：单位的行动 / 血量 / 占领标记按引擎状态补上，镜头回到存档时的位置
  syncActed(); syncCaps();
  if (resume.cam) { cam.target.x = resume.cam.x; cam.target.z = resume.cam.z; if (typeof resume.cam.yaw === 'number') cam.yaw = resume.cam.yaw; }
}
if (resumeBad) { try { localStorage.removeItem(SAVE_KEY); } catch (e) {} setTimeout(() => toast(tr('toast.resumeBad')), 600); }
resize(); applyView(); hud(); raf = requestAnimationFrame(loop);
saveBuildMs(performance.now() - buildT0);   // 记下这次生成花了多久，下次进度条按它缓动
requestAnimationFrame(() => requestAnimationFrame(() => ld.done()));   // 第一帧画出来之后补满进度条并淡出
host.addEventListener('pointerdown', e => { if (orbitOn && result.minimized && !e.target.closest('.res-tag')) orbitOn = false; }, true);   // 0.91：看战场时一碰棋盘就停下绕场
window.battle = {perf: () => ({...pm}), precipMode: () => precipMode, renderer, pick: id => { const u = game.units.find(o => o.id === id); if (u) pickUnit(u); }, camMem, saveGame, gid, resumed, intel, result, world, cam, preset, THREE, game, describe, detail, ars, produce: (type, x, y) => produceHere(type, toWorld([x, y])), hud, mark, toWorld, toEngine, toast, state: () => ({sel: sel && sel.id, acting: acting && acting.id, targeting: !!targeting, unloading: !!unloading, picked}), syncActed, engage, alerts, pickUnit, startMove, testAttack: (aid, tid) => { acting = game.units.find(o => o.id === aid); doAttack(game.units.find(o => o.id === tid)); }};   // describe：旧的单行说明文字，0.55 起不再显示，留作调试   // 调试：控制台可直接读取

// ── 拆除：退出 / 换图时调用。停循环、摘监听、释放显存（世界、渲染器、WebGL 上下文），主页和下一局才不会越用越卡 ──
function destroy() {
  if (!alive) return; alive = false;
  ars.dispose(); detail.dispose(); intel.dispose(); result.dispose(); clearTimeout(intelLp); clearTimeout(resT);
  clearInterval(aiTimer); cancelAnimationFrame(raf); clearTimeout(wheelTimer); clearTimeout(zoomT); clearTimeout(bannerT); clearTimeout(lpT); clearTimeout(cellsSaveT); clearTimeout(toastT); econTok++; econTimers.forEach(clearTimeout);
  removeEventListener('error', onErr); removeEventListener('unhandledrejection', onRej);
  stage.offChange(resize); stage.offChange(syncSide);
  if (stage.dbg) stage.dbg.close();
  if (world) {
    const seen = new Set();
    world.scene.traverse(o => {
      if (o.isLight && o.shadow && o.shadow.map) o.shadow.map.dispose();
      if (o.isInstancedMesh) o.dispose();
      if (o.geometry) o.geometry.dispose();
      for (const m of [].concat(o.material || [])) {
        if (!m || seen.has(m)) continue; seen.add(m);
        for (const k in m) { const v = m[k]; if (v && v.isTexture) v.dispose(); }
        m.dispose();
      }
    });
  }
  if (renderer) { renderer.dispose(); if (renderer.forceContextLoss) renderer.forceContextLoss(); renderer.domElement.remove(); }
  host.innerHTML = '';
  if (window.battle && window.battle.world === world) delete window.battle;
}
return handle;
}
