// 1.71 新步兵（Blender 蒙皮模型）的动作状态机：待机 / 警戒 / 行走 / 奔跑 / 开火 / 阵亡，状态之间淡入淡出。
// 只管骨骼动画本身；朝向、位置、占领、装卸载等仍由游戏自己的逻辑决定。试点页和以后的战场共用这一份。
import * as THREE from 'three';

export const CLIPS = {idle: 'idle_stand', idleAlt: 'idle_stand_alt', aim: 'idle_aim', walk: 'walk_tactical', jog: 'run_rifle', run: 'sprint_rifle', fire: 'fire_stand', fireCrouch: 'fire_crouch'};

// 各步态在「播放倍率 1」下的移动速度（世界单位/秒，素材 v1.5 的 1.8 高尺度）：战术步 ≈ 0.87、慢跑 ≈ 2.5、冲刺 ≈ 4.14
// （v1.3 的 2.34 高尺度下是 1.13 / 3.27 / 5.38，缩放 ×0.769 后同比变小）。游戏里步兵奔跑 5.4 单位/秒 → 冲刺倍率约 1.3。
export const GAIT_REF = {walk: 0.87, jog: 2.51, run: 4.14};
export const MAX_RATE = 3;
export const rateFor = (gait, speed) => Math.min(MAX_RATE, Math.max(.3, speed / GAIT_REF[gait]));

// 阵亡片段选择。relDeg：攻击者所在方向相对被击中单位朝向的角度（度）：0 = 正前方，+90 = 单位右手边，±180 = 正后方，-90 = 左手边。
// 片段名和实际倒向对不上，按真机看到的实际倒向（1.71 实测，单位朝 +z，+x 是单位的左手边）来配：
//   death_front    弯腰捂着往前扑倒（脸朝下）      death_back   踉跄几步后向前跪倒趴下（也是向前）
//   death_right    向单位左侧倒（被「右侧」打来）    death_headshot  向后仰面倒下（略偏右）
//   death_default  向前偏左翻倒，最后仰面（通用，用作爆炸）
// v1.3 补了 death_backward（笔直向后仰倒，枪不脱手）：正面被打用它；
// 背后被打 → 向前扑倒（front / back 两个片段按 seed 轮流，避免一排人同样倒法）；侧面 → death_right（左侧用整体镜像）。
// mirror：body.scale.x 取负得到左右镜像，素材里没有 death_left。
export const DEATH_MAP = {
  front: [{clip: 'death_backward'}], back: [{clip: 'death_front'}, {clip: 'death_back'}],
  right: [{clip: 'death_right'}], left: [{clip: 'death_right', mirror: true}],
};
export function pickDeath(relDeg, kind = 'normal', seed = 0) {
  if (kind === 'head') return {clip: 'death_headshot'};
  if (kind === 'blast') return {clip: 'death_default'};
  const a = ((relDeg % 360) + 540) % 360 - 180;          // 归一到 (-180,180]
  const list = Math.abs(a) <= 45 ? DEATH_MAP.front : Math.abs(a) >= 135 ? DEATH_MAP.back : a > 0 ? DEATH_MAP.right : DEATH_MAP.left;
  return list[Math.abs(seed | 0) % list.length];
}

