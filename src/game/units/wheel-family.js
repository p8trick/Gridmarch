// 轮式车辆家族（1.16）：快速侦察车 V1.3（性能版）/ 装甲运输车 V1.6.1（性能版）。
// 世界层（world.js）按「坦克」的接口驱动车辆：advanceMotion(左, 右) 两侧行程 + setAim / fire / updateFire / fireState。
// 轮式模型的接口不一样（advanceMotion(距离, {steering})、setSteering(弧度)），这里包一层适配：
//   · 两侧行程差 → 转向角（简易自行车模型 atan(轴距 × 转角 / 前进距离)，限幅 ±28°，平滑跟随）；
//   · 轮式模型根本不用「履带中心距」，world 里的 TRACK_GAUGE 对这两个型号固定填 1（这样 yaw 变化量 = 两侧行程差）；
//   · settle()：走完停下后把前轮回正（world.js 到格时调用）；
//   · 装甲运输车没有武器：setAim / fire / updateFire / fireState 都是空实现（fire 永远返回 false）。
import {createScout} from '../../art/units/scout/scout.js';
import {createAPC} from '../../art/units/apc/apc-performance.js';
import {createMLRS} from '../../art/units/mlrs/mlrs-performance.js';

const STEER_MAX = 28 * Math.PI / 180;
function adapt(model, {wheelbase, weapon}) {
  const advance = model.advanceMotion.bind(model), steer = model.setSteering.bind(model);
  let cur = 0;
  model.advanceMotion = (left, right) => {
    const ds = (left + right) / 2, dyaw = right - left;   // TRACK_GAUGE = 1：右 − 左 = yaw 变化量（左转为正）
    if (Math.abs(ds) > 1e-6) {
      const want = Math.max(-STEER_MAX, Math.min(STEER_MAX, Math.atan2(wheelbase * dyaw, Math.abs(ds))));
      cur += (want - cur) * .4; steer(cur);
    }
    advance(ds, {moveRoot: false, steering: cur});
  };
  model.settle = () => { cur = 0; steer(0); };
  if (!weapon) {
    model.setAim = () => {}; model.fire = () => false; model.updateFire = () => false; model.resetFire = () => {}; model.fireState = () => ({active: false, elapsed: 0});
  }
  return model;
}
// 轴距（模型自身单位）：侦察车 ≈ 车长 3.32 的 0.62；运输车前轴到中轴一段（六轮取前后两端轴距的约 0.65）≈ 车长 5.76 的 0.5
export const createScoutUnit = (options = {}) => adapt(createScout({...options, performance: true}), {wheelbase: 2.0, weapon: true});
export const createAPCUnit = (options = {}) => adapt(createAPC(options), {wheelbase: 2.9, weapon: false});

// ── 多管火箭车 V1.5.1（性能版），1.17。接口适配成「自行火炮」的样子（world.js 里 spec = {k: 'art', type: 'mlrs'}）：
//   · 行驶：advanceMotion(左, 右) → 前轮转角（同上）；开始行驶时若炮箱还立着就自动收起（收起动作可以和行驶同时进行）；
//   · 攻击：setAim(yaw) 只记目标方位（± 100°，超出的由 world 先转车体）；fire() 排队 → updateFire(dt) 里依次：展开 → 炮箱转向目标 → 八管连射（模型自带火箭 / 尾焰 / 烟）；
//   · takeShots()：取走新发射的火箭（world 据此按「发射时刻 + 飞行时间」安排落点爆炸）；salvoDone()：这一轮八发发完；
//   · 攻击后保持展开待发，下次行驶时才收起；fireState().active 在展开 / 转向 / 连射 / 收起 / 特效消散期间都为真（world 据此一直推进动画）。
const MLRS_YAW_MAX = 100, MLRS_YAW_RATE = 170, MLRS_ELEV = 40;
export const createMLRSUnit = (options = {}) => {
  const model = createMLRS({...options, performance: true});
  model.resetAnimation({travel: true});
  const advance = model.advanceMotion.bind(model), anim = model.animationState.bind(model), applyAim = model.setAim.bind(model);   // 1.21 applyAim = 模型真正的转炮箱接口（下面 model.setAim 会被换成只记目标方位的版本；以前 updateFire 里调的是换掉后的版本 → 炮箱从来没真的转过去）
  let cur = 0, yawCur = 0, yawTarget = 0, pending = false, standby = false, taken = 0;
  const rocketNodes = model.parts.effects.children.filter(n => /^rocket_/.test(n.name));
  const st = () => anim();
  model.advanceMotion = (left, right) => {
    const ds = (left + right) / 2, dyaw = right - left;
    if (Math.abs(ds) > 1e-6) {
      const want = Math.max(-STEER_MAX, Math.min(STEER_MAX, Math.atan2(2.7 * dyaw, Math.abs(ds))));
      cur += (want - cur) * .4;
    }
    advance(ds, cur, {moveRoot: false});
    if (!pending && model.getAim().elevation > 0 && !st().busy) { model.stow(); yawCur = yawTarget = 0; standby = false; }   // 开始行驶：炮箱收起
  };
  model.settle = () => { cur = 0; };
  model.salvo = true;
  model.setAim = (yaw = 0) => { yawTarget = Math.max(-MLRS_YAW_MAX, Math.min(MLRS_YAW_MAX, yaw)); };
  model.ready = (yaw = 0) => { yawTarget = Math.max(-MLRS_YAW_MAX, Math.min(MLRS_YAW_MAX, yaw)); standby = true; };   // 1.21 待命：架起炮箱并转向目标方位（不开火）；射程内有敌人时 world 调用
  model.fire = () => { const s = st(); if (pending || s.busy || s.effectsVisible) return false; model.reloadRockets(); taken = 0; pending = true; return true; };
  model.updateFire = dt => {
    if (pending || standby) {
      const s = st();
      if (!s.busy) {
        if (model.getAim().elevation < 22) model.deploy(MLRS_ELEV);
        else if (Math.abs(yawCur - yawTarget) > .3) { const d = yawTarget - yawCur, step = Math.min(Math.abs(d), MLRS_YAW_RATE * dt); yawCur += Math.sign(d) * step; applyAim(yawCur, MLRS_ELEV); }
        else { if (pending) { model.fireSalvo({autoDeploy: false, returnToTravel: false}); pending = false; } standby = false; }
      }
    }
    const active = model.updateAnimation(dt);
    for (const n of rocketNodes) n.visible = false;   // 模型自带的小火箭（缩放后只有一个点、飞一小段就消失）不画：改由 world 用炮弹特效（A 风格）从管口真正飞向目标；炮口闪光和烟保留
    return active;
  };
  model.resetFire = () => { pending = false; standby = false; taken = 0; };
  model.fireState = () => { const s = st(); return {active: pending || standby || s.busy || s.effectsVisible, elapsed: 0, origin: model.getTubeMuzzles()[0].toArray()}; };
  model.takeShots = () => { const shots = st().shots, out = shots.slice(taken); taken = shots.length; return out; };
  model.salvoDone = () => !pending && taken > 0 && st().phase !== 'firing' && st().phase !== 'deploying';
  return model;
};
