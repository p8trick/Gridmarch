// 1.72 新步兵（Blender 蒙皮模型）的战场 actor：接口和 infantry-actors.js 里旧的实例批步兵一致
// （root / unit / key / released / mode / phase / clip / setMode / advance / shoot / update），world.js 基本不用区分。
// 区别：新步兵是带骨骼的普通网格（不能合批），每个单位自己一套骨骼；贴图是 4 张阵营调色板；动画来自 infantry_anims.glb。
//   - 三档细节（LOD0/1/2）三个蒙皮网格共用一套骨骼，按细节档切显示；步枪两档同理。
//   - 变灰（已行动）：第一次变灰时给这个单位复制一份材质并打灰度补丁（art/gray.js），之后只改 uniform。
//   - 反坦克兵不在这里（素材里没有火箭筒），仍走旧的实例批。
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

let T = null, loading = null, enabled = true;
export const glbInfantryReady = () => !!T && enabled;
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
      return true;
    } catch (e) { console.warn('新步兵素材加载失败，继续用旧模型：', e); T = null; return false; }
  })();
  return loading;
}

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

export function createGlbInfantryActor(team) {
  const key = 'glb:' + team, free = (pool[key] ||= []).pop();
  if (free) { free.released = false; free._reset(); applyLevel(free); return free; }
  const body = instantiate(T.lods[0]); let sm0 = null; body.traverse(o => { if (!sm0 && o.isSkinnedMesh) sm0 = o; });
  const meshes = [sm0];
  for (const lv of [1, 2]) { const m = new THREE.SkinnedMesh(T.geoms[lv], sm0.material); m.bind(sm0.skeleton, new THREE.Matrix4()); m.visible = false; sm0.parent.add(m); meshes.push(m); }
  const mat0 = T.teamMat[team] || T.teamMat.blue; for (const m of meshes) { m.material = mat0; m.frustumCulled = false; m.boundingBox = new THREE.Box3(); }   // 蒙皮网格的包围盒置空：它挂在旋转了 90° 的 Armature 下，按它算会把高度和进深搞混；量尺寸只认下面的 bounds 占位盒（= LOD0 绑定姿势的包围盒）
  const sock = body.getObjectByName('WeaponSocket_R') || body, rifles = T.rifles.map((r, i) => { const o = r.scene.clone(true); o.traverse(x => { if (x.isMesh) { x.material = r.materials[0]; x.frustumCulled = false; } }); o.visible = i === 0; sock.add(o); return o; });
  const flash = makeFlash(); flash.position.copy(T.muzzle); sock.add(flash);
  const root = new THREE.Group(); root.name = 'InfantryGLB_proxy'; root.scale.setScalar(GLB_SCALE); root.add(body);
  const bounds = new THREE.Mesh(new THREE.BoxGeometry(T.size.x, T.size.y, T.size.z), new THREE.MeshBasicMaterial({visible: false})); bounds.visible = false; bounds.position.copy(T.ctr); root.add(bounds);
  let own = null, grayK = 0;
  const unit = {visible: true, userData: {
    get gray() { return grayK; },
    set gray(v) {
      grayK = v; if (v > 0 && !own) { own = mat0.clone(); patchGray(own); for (const m of meshes) m.material = own; }
      if (own) setMatGray(own, v);
    },
  }};
  const actor = {
    glb: true, root, unit, key, released: false, mode: 'idle', phase: 0, dead: false, tris: 0,
    clip: name => CLIP_INFO[name === 'walk' ? 'walk' : 'run'],
    _reset() {   // 复用：回到站立待机、满血状态
      actor.dead = false; actor.mode = 'idle'; actor._fire = null; actor._settle = 0; actor._t = undefined; flash.visible = false; body.scale.set(1, 1, 1); body.position.y = 0; root.visible = true;
      actor.anim.mixer.stopAllAction(); actor.anim.mixer.uncacheRoot(body); actor.anim = new InfantryAnimator(body, T.clips, {deathRate: DEATH_RATE, holdTime: 99, sinkDepth: 0});
      actor.anim.setState('idle', {fade: 0}); actor.anim.mixer.update(Math.random() * 6); unit.userData.gray = 0; unit.visible = true;
    },
    setMode(mode) {
      if (actor.dead) return;
      actor.mode = mode; actor._fire = null; flash.visible = false;
      const a = actor.anim;
      if (mode === 'kneel') { const act = a.play(CLIPS.fireCrouch, {fade: .2, loop: false}); act.time = .02; act.timeScale = 0; a.base = 'kneel'; a.state = 'kneel'; }
      else a.setState(mode === 'walk' ? 'walk' : mode === 'run' ? 'run' : mode === 'aim' ? 'aim' : 'idle', {rate: 1, fade: mode === 'walk' || mode === 'run' ? .15 : .22});
      actor._settle = .25;
    },
    // world 每帧调：移动中把播放倍率换成「世界速度 / 片段原速」；真正步进在 update 里
    advance(dt, rate = 1) { if ((actor.mode === 'walk' || actor.mode === 'run') && actor.anim.cur) actor.anim.cur.timeScale = rate; },
    shoot(shots = 1, delay = 0) {
      if (actor.dead) return;
      if (actor.mode !== 'aim' && actor.mode !== 'kneel') actor.setMode('aim');
      actor._fire = {left: shots, wait: delay, t: 0, started: false};
    },
    // 每帧（移动 / 作战中）由 world.update 调；返回 true = 开火动画还在播（world 据此保持出帧、等攻击放完）
    update(dt) {
      const f = actor._fire; let busy = false;
      if (f) {
        busy = true;
        if (f.wait > 0) { f.wait -= dt; if (f.wait <= 0) startShot(f); }
        else { f.t -= dt; if (f.t <= 0) { if (--f.left > 0) startShot(f); else { actor._fire = null; const m = actor.mode; actor.mode = ''; actor.setMode(m); actor._settle = .25; } } }
      }
      if (flash.visible && (flash._t -= dt) <= 0) flash.visible = false;
      if (actor._settle > 0) actor._settle -= dt;
      if (busy || actor._settle > 0 || actor.dead || actor.mode === 'walk' || actor.mode === 'run') actor.anim.update(dt);
      return busy || actor._settle > 0;
    },
    // 待机动画（world.animate 约 15 帧/秒调）：站立 / 瞄准 / 蹲姿循环
    idleTick(t) {
      if (actor.dead || actor.mode === 'walk' || actor.mode === 'run') { actor._t = t; return false; }
      const dt = actor._t === undefined ? 0 : Math.min(.25, Math.max(0, t - actor._t)); actor._t = t; if (dt > 0) actor.anim.update(dt); return true;
    },
    // 阵亡：relDeg = 攻击者相对本单位朝向的方位（0 前，+90 右，±180 后），kind = 'normal' | 'blast' | 'head'；返回要等多久再开始缩小消失
    die(relDeg = 0, kind = 'normal') {
      if (actor.dead) return 0; actor._fire = null; flash.visible = false;
      const d = actor.anim.die(relDeg, kind); actor.dead = true; actor.mode = 'dead';
      return d ? actor.anim.deathDur + DEATH_HOLD : 0;
    },
    setLod() { applyLevel(actor); },
    _meshes: meshes, _rifles: rifles,
  };
  function startShot(f) {
    const crouch = actor.mode === 'kneel', name = crouch ? CLIPS.fireCrouch : CLIPS.fire, rate = crouch ? 1.5 : 1.15, clip = actor.anim.clips.get(name);
    const act = actor.anim.play(name, {fade: .06, loop: false, rate}); act.time = 0; f.t = clip.duration / rate; f.started = true;
    flash.visible = true; flash._t = .07; flash.scale.setScalar(.42 + Math.random() * .22);
  }
  actor.anim = new InfantryAnimator(body, T.clips, {deathRate: DEATH_RATE, holdTime: 99, sinkDepth: 0});
  actor.anim.setState('idle', {fade: 0}); actor.anim.mixer.update(Math.random() * 6);
  all.push(actor); applyLevel(actor); return actor;
}
function applyLevel(a) {
  a._meshes.forEach((m, i) => { m.visible = i === level; });
  a._rifles.forEach((r, i) => { r.visible = i === level; });   // 步枪三档和身体三档一一对应（v1.4 起有 weapon_rifle_lod2）
  a.tris = T.tris[level] + T.rifleTris[level];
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
