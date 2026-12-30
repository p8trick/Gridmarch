// 2.18 棋盘边缘「干净切割」版：整圈边缘做成一个不受光照的网格（颜色固定，不因背光变脏）。
// 陆地：高光细线 → 表层薄唇 → 两层土 → 切面岩体（底部渐隐进背景）。水：亮水线 → 上浅下深的水体 → 海床沙线 → 土 / 岩。
// 输入 runs：[{dx, dz, surface:'land'|'water', top:[[s, y, r, g, b], ...]}]，s = 沿边世界坐标，颜色为线性 RGB。
import * as T from 'three';

const clamp = x => Math.max(0, Math.min(1, x)), smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
const C = h => new T.Color(h);
const SOIL_HI = C(0x9d714a), SOIL_LO = C(0x7d5637), ROCK_HI = C(0x596175), ROCK_LO = C(0x3b4252), BG = C(0x1b2227);
const HUMUS = C(0x5e3f2a);
const FOAM = C(0xe4faff), WATER_HI = C(0x5fd0f0), WATER_MID = C(0x2389cf), WATER_LO = C(0x124c93), SAND = C(0xdcc48e), SAND_DEEP = C(0x6f7a78), WHITE = C(0xffffff);
const LIP = .13, LINE = .032;
const mix = (a, b, t) => a.clone().lerp(b, clamp(t));
const STEP = .46, ROCK = C(0x565d70);
const hash = i => { const v = Math.sin(i * 127.1) * 43758.5453; return v - Math.floor(v); };
// 按世界坐标的折线起伏（节点间线性），跨格连续
const jag = (u, base, amp, seed) => { const x = u / STEP, i = Math.floor(x), f = x - i; return base + amp * ((hash(i + seed * 17) * (1 - f) + hash(i + 1 + seed * 17) * f) * 2 - 1); };
const rockLine = u => jag(u, -.66, .14, 2);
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
        // 两层土，分界折线状；下面的岩体另用切面三角形盖住（这里只垫底色防漏缝）
        band(jag(u, -.34, .07, 1), HUMUS, HUMUS);
        band(rockLine(u), SOIL_HI, SOIL_LO);
        const rockTop = last;
        band(bottom, ROCK_LO, BG);
        out.rockTop = rockTop;
        return out;
      };
      const lo = top[0][0], hi = top.at(-1)[0];
      const rnd = (n, m) => { const v = Math.sin(n * 12.9898 + m * 78.233 + dx * 31.7 + dz * 57.3) * 43758.5453; return v - Math.floor(v); };
      const knots = [lo];
      for (let i = Math.ceil(lo / STEP); i * STEP < hi - .12; i++) { const u = i * STEP + (hash(i) - .5) * .24; if (u > lo + .12 && u < hi - .12) knots.push(u); }
      knots.push(hi);
      const at = s => { let k = 0; while (k < top.length - 2 && top[k + 1][0] < s) k++; const a = top[k], b = top[k + 1], f = b[0] - a[0] > 1e-9 ? clamp((s - a[0]) / (b[0] - a[0])) : 0; return a.map((v, i) => v + (b[i] - v) * f); };
      // 保留原始顶点（和地表严丝合缝），再补细分点让海床曲线圆滑
      const ss = top.map(p => p[0]).concat(knots);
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
      // 切面岩体：抖动网格，每格两个三角形、明暗不同（和低多边形山体同一种语言）
      const out3 = (dx + dz) * .004;
      const tri = (a, b, c, k) => { for (const [u, y] of [a, b, c]) {
        const v = mix(BG, ROCK, smooth((y - bottom) / .55)).multiplyScalar(k * shade), p = P(u, y);
        if (dx) p[0] += out3; else p[2] += out3; pos.push(...p); col.push(v.r, v.g, v.b); } };
      const nodes = knots.map(u => {
        const p = at(u), t = column(u, p[1], p.slice(2)).rockTop, n = Math.round(u * 50);
        const mu = u > lo && u < hi ? Math.max(lo, Math.min(hi, u + (rnd(n, 2) - .5) * .24)) : u;
        return [[u, t], [mu, t - (t - bottom) * (.3 + .35 * rnd(n, 3))], [u, bottom]];
      });
      for (let i = 1; i < nodes.length; i++) for (let r = 0; r < 2; r++) {
        const a = nodes[i - 1][r], b = nodes[i][r], c = nodes[i][r + 1], d = nodes[i - 1][r + 1];
        const n = Math.round(nodes[i][0][0] * 50), k = r ? .8 : 1;
        if (rnd(n, r + 5) > .5) { tri(a, b, c, k * (1.1 + .25 * rnd(n, r + 7))); tri(a, c, d, k * (.72 + .18 * rnd(n, r + 9))); }
        else { tri(a, b, d, k * (1.15 + .2 * rnd(n, r + 7))); tri(b, c, d, k * (.76 + .18 * rnd(n, r + 9))); }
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
