// 1.72 新步兵（Blender 蒙皮模型）的战场 actor：接口和 infantry-actors.js 里旧的实例批步兵一致
// （root / unit / key / released / mode / phase / clip / setMode / advance / shoot / update），world.js 基本不用区分。
// 区别：新步兵是带骨骼的普通网格（不能合批），每个单位自己一套骨骼；贴图是 4 张阵营调色板；动画来自 infantry_anims.glb。
//   - 三档细节（LOD0/1/2）三个蒙皮网格共用一套骨骼，按细节档切显示；步枪两档同理。
//   - 变灰（已行动）：第一次变灰时给这个单位复制一份材质并打灰度补丁（art/gray.js），之后只改 uniform。
//   - 1.81 反坦克兵（kind 'at'）也在这里：同一套骨架 / 贴图，身体换 at_infantry_lod*，右手火箭筒（weapon_launcher_lod*）、背后步枪；动画来自 at_infantry_anims.glb（at_* 片段）。
//     手里的武器是持续状态（1.83）：最近一次战斗用副武器（打步兵 / 弹尽）= 火箭筒背到身后、步枪在右手，之后的瞄准 / 开火 / 稍息都保持持枪，直接复用步兵的 idle_aim / fire_stand / idle_stand（26 根主骨一致）；开始移动（走 / 跑）或阵亡才换回火箭筒。
import * as THREE from 'three';
import {loadGlb, instantiate, loadTexture} from './glb-lite.js';
import {InfantryAnimator, CLIPS, pickDeath} from './infantry-anim.js';
import {patchGray, setMatGray} from '../../art/gray.js';

const BASE = new URL('../../../assets/infantry/', import.meta.url).href;
const TEAM_TEX = {blue: 'arctic', red: 'crimson', green: 'jungle', yellow: 'desert'};
// 尺度（素材 v1.5 起统一）：Blender 1 单位 = 游戏 1 个世界单位，步兵 1.8 高。
// 但战场里每个单位的 holder 都带一层 0.4275 的缩放（旧模型步兵 4.21 高 × 0.4275 = 1.8），新模型要先乘 1/0.4275 = 4.21/1.8 抵消它，量出来才是 1.8；
// 战棋比例模式（holder 再 ×1.3）下自然是 2.34。以后所有新模型（坦克等）都按这个口径做、都用这个常数。
const GLB_SCALE = 4.21 / 1.8;
// 供 world.js 换算脚步节奏：world 用「片段速度 × holder 缩放」当原速，这里的速度是 holder 局部单位，所以 = 素材速度 × GLB_SCALE。
// 素材速度（v1.5，1.8 高尺度）：战术步 ≈ 0.87，冲刺 ≈ 4.14（游戏里步兵奔跑 5.4 世界单位/秒 → 倍率约 1.3）
const CLIP_INFO = {walk: {duration: 1.1333, speed: 0.87 * GLB_SCALE}, run: {duration: 0.5, speed: 4.14 * GLB_SCALE}};
const DEATH_RATE = 1.8, DEATH_HOLD = .3;   // 阵亡加速 1.8 倍（原片 2.8–3.8 秒 → 约 1.6–2.1 秒）；倒地后停 0.3 秒再由 world 缩小消失

let T = null, TA = null, loading = null, enabled = true;   // T = 步兵素材，TA = 反坦克兵素材（1.81；加载失败只影响反坦克兵，仍用旧模型）
export const glbInfantryReady = () => !!T && enabled;
export const glbATReady = () => !!TA && enabled;
export const setGlbInfantryEnabled = on => { enabled = !!on; };
export const glbInfantryLoaded = () => !!T;