export class InfantryAnimator {
  // body：instantiate() 出来的单位根（带骨骼）；clips：infantry_anims.glb 的全部片段
  constructor(body, clips, opts = {}) {
    this.names = {...CLIPS, ...(opts.names || {})}; this.prefix = opts.prefix || '';   // 1.81 反坦克兵：片段名换成 at_*（names 按状态覆盖，prefix 给阵亡片段加前缀）；步兵不传 = 原样
    this.body = body; this.mixer = new THREE.AnimationMixer(body);
    this.clips = new Map(clips.map(c => [c.name, c])); this.actions = new Map();
    this.cur = null; this.state = ''; this.base = 'idle'; this.timer = 0; this.back = null;
    this.dead = false; this.gone = false; this.deathT = 0; this.baseScale = body.scale.x;
    this.deathRate = opts.deathRate ?? 1.5;   // 阵亡播放加速（原片 2.9–3.8 秒，战场节奏快）
    this.holdTime = opts.holdTime ?? .9;      // 倒地后停多久开始下沉
    this.sinkTime = opts.sinkTime ?? 1.1;     // 下沉消失用时
    this.sinkDepth = opts.sinkDepth ?? .9;
    // 1.74 稍息：每个兵自己挑一个变体（9.0 秒 / 7.6 秒，两个片段的转头先后顺序也不同）、自己的播放速度抖动（0.92–1.08）、每次进入稍息自己的起始相位，同屏的兵不会同步
    this.idleAlt = this.clips.has(this.names.idleAlt) && Math.random() < .5;
    this.idleRate = .92 + Math.random() * .16;
  }
  _clipFor(s) { return s === 'idle' && this.idleAlt ? this.names.idleAlt : this.names[s]; }
  _rateOf(s, rate) { return s === 'idle' ? rate * this.idleRate : rate; }
  _startTime(s) { return s === 'idle' ? Math.random() * this.clips.get(this._clipFor(s)).duration : (this.cur ? 0 : Math.random() * 2); }
  _act(name) { let a = this.actions.get(name); if (!a) { const c = this.clips.get(name); if (!c) throw new Error('缺少动作 ' + name); a = this.mixer.clipAction(c); this.actions.set(name, a); } return a; }
  // 通用播放：淡入新动作、淡出旧动作
  play(name, {fade = .2, loop = true, rate = 1, time = 0} = {}) {
    const next = this._act(name);
    if (this.cur === next && loop) { next.timeScale = rate; return next; }
    next.reset(); next.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); next.clampWhenFinished = !loop; next.timeScale = rate; next.time = time; next.enabled = true;
    if (this.cur && this.cur !== next && fade > 0) next.crossFadeFrom(this.cur, fade, false); else if (fade > 0) next.fadeIn(fade);
    next.play(); this.cur = next; return next;
  }
  // 循环状态：idle / aim / walk / run；rate 是播放倍率（行走 / 奔跑用 rateFor 算）
  // phase：指定起始时间（秒），不给就按上面的规则（稍息随机相位）
  setState(s, {rate = 1, fade = .22, phase} = {}) {
    if (this.dead) return;
    this.base = s; this.back = null; this.state = s; this.lastRate = rate;
    this.play(this._clipFor(s), {fade, rate: this._rateOf(s, rate), time: phase ?? this._startTime(s)});
  }
  // 单次开火：播完自动回到之前的循环状态（crouch = 蹲射）
  fire({crouch = false, rate = 1} = {}) {
    if (this.dead) return;
    const name = crouch ? this.names.fireCrouch : this.names.fire, clip = this.clips.get(name);
    this.play(name, {fade: .08, loop: false, rate}); this.state = 'fire'; this.timer = clip.duration / rate; this.back = this.base;
  }
  // 阵亡：按攻击方向选片段，必要时镜像
  die(relDeg = 0, kind = 'normal', seed = (Math.random() * 2) | 0) {
    if (this.dead) return null;
    const d = pickDeath(relDeg, kind, seed), clipName = this.prefix + d.clip, clip = this.clips.get(clipName);
    this.dead = true; this.state = 'death'; this.back = null; this.deathT = 0; this.deathDur = clip.duration / this.deathRate;
    this.body.scale.x = (d.mirror ? -1 : 1) * Math.abs(this.baseScale);
    this.play(clipName, {fade: .12, loop: false, rate: this.deathRate}); return d;
  }
  update(dt) {
    if (this.back && (this.timer -= dt) <= 0) { const s = this.back; this.back = null; this.state = s; this.setStateFromFire(s); }
    this.mixer.update(dt);
    if (this.dead) {
      this.deathT += dt; const t = this.deathT - this.deathDur - this.holdTime;
      if (t > 0) { const k = Math.min(1, t / this.sinkTime); this.body.position.y = -this.sinkDepth * k * k; if (k >= 1) this.gone = true; }
    }
  }
  setStateFromFire(s) { this.play(this._clipFor(s), {fade: .15, rate: this._rateOf(s, this.lastRate || 1), time: s === 'idle' ? this._startTime(s) : 0}); }
  reset() { this.dead = false; this.gone = false; this.body.position.y = 0; this.body.scale.x = Math.abs(this.baseScale); }
}
