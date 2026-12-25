// 步兵 / 反坦克兵的 actor 入口。2.01 起只用 Blender 蒙皮模型（旧的纯代码模型已删）。
import {createGlbInfantryActor, releaseGlbActor, setGlbLod, glbTriCount} from './infantry-glb-actors.js';

let lodLevel = 0;
export const setInfantryLod = level => { if (level === lodLevel) return; lodLevel = level; setGlbLod(level); };
export const infantryLod = () => lodLevel;
export const infantryTriCount = () => glbTriCount();
export const releaseInfantryActor = actor => releaseGlbActor(actor);
export const createInfantryActor = (team, type = 'basic') => createGlbInfantryActor(team, type === 'at' ? 'at' : undefined);
