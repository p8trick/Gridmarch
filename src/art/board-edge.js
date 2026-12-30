// 2.18 棋盘边缘「干净切割」版：整圈边缘做成一个不受光照的网格（颜色固定，不因背光变脏）。
// 陆地：高光细线 → 表层薄唇 → 土层 → 岩层（底部渐隐进背景）。水：亮水线 → 上浅下深的水体 → 海床沙线 → 土 / 岩。
// 输入 runs：[{dx, dz, surface:'land'|'water', top:[[s, y, r, g, b], ...]}]，s = 沿边世界坐标，颜色为线性 RGB。
import * as T from 'three';

const clamp = x => Math.max(0, Math.min(1, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const C = h => new T.Color(h);
const SOIL_HI = C(0xa97c50), SOIL_LO = C(0x7d5637), ROCK_HI = C(0x596175), ROCK_LO = C(0x3b4252), BG = C(0x1b2227);
const HUMUS = C(0x5e3f2a), CLAY = C(0xa35a3c), GRAVEL = C(0xc9a878), STONE = C(0xb59a78), ROCK_MID = C(0x4a5265), ROCK_SEAM = C(0x2c3240);
const FOAM = C(0xe4faff), WATER_HI = C(0x5fd0f0), WATER_MID = C(0x2389cf), WATER_LO = C(0x124c93), SAND = C(0xdcc48e), SAND_DEEP = C(0x6f7a78), WHITE = C(0xffffff);
const LIP = .13, LINE = .032;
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
        // 地层：腐殖土 → 黄土 → 红黏土 → 砾石带 → 灰岩 → 深岩；分界按世界坐标起伏，跨格连续
        const w = (base, amp, f, ph) => base + amp * (Math.sin(u * f + ph) + .5 * Math.sin(u * f * 2.7 + ph * 1.9));
        const phase = dx * 1.7 + dz * 3.1;
        band(w(-.3, .045, 2.1, phase), HUMUS, HUMUS);
        band(w(-.56, .06, 1.3, phase + 2), SOIL_HI, SOIL_LO);
        band(w(-.68, .05, 1.7, phase + 4), CLAY, CLAY);
        band(w(-.76, .05, 1.7, phase + 4.3), GRAVEL, GRAVEL);
        band(w(-1.1, .085, .9, phase + 1), ROCK_HI, ROCK_MID);
        band(w(-1.16, .085, .9, phase + 1), ROCK_SEAM, ROCK_SEAM);
        band(bottom + .2, ROCK_MID, ROCK_LO);
        band(bottom, ROCK_LO, BG);
        return out;
      };
      const lo = top[0][0], hi = top.at(-1)[0];
      // 嵌石与岩块：不规则六边形，伪随机只取决于世界坐标（每次开局一致）
      const rnd = n => { const v = Math.sin(n * 127.1 + dx * 31.7 + dz * 57.3) * 43758.5453; return v - Math.floor(v); };
      const stones = [];
      for (let i = Math.ceil(lo / .42); i * .42 < hi; i++) {
        stones.push([i * .42 + rnd(i) * .2, -.36 - rnd(i + 9) * .14, .05 + rnd(i + 3) * .045, STONE]);
        if (rnd(i + 5) > .4) stones.push([i * .42 + .2, -1.29 - rnd(i + 7) * .08, .09 + rnd(i + 2) * .07, ROCK_HI]);
      }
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
      const out3 = (dx + dz) * .004;
      for (const [u, y, r, c] of stones) {
        if (u - r < lo || u + r > hi) continue;
        if (water && y > at(u)[1] - .95) continue;   // 水体里不放石头
        const q = (s, h, k) => { const v = c.clone().multiplyScalar(k * shade); const p = P(s, h); if (dx) p[0] += out3; else p[2] += out3; pos.push(...p); col.push(v.r, v.g, v.b); };
        const ring = [0, 1, 2, 3, 4, 5].map(i => { const an = i * Math.PI / 3, l = r * (.7 + .5 * rnd(u * 7 + i)); return [u + Math.cos(an) * l, y + Math.sin(an) * l * .62]; });
        ring.forEach((a, i) => { const b = ring[(i + 1) % 6], k = i < 3 ? 1.18 : .72; q(u, y, k); q(a[0], a[1], k); q(b[0], b[1], k); });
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
