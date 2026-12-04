// 1.35 步兵 / 反坦克兵的细节等级（LOD）。0 = 原模型；1 = 精简（约 −60%）；2 = 更精简（约 −70%）。
// 低等级几何由生成器自己出（createSoldier({detail})，见 soldier-v5_2.js），不是事后减面：坐标 / 关节 / 材质桶 / 阵营遮罩都不变，
// 所以同一个单位只要把每个部件网格的 geometry 换成同名的低等级版本，批量绘制（anti-tank-batch.js 的 sync）会自动把它挪进对应的实例桶。
// 部件按「父关节名 / 网格名 / 金属度」配对；低等级里没有的部件（2 级丢了头上的小金属件）用更低一级的几何；
// 几何和 0 级完全一样的部件（火箭筒等不受细节影响的）保持共用同一份，不另开桶。原模型文件备份在 docs/backups/1.34-units-art/。
import {indexGeometryExactly} from './soldier-performance.js';
import {createAntiTankBaseline} from './anti-tank-performance.js';
import {createInfantryBaseline} from './infantry-performance.js';
import {geometryFor} from './infantry-factions.js';

const keyOf = m => (m.parent?.name || '') + '/' + m.name + '/' + (m.material.metalness || 0);
const triOf = g => (g.index ? g.index.count : g.attributes.position.count) / 3;
const banks = new Map(), masked = new WeakMap();

function bank(kind, level) {
  const id = kind + level; if (banks.has(id)) return banks.get(id);
  const src = (kind === 'at' ? createAntiTankBaseline : createInfantryBaseline)({detail: level});
  const raw = new Map(), map = new Map();
  src.traverse(o => { if (!o.isMesh) return; let g = raw.get(o.geometry); if (!g) { g = indexGeometryExactly(o.geometry); raw.set(o.geometry, g); } map.set(keyOf(o), g); });   // 原几何共用关系保留（步兵背上的备用枪与手上的枪共用一份）
  for (const g of raw.keys()) g.dispose();
  src.traverse(o => { if (o.isMesh) o.material.dispose?.(); });
  banks.set(id, map); return map;
}
const hasMask = g => { let v = masked.get(g); if (v === undefined) { const m = g.attributes.factionMask; v = !!m && m.array.some(x => x !== 0); masked.set(g, v); } return v; };

/** unit：createPerformanceAntiTank / createPerformanceInfantry 出来的单位；kind：'at' | 'basic'；level：0 / 1 / 2 */
export function setUnitLod(unit, kind, level) {
  const cur = unit.userData.lodLevel || 0; if (cur === level) return;
  const meshes = unit.performanceMeshes; if (!meshes) return;
  if (!unit.userData.lod0) unit.userData.lod0 = new Map(meshes.map(m => [m, m.geometry]));
  const faction = unit.userData.faction || 'neutral';
  for (const m of meshes) {
    const g0 = unit.userData.lod0.get(m);
    if (level === 0) { m.geometry = g0; continue; }
    let base = null; for (let l = level; l >= 1 && !base; l--) base = bank(kind, l).get(keyOf(m));
    if (!base || triOf(base) === triOf(g0)) { m.geometry = g0; continue; }
    m.geometry = hasMask(base) ? geometryFor(base, faction) : base;
  }
  unit.userData.lodLevel = level;
}
export const lodBankStats = () => Object.fromEntries([...banks].map(([k, m]) => [k, {meshes: m.size, triangles: Math.round([...new Set(m.values())].reduce((n, g) => n + triOf(g), 0))}]));
