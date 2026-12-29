// 2.18 棋盘边缘「干净切割」版：整圈边缘做成一个不受光照的网格（颜色固定，不因背光变脏）。
// 陆地：高光细线 → 表层薄唇 → 土层 → 岩层（底部渐隐进背景）。水：亮水线 → 上浅下深的水体 → 海床沙线 → 土 / 岩。
// 输入 runs：[{dx, dz, surface:'land'|'water', top:[[s, y, r, g, b], ...]}]，s = 沿边世界坐标，颜色为线性 RGB。
import * as T from 'three';

const clamp = x => Math.max(0, Math.min(1, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const C = h => new T.Color(h);
const SOIL_HI = C(0xa97c50), SOIL_LO = C(0x7d5637), ROCK_HI = C(0x596175), ROCK_LO = C(0x3b4252), BG = C(0x1b2227);
const FOAM = C(0xe4faff), WATER_HI = C(0x5fd0f0), WATER_MID = C(0x2389cf), WATER_LO = C(0x124c93), SAND = C(0xdcc48e), SAND_DEEP = C(0x6f7a78), WHITE = C(0xffffff);
const ROCK_Y = -.86, LIP = .13, LINE = .032;
const mix = (a, b, t) => a.clone().lerp(b, clamp(t));
const waterAt = d => d < .4 ? mix(WATER_HI, WATER_MID, d / .4) : mix(WATER_MID, WATER_LO, (d - .4) / .5);

export function buildBoardEdge(runs, {x0, x1, z0, z1, bottom = -1.6}) {
  const pos = [], col = [];
  const sides = [[-1, 0, x0], [1, 0, x1], [0, -1, z0], [0, 1, z1]];
  for (const [dx, dz, fix] of sides) {
    const mine = runs.filter(r => r.dx === dx && r.dz === dz && r.top.length > 1);
    const land = mine.filter(r => r.surface !== 'water').map(r => [r.top[0][0], r.top.at(-1)[0]]);
    const toLand = u => land.reduce((d, [a, b]) => Math.min(d, u < a ? a - u : u > b ? u - b : 0), 9);
    const shade = dx ? .84 : 1;   // 两个朝向略分明暗，转角才立得住
    const P = (u, y) => dx ? [fix, y, u] : [u, y, fix];
    const vert = (u, [y, c]) => { pos.push(...P(u, y)); col.push(c.r * shade, c.g * shade, c.b * shade); };
    for (const run of mine) {
      const water = run.surface === 'water', top = run.top;
      // 一根竖柱上的分层：[[上沿 y, 上色, 下沿 y, 下色], ...]
      const column = (u, y, rgb) => {
        const out = []; let last = y;
        const band = (to, a, b) => { const lo = Math.max(bottom, Math.min(last, to)); out.push([[last, a], [lo, b]]); last = lo; };
        let bedY = y;
        if (water) {
          const k = smooth(toLand(u) / 1.5);
          bedY = y - LINE - k * (.78 + .09 * Math.sin(u * 2.3 + dx + dz * 2) + .05 * Math.sin(u * 5.1));
          band(y - LINE, FOAM, FOAM);
          const mid = last - (last - bedY) * .45;
          band(mid, waterAt(y - last), waterAt(y - mid));
          band(bedY, waterAt(y - mid), waterAt(y - bedY));
          const sand = mix(SAND, SAND_DEEP, (y - bedY) / .9);
          band(bedY - .085, sand, sand);
        } else {
          const t = new T.Color(rgb[0], rgb[1], rgb[2]), hi = mix(t, WHITE, .22), lip = t.clone().multiplyScalar(.72);
          band(y - LINE, hi, hi); band(y - LIP, lip, lip.clone().multiplyScalar(.82));
        }
        const rockY = Math.min(ROCK_Y, last - .02);
        band(rockY, SOIL_HI, SOIL_LO);
        band(rockY - .03, ROCK_LO, ROCK_LO);
        band(bottom + .28, ROCK_HI, ROCK_LO);
        band(bottom, ROCK_LO, BG);
        return out;
      };
      const lo = top[0][0], hi = top.at(-1)[0];
      const at = s => { let k = 0; while (k < top.length - 2 && top[k + 1][0] < s) k++; const a = top[k], b = top[k + 1], f = b[0] - a[0] > 1e-9 ? clamp((s - a[0]) / (b[0] - a[0])) : 0; return a.map((v, i) => v + (b[i] - v) * f); };
      // 保留原始顶点（和地表严丝合缝），再补细分点让海床曲线圆滑
      const ss = top.map(p => p[0]);
      for (let s = lo + .2; s < hi - .05; s += .2) ss.push(s);
      ss.sort((a, b) => a - b);
      let prev = null;
      for (const s of ss) {
        if (prev && s - prev.s < 1e-6) continue;
        const p = at(s), cur = {s, c: column(s, p[1], p.slice(2))};
        if (prev) for (let i = 0; i < cur.c.length; i++) {
          const [a0, a1] = prev.c[i], [b0, b1] = cur.c[i];
          vert(prev.s, a0); vert(s, b0); vert(s, b1); vert(prev.s, a0); vert(s, b1); vert(prev.s, a1);
        }
        prev = cur;
      }
    }
  }
  if (!pos.length) return null;
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  const m = new T.Mesh(g, new T.MeshBasicMaterial({vertexColors: true, side: T.DoubleSide, toneMapped: false}));
  m.name = 'board_edge_clean';
  return m;
}