export function preloadGlbInfantry() {
  if (T) return Promise.resolve(true);
  if (loading) return loading;
  loading = (async () => {
    try {
      const [l0, l1, l2, an, r0, r1, r2] = await Promise.all(['infantry_lod0', 'infantry_lod1', 'infantry_lod2', 'infantry_anims', 'weapon_rifle_lod0', 'weapon_rifle_lod1', 'weapon_rifle_lod2'].map(n => loadGlb(BASE + n + '.glb')));
      const tex = {}; await Promise.all(Object.entries(TEAM_TEX).map(async ([k, v]) => { tex[k] = await loadTexture(BASE + 'tex_hybrid_' + v + '.png'); }));
      const teamMat = {};
      for (const k of Object.keys(TEAM_TEX)) { const m = l0.materials[0].clone(); m.map = tex[k]; m.userData.noSnow = true; m.needsUpdate = true; teamMat[k] = m; }
      const firstSkinned = a => { let r = null; a.scene.traverse(o => { if (!r && o.isSkinnedMesh) r = o; }); return r; };
      const sm = [l0, l1, l2].map(firstSkinned), geoms = sm.map(m => m.geometry);
      for (const g of geoms) g.computeBoundingBox();
      const bb = geoms[0].boundingBox, size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
      // 枪口位置（挂点局部坐标）：步枪最长的一条轴上、离挂点原点更远的那一头
      const rg = (() => { let g = null; r0.scene.traverse(o => { if (!g && o.isMesh) g = o.geometry; }); return g; })(); rg.computeBoundingBox();
      const rb = rg.boundingBox, ax = ['x', 'y', 'z'].sort((a, b) => (rb.max[b] - rb.min[b]) - (rb.max[a] - rb.min[a]))[0];
      const muzzle = new THREE.Vector3(); muzzle[ax] = Math.abs(rb.max[ax]) > Math.abs(rb.min[ax]) ? rb.max[ax] : rb.min[ax];
      for (const o of ['x', 'y', 'z']) if (o !== ax) muzzle[o] = (rb.max[o] + rb.min[o]) / 2;
      T = {lods: [l0, l1, l2], geoms, tris: [l0, l1, l2].map(a => a.stats.tris), rifles: [r0, r1, r2], rifleTris: [r0.stats.tris, r1.stats.tris, r2.stats.tris], clips: an.clips, teamMat, size, ctr, muzzle};
      try { await loadAT(); } catch (e) { console.warn('反坦克兵素材加载失败，继续用旧模型：', e); TA = null; }   // 反坦克兵素材单独兜底：失败只让反坦克兵退回旧模型
      return true;
    } catch (e) { console.warn('新步兵素材加载失败，继续用旧模型：', e); T = null; return false; }
  })();
  return loading;
}

// 1.81 反坦克兵素材：身体 3 档 + 火箭筒 3 档 + 火箭弹；贴图 / 步枪复用步兵的；片段 = at_* + 步兵的 idle_aim / fire_stand（弹尽换枪站姿用）
async function loadAT() {
  const [l0, l1, l2, an, w0, w1, w2, rk] = await Promise.all(['at_infantry_lod0', 'at_infantry_lod1', 'at_infantry_lod2', 'at_infantry_anims', 'weapon_launcher_lod0', 'weapon_launcher_lod1', 'weapon_launcher_lod2', 'projectile_rocket'].map(n => loadGlb(BASE + n + '.glb')));
  const teamMat = {};
  for (const k of Object.keys(TEAM_TEX)) { const m = l0.materials[0].clone(); m.map = T.teamMat[k].map; m.userData.noSnow = true; m.needsUpdate = true; teamMat[k] = m; }   // 同一张 UV：直接用步兵的阵营贴图
  const firstSkinned = a => { let r = null; a.scene.traverse(o => { if (!r && o.isSkinnedMesh) r = o; }); return r; };
  const geoms = [l0, l1, l2].map(a => firstSkinned(a).geometry); for (const g of geoms) g.computeBoundingBox();
  const bb = geoms[0].boundingBox, size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
  const rocketTpl = (() => { let m = null; rk.scene.traverse(o => { if (!m && o.isMesh) m = o; }); return m; })();
  const clips = [...an.clips, ...T.clips.filter(c => ['idle_aim', 'fire_stand', 'idle_stand', 'idle_stand_alt'].includes(c.name))];
  TA = {lods: [l0, l1, l2], geoms, tris: [l0, l1, l2].map(a => a.stats.tris), launchers: [w0, w1, w2], launcherTris: [w0, w1, w2].map(a => a.stats.tris), rifles: T.rifles, rifleTris: T.rifleTris, clips, teamMat, size, ctr, rocket: {mesh: rocketTpl, mat: rk.materials[0]},
    muzzle: new THREE.Vector3(0, .1441, .5956), backblast: new THREE.Vector3(0, .1441, -.5737), rifleMuzzle: T.muzzle};
}
const AT_NAMES = {idle: 'at_idle', idleAlt: 'at_idle_alt', aim: 'at_aim_stand', walk: 'at_walk', jog: 'at_run', run: 'at_sprint', fire: 'at_fire_stand', fireCrouch: 'at_fire_crouch'};
const RIFLE_NAMES = {idle: 'idle_stand', idleAlt: 'idle_stand_alt', aim: 'idle_aim', fire: 'fire_stand'};   // 持枪时直接用步兵的片段
const AT_CLIP_INFO = {walk: {duration: 1.1, speed: .9 * GLB_SCALE}, run: {duration: .5, speed: 4.14 * GLB_SCALE}};   // 反坦克兵步态参考速度：素材 README 没给 1.8 尺度的数，按步兵同步幅估的【未验证】
// 持枪时火箭筒背在 WeaponSocket_Back 上的相对变换（素材补丁 v2.1，他在 Blender 里按动作逐个调过，< 0.005 mm）：稍息（idle_stand / idle_stand_alt）和战斗（idle_aim / fire_stand）各一组；quat = (x, y, z, w)
const BACK_LAUNCHER_OFFSETS = {
  idle: {pos: [0.05385, -0.03675, -0.02691], quat: [0.027645, -0.067057, -0.052484, 0.995984]},
  combat: {pos: [-0.00545, -0.10951, -0.02656], quat: [-0.076809, 0.016713, -0.064170, 0.994838]},
};
const STRAP_BLEND = .12;   // 稍息 ↔ 战斗换挂靠位置时，和动作交叉淡入同步用 0.12 秒平滑过渡（位置 lerp + 旋转 slerp），不跳
export const glbRocketMesh = () => { if (!TA) return null; const m = TA.rocket.mesh.clone(); m.material = TA.rocket.mat; m.frustumCulled = false; return m; };

