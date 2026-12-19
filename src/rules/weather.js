// 回合天气规则（1.80）：纯函数、不碰画面。天气 = 关卡设定 + 种子 + 天数 确定性算出——读档不重抽，AI 以后读同一份。
// 一「天」= 两方各一个回合；天气在这一天的第一个回合开始时定下，整天有效，两方回合都结束、进入下一天后消失（参考高战）。
// 只影响移动力（不碰攻防 / 补给）：雪 = 全体陆军 −1（最低保留 2 格）；雨 = 轮式单位（侦察车 / 运输车 / 火箭车）离开公路后 −1。
import {UNITS, TERRAINS} from './data.js';

export const KINDS = ['clear', 'rain', 'snow'];
// 关卡可以带自己的 weather 字段：{mode: 'random', probs, firstClearDays, noConsecutive} 或 {mode: 'fixed', kind}；没写 = 下面的默认
export const DEFAULT_WEATHER = {mode: 'random', probs: {clear: 76, rain: 16, snow: 8}, firstClearDays: 2, noConsecutive: true};

// 菜单开关 + 关卡设定 → 这一局的天气设置（存进 game.config.weather，随存档走）。
// 菜单「关」只关随机天气（= 永远晴）；关卡锁死的天气（fixed）是关卡规则，不受菜单影响【暂定】
export function makeWeatherCfg(levelCfg, menuOn, seed) {
  const lv = levelCfg || {};
  if (lv.mode === 'fixed') return {mode: 'fixed', kind: KINDS.includes(lv.kind) ? lv.kind : 'clear', seed};
  if (!menuOn) return {mode: 'off', seed};
  return {...DEFAULT_WEATHER, ...lv, probs: {...DEFAULT_WEATHER.probs, ...(lv.probs || {})}, mode: 'random', seed};
}

function rnd(seed, day) {   // 每个 (种子, 天) 一个稳定的 0~1 随机数
  let a = (Math.imul((seed | 0) + 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(day + 101, 0xC2B2AE35)) | 0;
  a = Math.imul(a ^ a >>> 15, 1 | a); a = (a + Math.imul(a ^ a >>> 7, 61 | a)) ^ a;
  return ((a ^ a >>> 14) >>> 0) / 4294967296;
}

export function weatherOnDay(cfg, day) {
  if (!cfg || cfg.mode === 'off') return 'clear';
  if (cfg.mode === 'fixed') return cfg.kind || 'clear';
  const p = cfg.probs || DEFAULT_WEATHER.probs, tot = (p.clear || 0) + (p.rain || 0) + (p.snow || 0) || 1;
  let prev = 'clear';
  for (let d = 1; d <= day; d++) {
    let k = 'clear';
    if (d > (cfg.firstClearDays ?? 2) && !(cfg.noConsecutive && prev !== 'clear')) {
      const r = rnd(cfg.seed || 1, d) * tot;
      k = r < (p.clear || 0) ? 'clear' : r < (p.clear || 0) + (p.rain || 0) ? 'rain' : 'snow';
    }
    prev = k;
  }
  return prev;
}
export const weatherOf = (g, day = g.day) => weatherOnDay(g.config.weather, day);

export const isWheeled = t => t.mt === 'wheel' || !!t.rainSlow;   // 运输车引擎里是履带，但模型是轮式，雨天算轮式
export const isPaved = id => id === 'road' || id === 'bridge' || !!TERRAINS[id]?.property;   // 公路 / 桥 / 建筑格不算「离开公路」
// 雪：陆军 −1，最低保留 2（本来就不到 2 的不变）
export const snowMove = base => Math.max(Math.min(base, 2), base - 1);
// 这个单位今天的移动力上限（雨天的「离开公路 −1」不在这里，在 engine.costMap 里按路线算）
export function baseMove(g, unit) { const m = UNITS[unit.type].move; return weatherOf(g) === 'snow' ? snowMove(m) : m; }
export const rainPenaltyApplies = (g, unit) => weatherOf(g) === 'rain' && isWheeled(UNITS[unit.type]);
