// 坦克家族：三款车型都用"行进 + 开火动画"的性能版（轻坦 V1.5 动画版 / 中坦 V3.2 / 重坦 V1.2）。
// 目录各自完整（三款的 tank.js、track-path.js 等同名但内容不同，所以分目录存放）。
import {createTank as createLightTank} from '../../art/units/tank-light/tank.js';
import {createTank as createMediumTank} from '../../art/units/tank-medium/tank-performance.js';
import {createTank as createHeavyTank} from '../../art/units/tank-heavy/tank-performance.js';

import {createScoutUnit, createMLRSUnit} from './wheel-family.js';   // 1.16 轮式：快速侦察车 / 装甲运输车（适配成坦克的接口）

import {createGlbAPC} from './apc-glb.js';   // Blender 装甲运输车（2.17 起没有旧代码模型，需先 preloadGlbApc）

import {createGlbMediumTank, glbMdTankReady} from './mdtank-glb.js';   // 2.19 Blender 中坦

export {createLightTank, createMediumTank, createHeavyTank, createScoutUnit, createMLRSUnit};
export const tankFactories = Object.freeze({light:createLightTank, medium: o => (glbMdTankReady() ? createGlbMediumTank(o) : createMediumTank(o)), heavy:createHeavyTank, scout:createScoutUnit, apc:createGlbAPC});
export const tankVersions = Object.freeze({light:'1.5 动画性能版', medium:'Blender 1.0', heavy:'1.2 性能版', scout:'1.3 性能版', apc:'Blender 1.0'});
// 左右履带中心距（模型自身单位），差速转向用：左右各走 ±(转角 × 中心距 / 2)
export const TRACK_GAUGE = Object.freeze({light:1.76, medium:2.15, heavy:2.67, scout:1, apc:1, mlrs:1});   // 轮式（scout / apc）固定填 1：wheel-family 里 右 − 左 = yaw 变化量，用来算前轮转角

export function createTank(type, options={}) {
  const factory=tankFactories[type];
  if(!factory) throw new RangeError(`Unknown tank type: ${type}`);
  return factory(options);
}

export function setAimRadians(model, yawRad=0, elevationRad=0) {
  model.setAim(yawRad*180/Math.PI, elevationRad*180/Math.PI);
}