const pool = {}, all = [];
let level = 0;
let flashMat = null;
function makeFlash() {   // 枪口火光：始终朝向镜头的加色光斑（Sprite）
  if (!flashMat) {
    const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,250,220,1)'); gr.addColorStop(.35, 'rgba(255,200,90,.85)'); gr.addColorStop(1, 'rgba(255,120,20,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    flashMat = new THREE.SpriteMaterial({map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false});
  }
  const s = new THREE.Sprite(flashMat); s.visible = false; s.scale.setScalar(.5); s.frustumCulled = false; return s;
}

export function createGlbInfantryActor(team, kind = 'inf') {
  const at = kind === 'at', d = at ? TA : T, key = (at ? 'glbat:' : 'glb:') + team, free = (pool[key] ||= []).pop();
  if (free) { free.released = false; free._reset(); applyLevel(free); return free; }
  const body = instantiate(d.lods[0]); let sm0 = null; body.traverse(o => { if (!sm0 && o.isSkinnedMesh) sm0 = o; });
  const meshes = [sm0];
  for (const lv of [1, 2]) { const m = new THREE.SkinnedMesh(d.geoms[lv], sm0.material); m.bind(sm0.skeleton, new THREE.Matrix4()); m.visible = false; sm0.parent.add(m); meshes.push(m); }
  const mat0 = d.teamMat[team] || d.teamMat.blue; for (const m of meshes) { m.material = mat0; m.frustumCulled = false; m.boundingBox = new THREE.Box3(); }   // 蒙皮网格的包围盒置空：它挂在旋转了 90° 的 Armature 下，按它算会把高度和进深搞混；量尺寸只认下面的 bounds 占位盒（= LOD0 绑定姿势的包围盒）
  const sock = body.getObjectByName('WeaponSocket_R') || body, sockB = at ? (body.getObjectByName('WeaponSocket_Back') || body) : null;
  const weaponOf = (g, i) => { const o = g.scene.clone(true); o.traverse(x => { if (x.isMesh) { x.material = g.materials[0]; x.frustumCulled = false; } }); o.visible = i === 0; return o; };
  const rifles = d.rifles.map(weaponOf), launchers = at ? d.launchers.map(weaponOf) : [];
  // 注意：WeaponSocket_Back 在 glb 里不是零位置（相对 Spine2 约 (0.21, -0.30, -0.09) + 一个旋转）。素材 README 说「换枪时复位成 0」是不对的——at_* 动作有它的轨道会驱动它，但持枪时播的是步兵动作（没有它的轨道），复位成 0 会把筒的原点挪到脊柱中心、整根穿过身体（1.83 真机发现）。所以这里记下它出厂的位置，只在需要时还原成出厂值，绝不置零
  const sockBRest = at ? {p: sockB.position.clone(), q: sockB.quaternion.clone()} : null;
  if (at) { for (const l of launchers) sock.add(l); for (const r of rifles) sockB.add(r); } else for (const r of rifles) sock.add(r);   // 反坦克兵：火箭筒在右手、步枪在背后（零偏移）
  const flash = makeFlash(); flash.position.copy(at ? d.muzzle : T.muzzle); sock.add(flash);
  let blast = null; if (at) { blast = makeFlash(); blast.position.copy(d.backblast); blast.scale.setScalar(.7); sock.add(blast); }   // 发射时筒尾的后喷火光
  const root = new THREE.Group(); root.name = 'InfantryGLB_proxy'; root.scale.setScalar(GLB_SCALE); root.add(body);
  const bounds = new THREE.Mesh(new THREE.BoxGeometry(d.size.x, d.size.y, d.size.z), new THREE.MeshBasicMaterial({visible: false})); bounds.visible = false; bounds.position.copy(d.ctr); root.add(bounds);
  const aopts = {deathRate: DEATH_RATE, holdTime: 99, sinkDepth: 0, ...(at ? {names: AT_NAMES, prefix: 'at_'} : {})};
  let own = null, grayK = 0;
  const unit = {visible: true, userData: {
    get gray() { return grayK; },
    set gray(v) {
      grayK = v; if (v > 0 && !own) { own = mat0.clone(); patchGray(own); for (const m of meshes) m.material = own; }
      if (own) setMatGray(own, v);
    },
  }};
  const applyStrap = () => { const n = actor._strapNow; if (!n) return; for (const l of launchers) { l.position.copy(n.pos); l.quaternion.copy(n.quat); } };
  const actor = {
    glb: true, kind, weapon: 'launcher', root, unit, key, released: false, mode: 'idle', phase: 0, dead: false, tris: 0,
    clip: name => (at ? AT_CLIP_INFO : CLIP_INFO)[name === 'walk' ? 'walk' : 'run'],
    _reset() {   // 复用：回到站立待机、满血状态
      actor.dead = false; actor.mode = 'idle'; actor._fire = null; actor._settle = 0; actor._t = undefined; flash.visible = false; if (blast) blast.visible = false; body.scale.set(1, 1, 1); body.position.y = 0; root.visible = true;
      actor.anim.mixer.stopAllAction(); actor.anim.mixer.uncacheRoot(body); actor.anim = new InfantryAnimator(body, d.clips, aopts); if (at) { actor.weapon = ''; actor.setWeapon('launcher'); blast.visible = false; }
      actor.anim.setState('idle', {fade: 0}); actor.anim.mixer.update(Math.random() * 6); unit.userData.gray = 0; unit.visible = true;
    },
    setMode(mode) {
      if (actor.dead) return;
      if (at && (mode === 'walk' || mode === 'run')) actor.setWeapon('launcher', true);   // 1.83 武器是持续状态：只有开始移动才换回火箭筒（瞄准 / 开火 / 稍息之间不变）
      actor.mode = mode; actor._fire = null; flash.visible = false; if (blast) blast.visible = false;
      const a = actor.anim;
      if (mode === 'kneel') { const act = a.play(a.names.fireCrouch, {fade: .2, loop: false}); act.time = .02; act.timeScale = 0; a.base = 'kneel'; a.state = 'kneel'; }
      else a.setState(mode === 'walk' ? 'walk' : mode === 'run' ? 'run' : mode === 'aim' ? 'aim' : 'idle', {rate: 1, fade: mode === 'walk' || mode === 'run' ? .15 : .22});
      if (at && actor.weapon === 'rifle') actor.setStrap(mode === 'idle' ? 'idle' : 'combat');   // 持枪：稍息 / 战斗两组挂靠位置，切换时 0.12 秒平滑
      actor._settle = .25;
    },
    // world 每帧调：移动中把播放倍率换成「世界速度 / 片段原速」；真正步进在 update 里
    advance(dt, rate = 1) { if ((actor.mode === 'walk' || actor.mode === 'run') && actor.anim.cur) actor.anim.cur.timeScale = rate; },
    // opts（反坦克兵）：rifle = 这次用步枪（打步兵 / 弹尽）——火箭筒背到身后、步枪换到右手；launch(枪口世界坐标) = 火箭筒开火第 3 帧（约 0.067 秒）调一次，战场在这里放出火箭弹
    shoot(shots = 1, delay = 0, opts = {}) {
      if (actor.dead) return;
      if (at) { const want = opts.rifle && actor.mode !== 'kneel' ? 'rifle' : 'launcher', changed = actor.weapon !== want; actor.setWeapon(want, true); if (changed) actor.mode = ''; }   // 换了武器要重播瞄准片段；之后保持这把，不自动换回
      if (actor.mode !== 'aim' && actor.mode !== 'kneel') actor.setMode('aim');
      actor._fire = {left: shots, wait: delay, t: 0, started: false, launch: opts.launch || null, lt: 0};
    },
    setWeapon(w, noApply = false) {   // 'launcher'（默认：筒在右手、枪在背后）| 'rifle'（枪在右手、筒斜背在背包上；片段换成步兵的 idle_aim / fire_stand / idle_stand*）。持续状态，换了之后若在待机 / 瞄准且没开火，立刻按新武器重播当前姿势
      if (!at || actor.weapon === w) return; actor.weapon = w; const rifle = w === 'rifle';
      for (const r of rifles) { (rifle ? sock : sockB).add(r); r.position.set(0, 0, 0); r.quaternion.identity(); }
      sockB.position.copy(sockBRest.p); sockB.quaternion.copy(sockBRest.q);   // 换枪时背挂点还原成出厂值（不是置零！at_death_right 之类动作可能留下残余旋转）
      for (const l of launchers) { (rifle ? sockB : sock).add(l); if (!rifle) { l.position.set(0, 0, 0); l.quaternion.identity(); } }
      if (!rifle) { actor._strapGroup = null; actor._strapK = 1; }   // 回到右手：清掉挂靠状态，下次持枪重新按姿势取组
      if (rifle) actor.setStrap(actor.mode === 'idle' ? 'idle' : 'combat', true);   // 刚换上枪：直接用当前姿势那一组；之后 setMode 切姿势时再平滑过渡
      flash.position.copy(rifle ? d.rifleMuzzle : d.muzzle); blast.visible = false;
      actor.anim.names = {...actor.anim.names, ...(rifle ? RIFLE_NAMES : {idle: AT_NAMES.idle, idleAlt: AT_NAMES.idleAlt, aim: AT_NAMES.aim, fire: AT_NAMES.fire})};
      if (!noApply && !actor._fire && !actor.dead && (actor.mode === 'idle' || actor.mode === 'aim')) { const m = actor.mode; actor.mode = ''; actor.setMode(m); }
    },
    // 持枪时火箭筒在背后的位置：按姿势选组（稍息 = idle，瞄准 / 开火 = combat）；instant = false 时 0.12 秒平滑过渡（和动作交叉淡入同步）
    setStrap(group, instant = false) {
      const t = BACK_LAUNCHER_OFFSETS[group]; if (!t || actor._strapGroup === group) return; actor._strapGroup = group;
      actor._strapTo = {pos: new THREE.Vector3(...t.pos), quat: new THREE.Quaternion(...t.quat)};
      if (instant || !actor._strapNow) { actor._strapNow = {pos: actor._strapTo.pos.clone(), quat: actor._strapTo.quat.clone()}; actor._strapK = 1; applyStrap(); }
      else { actor._strapFrom = {pos: actor._strapNow.pos.clone(), quat: actor._strapNow.quat.clone()}; actor._strapK = 0; }
    },
    stepStrap(dt) {
      if (actor._strapK === undefined || actor._strapK >= 1) return; actor._strapK = Math.min(1, actor._strapK + dt / STRAP_BLEND);
      const k = actor._strapK, f = actor._strapFrom, t = actor._strapTo; actor._strapNow.pos.lerpVectors(f.pos, t.pos, k); actor._strapNow.quat.slerpQuaternions(f.quat, t.quat, k); applyStrap();
    },
    muzzleWorld(out = new THREE.Vector3()) { root.updateWorldMatrix(true, true); return sock.localToWorld(out.copy(flash.position)); },
    // 每帧（移动 / 作战中）由 world.update 调；返回 true = 开火动画还在播（world 据此保持出帧、等攻击放完）
    update(dt) {
      actor.stepStrap(dt);
      const f = actor._fire; let busy = false;
      if (f) {
        busy = true;
        if (f.lt > 0 && (f.lt -= dt) <= 0 && f.launch) f.launch(actor.muzzleWorld());
        if (f.wait > 0) { f.wait -= dt; if (f.wait <= 0) startShot(f); }
        else { f.t -= dt; if (f.t <= 0) { if (--f.left > 0) startShot(f); else { actor._fire = null; const m = actor.mode; actor.mode = ''; actor.setMode(m); actor._settle = .25; } } }
      }
      if (flash.visible && (flash._t -= dt) <= 0) flash.visible = false;
      if (blast && blast.visible && (blast._t -= dt) <= 0) blast.visible = false;
      if (actor._settle > 0) actor._settle -= dt;
      if (busy || actor._settle > 0 || actor.dead || actor.mode === 'walk' || actor.mode === 'run') actor.anim.update(dt);
      return busy || actor._settle > 0;
    },
    // 待机动画（world.animate 约 15 帧/秒调）：站立 / 瞄准 / 蹲姿循环
    idleTick(t) {
      if (actor.dead || actor.mode === 'walk' || actor.mode === 'run') { actor._t = t; return false; }
      const dt = actor._t === undefined ? 0 : Math.min(.25, Math.max(0, t - actor._t)); actor._t = t; if (dt > 0) { actor.anim.update(dt); actor.stepStrap(dt); } return true;
    },
    // 阵亡：relDeg = 攻击者相对本单位朝向的方位（0 前，+90 右，±180 后），kind = 'normal' | 'blast' | 'head'；返回要等多久再开始缩小消失
    die(relDeg = 0, kind = 'normal') {
      if (actor.dead) return 0; actor._fire = null; flash.visible = false; if (blast) blast.visible = false;
      if (at) actor.setWeapon('launcher', true);   // 阵亡一律拿着火箭筒（素材说明：death 用 at_death_*，筒在右手）
      const d = actor.anim.die(relDeg, kind); actor.dead = true; actor.mode = 'dead';
      return d ? actor.anim.deathDur + DEATH_HOLD : 0;
    },
    setLod() { applyLevel(actor); },
    _meshes: meshes, _rifles: rifles,
  };
  function startShot(f) {
    const crouch = actor.mode === 'kneel', nm = actor.anim.names, name = crouch ? nm.fireCrouch : nm.fire, rate = crouch ? 1.5 : at && actor.weapon === 'launcher' ? 1 : 1.15, clip = actor.anim.clips.get(name);
    const act = actor.anim.play(name, {fade: .06, loop: false, rate}); act.time = 0; f.t = clip.duration / rate; f.started = true;
    flash.visible = true; flash._t = at && actor.weapon === 'launcher' ? .12 : .07; flash.scale.setScalar(at && actor.weapon === 'launcher' ? .8 + Math.random() * .2 : .42 + Math.random() * .22);
    if (f.launch && at && actor.weapon === 'launcher') { f.lt = .067 / rate; blast.visible = true; blast._t = .14; blast.scale.setScalar(.7 + Math.random() * .25); }   // 火箭弹第 3 帧出筒；筒尾同时喷一团后焰
  }
  actor.anim = new InfantryAnimator(body, d.clips, aopts);
  actor.anim.setState('idle', {fade: 0}); actor.anim.mixer.update(Math.random() * 6);
  actor._d = d; actor._launchers = launchers; actor._d = d;
  all.push(actor); applyLevel(actor); return actor;
}
function applyLevel(a) {
  const d = a._d;
  a._meshes.forEach((m, i) => { m.visible = i === level; });
  a._rifles.forEach((r, i) => { r.visible = i === level; });   // 步枪三档和身体三档一一对应（v1.4 起有 weapon_rifle_lod2）
  a._launchers.forEach((r, i) => { r.visible = i === level; });   // 1.81 火箭筒同理（反坦克兵才有）
  a.tris = d.tris[level] + d.rifleTris[level] + (d.launcherTris ? d.launcherTris[level] : 0);
}
// 游戏的细节档是 0..3（视距 <6 / 6~8 / 8~10 / ≥10 格）；新步兵只分 3 档：超过 8 格（含 9、11 视距、手动最低）一律 LOD2
export function setGlbLod(l) { level = Math.min(2, l); for (const a of all) applyLevel(a); }
export function releaseGlbActor(actor) {
  if (actor.released) return;
  actor.released = true; actor.root.removeFromParent(); actor.unit.visible = false; actor.unit.userData.gray = 0; (pool[actor.key] ||= []).push(actor);
}
export const glbTriCount = () => all.reduce((n, a) => n + (!a.released && a.root.visible ? a.tris : 0), 0);
export const glbPoolSizes = () => Object.fromEntries(Object.entries(pool).map(([k, v]) => [k, v.length]));

