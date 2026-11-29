// 轮式车辆家族（1.16）：快速侦察车 V1.3（性能版）/ 装甲运输车 V1.6.1（性能版）。
// 世界层（world.js）按「坦克」的接口驱动车辆：advanceMotion(左, 右) 两侧行程 + setAim / fire / updateFire / fireState。
// 轮式模型的接口不一样（advanceMotion(距离, {steering})、setSteering(弧度)），这里包一层适配：
//   · 两侧行程差 → 转向角（简易自行车模型 atan(轴距 × 转角 / 前进距离)，限幅 ±28°，平滑跟随）；
//   · 轮式模型根本不用「履带中心距」，world 里的 TRACK_GAUGE 对这两个型号固定填 1（这样 yaw 变化量 = 两侧行程差）；
//   · settle()：走完停下后把前轮回正（world.js 到格时调用）；
//   · 装甲运输车没有武器：setAim / fire / updateFire / fireState 都是空实现（fire 永远返回 false）。
import {createScout} from '../../art/units/scout/scout.js';
import {createAPC} from '../../art/units/apc/apc-performance.js';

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