// 兵工厂转台 / 长按详细面板的特写：LOD0 + 步枪 LOD0，持枪稍息姿势的「静态」首帧（1.75：不再播动画，姿势在创建时摆好一次就定住，省 CPU 也避免转台上抖动）。
// 返回的 Group 带着占位包围盒，unit-models.js 会按 Box3 自己缩放、落地、居中；1.75 起包围盒按「摆好姿势之后」的真实顶点算，
// 水平中心取身体顶点的平均位置（不含步枪）——稍息的重心偏移、步枪前伸都不会再让转台绕着一个偏的点转。
export function createGlbInfantryPreview(team) {
  const body = instantiate(T.lods[0]); let sm = null; body.traverse(o => { if (!sm && o.isSkinnedMesh) sm = o; });
  sm.material = T.teamMat[team] || T.teamMat.blue; sm.frustumCulled = false; sm.boundingBox = new THREE.Box3();
  const sock = body.getObjectByName('WeaponSocket_R') || body, r = T.rifles[0].scene.clone(true);
  r.traverse(x => { if (x.isMesh) { x.material = T.rifles[0].materials[0]; x.frustumCulled = false; } }); sock.add(r);
  const root = new THREE.Group(); root.name = 'InfantryGLB_preview'; root.add(body);
  const anim = new InfantryAnimator(body, T.clips); anim.idleAlt = false; anim.setState('idle', {fade: 0, phase: 0}); anim.mixer.update(0);
  root.updateMatrixWorld(true); sm.skeleton.update();
  const bb = new THREE.Box3(), v = new THREE.Vector3(); let sx = 0, sz = 0, n = 0;
  for (let i = 0, c = sm.geometry.attributes.position.count; i < c; i++) { sm.getVertexPosition(i, v); v.applyMatrix4(sm.matrixWorld); bb.expandByPoint(v); sx += v.x; sz += v.z; n++; }
  bb.expandByObject(r);
  const size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
  const bounds = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({visible: false})); bounds.visible = false; bounds.position.set(sx / n, ctr.y, sz / n); root.add(bounds);
  root.userData.staticPose = true;
  return root;
}

// 1.81 反坦克兵的兵工厂转台 / 详细面板特写：LOD0 + 火箭筒 LOD0（右手）+ 背后步枪，at_idle 第 0 帧的静态姿势；做法同步兵（水平中心取身体顶点平均位置）
export function createGlbATPreview(team) {
  const d = TA, body = instantiate(d.lods[0]); let sm = null; body.traverse(o => { if (!sm && o.isSkinnedMesh) sm = o; });
  sm.material = d.teamMat[team] || d.teamMat.blue; sm.frustumCulled = false; sm.boundingBox = new THREE.Box3();
  const sockR = body.getObjectByName('WeaponSocket_R') || body, sockB = body.getObjectByName('WeaponSocket_Back') || body;
  const put = (g, sock) => { const o = g.scene.clone(true); o.traverse(x => { if (x.isMesh) { x.material = g.materials[0]; x.frustumCulled = false; } }); sock.add(o); return o; };
  const la = put(d.launchers[0], sockR); put(d.rifles[0], sockB);
  const root = new THREE.Group(); root.name = 'InfantryGLB_AT_preview'; root.add(body);
  const anim = new InfantryAnimator(body, d.clips, {names: AT_NAMES, prefix: 'at_'}); anim.idleAlt = false; anim.setState('idle', {fade: 0, phase: 0}); anim.mixer.update(0);
  root.updateMatrixWorld(true); sm.skeleton.update();
  const bb = new THREE.Box3(), v = new THREE.Vector3(); let sx = 0, sz = 0, n = 0;
  for (let i = 0, c = sm.geometry.attributes.position.count; i < c; i++) { sm.getVertexPosition(i, v); v.applyMatrix4(sm.matrixWorld); bb.expandByPoint(v); sx += v.x; sz += v.z; n++; }
  bb.expandByObject(la);
  const size = bb.getSize(new THREE.Vector3()), ctr = bb.getCenter(new THREE.Vector3());
  const bounds = new THREE.Mesh(new THREE.BoxGeometry(size.x, size.y, size.z), new THREE.MeshBasicMaterial({visible: false})); bounds.visible = false; bounds.position.set(sx / n, ctr.y, sz / n); root.add(bounds);
  root.userData.staticPose = true;
  return root;
}
