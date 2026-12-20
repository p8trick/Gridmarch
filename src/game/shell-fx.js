import * as THREE from 'three';
// 炮弹飞行 + 炮口 + 落点（间接火力：自行火炮；火箭炮以后同用）。纯特效、不碰规则。
// 迭代2：弹体是真正的榴弹模型（车削弹身 + 弹带）；两种风格可并排对比——'A' 炽热尾焰（渐隐收尖的火焰带）/ 'B' 细淡尾迹（灰白渐宽渐淡）。迭代3：尾迹改为带状网格。
// 接口不变：launch(from, to, {onLand, style, muzzle}) / explode(p, scale) / update(dt) / stats / busy()；新增 setStyle('A'|'B')。
// 约束：只用基础网格；一次攻击同时存在 ≲ 30 个网格；用完 scene.remove + material.dispose（几何体共用）。
export function createShellFx(scene) {
  const sphere = new THREE.SphereGeometry(1, 10, 8), box = new THREE.BoxGeometry(1, 1, 1);
  const flatRing = new THREE.RingGeometry(.7, 1, 32).rotateX(-Math.PI / 2);   // 地面冲击环（朝上）
  const vRing = new THREE.RingGeometry(.7, 1, 32);                              // 炮口冲击波（法线 +z，lookAt 朝向射击方向）
  const disc = new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2);           // 焦痕
  const mat = (color, op = 1, add = false, dbl = false) => new THREE.MeshBasicMaterial({color, transparent: true, opacity: op, depthWrite: false, side: dbl ? THREE.DoubleSide : THREE.FrontSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending});
  const stats = {launched: 0, landed: 0}, shells = [], anims = [];
  let style = 'A';
  const up = new THREE.Vector3(0, 1, 0), ease = k => 1 - (1 - k) * (1 - k), clamp01 = k => Math.max(0, Math.min(1, k));
  const mk = (geo, m, group) => { const o = new THREE.Mesh(geo, m); o.frustumCulled = false; group.push(o); scene.add(o); return o; };
  const drop = group => { for (const m of group) { scene.remove(m); m.material.dispose(); if (m.userData.ownGeo) m.geometry.dispose(); } };

  // 通用小动画：每帧 tick(t)，t ≥ life 时清掉
  function anim(life, meshes, tick) { anims.push({t: 0, life, meshes, tick}); }

  // ── 炮口：冲击波环 + 前方地面尘环 + 3 团炮口烟（炮口闪光/后坐仍由 tank-fire.js 负责）
  function muzzleFx(from, to, ground) {
    const dir = new THREE.Vector3(to.x - from.x, 0, to.z - from.z); if (dir.lengthSq() < 1e-6) dir.set(0, 0, 1); dir.normalize();
    const m1 = [], c = from.clone().addScaledVector(dir, .25);
    const r = mk(vRing, mat(0xfff0d0, .8, true, true), m1); r.position.copy(c); r.lookAt(c.clone().add(dir));
    anim(.22, m1, t => { const k = clamp01(t / .2); r.scale.setScalar(.3 + ease(k) * 1.5); r.material.opacity = .8 * (1 - k); });
    const m2 = [], dc = new THREE.Vector3(from.x + dir.x * 1.1, ground + .05, from.z + dir.z * 1.1);
    const dr = mk(flatRing, mat(0xcdb592, .6), m2); dr.position.copy(dc);
    anim(.55, m2, t => { const k = clamp01(t / .5); dr.scale.setScalar(.4 + ease(k) * 1.8); dr.material.opacity = .6 * (1 - k); });
    const m3 = [], puffs = [];
    for (let i = 0; i < 3; i++) { const p = mk(sphere, mat(0xb8b2a8, 0), m3), sp = 1.1 + Math.random() * .9, side = (Math.random() - .5) * .8; puffs.push({p, sp, side, y: .3 + Math.random() * .5, s0: .16 + Math.random() * .06}); }
    const sx = -dir.z, sz = dir.x;
    anim(.95, m3, t => { const k = clamp01(t / .9); for (const q of puffs) { const d = q.sp * t * (1 - .35 * t); q.p.position.set(c.x + dir.x * d + sx * q.side * t, c.y + q.y * t, c.z + dir.z * d + sz * q.side * t); q.p.scale.setScalar(q.s0 * (1 + 2.6 * ease(k))); q.p.material.opacity = .55 * (1 - k) * Math.min(1, t * 12); } });
  }

  // ── 弹道：水平匀速，竖直用 u = k^1.3 扭曲 → 最高点偏后、下落段更陡更快（“砸下来”）
  const posAt = (s, k, out) => { const u = Math.pow(k, 1.3); out.lerpVectors(s.from, s.to, k); out.y = s.from.y + (s.to.y - s.from.y) * k + s.h * 4 * u * (1 - u); return out; };

  // 炮弹本体：车削出的榴弹（弹底平、弹头尖拱形）+ 黄铜弹带；长约 0.5 单位，轴向 +Z，每帧 lookAt 对准速度方向
  const shellGeo = new THREE.LatheGeometry([[0, -.5], [.14, -.5], [.14, .08], [.13, .2], [.105, .32], [.07, .42], [.03, .48], [0, .5]].map(([r, y]) => new THREE.Vector2(r, y)), 10).rotateX(Math.PI / 2);
  const bandGeo = new THREE.CylinderGeometry(.152, .152, .07, 10).rotateX(Math.PI / 2).translate(0, 0, -.26);
  const SHELL_L = .5, NSEG = 12;

  // 尾迹 = 沿弹道“回溯”取 12 个点连成的带状网格（两条十字交叉，任何角度都看得到），顶点色带透明度渐变；整条尾迹只占 2 个网格
  // rgba(u)：u=0 弹底 → 1 尾端，返回 [r,g,b,a]
  function ribbon(rgba, add, meshes) {
    const g = new THREE.BufferGeometry(), col = new Float32Array(NSEG * 8), idx = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(NSEG * 6), 3).setUsage(THREE.DynamicDrawUsage));
    for (let i = 0; i < NSEG; i++) { const c = rgba(i / (NSEG - 1)); col.set(c, i * 8); col.set(c, i * 8 + 4); }
    for (let i = 0; i < NSEG - 1; i++) { const q = i * 2; idx.push(q, q + 1, q + 2, q + 1, q + 3, q + 2); }
    g.setAttribute('color', new THREE.BufferAttribute(col, 4)); g.setIndex(idx);
    const m = mk(g, new THREE.MeshBasicMaterial({vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending}), meshes);
    m.userData.ownGeo = true; return m;
  }
  const lerp = (a, b, t) => a + (b - a) * t;
  // A：炽热尾焰——弹底白黄 → 橙 → 暗红，宽度由粗收尖，叠加(additive)后自然渐隐；B：细淡尾迹——灰白、越往后越宽越淡（底排弹/增程弹那种）
  const TRAIL = {
    A: {lag: .05, add: true, rgba: u => u < .25 ? [1, lerp(.95, .6, u / .25), lerp(.7, .15, u / .25), .95] : [lerp(1, .4, (u - .25) / .75), lerp(.6, .06, (u - .25) / .75), lerp(.15, 0, (u - .25) / .75), .95 * (1 - (u - .25) / .75)], hw: (u, fl) => (.055 * Math.pow(1 - u, .85) + .006) * fl},
    B: {lag: .22, add: false, rgba: u => [.72, .7, .67, .38 * Math.pow(1 - u, 1.4) * Math.min(1, u * 14 + .25)], hw: u => .02 + .17 * Math.pow(u, .8)}
  };

  // 1.81 反坦克兵火箭弹：mesh = 自带弹体（glb 里的火箭，共用材质不 dispose），scale 缩放，arc 弧高（近乎平射），T 飞行时间，boom 落点爆炸大小
  function launch(from, to, {onLand, style: st, muzzle = true, mesh = null, scale = 1, arc, T: flyT, boom} = {}) {
    st = st || style;
    const dist = from.distanceTo(to), T = flyT ?? Math.min(.9, Math.max(.55, .42 + dist * .035)), h = arc ?? 2 + dist * .5, meshes = [], tr = TRAIL[st] || TRAIL.A;
    const s = {from: from.clone(), to: to.clone(), T, h, t: 0, meshes, onLand, st, tr, pos: from.clone(), pos2: from.clone(), tmp: new THREE.Vector3(), dir: new THREE.Vector3(), w1: new THREE.Vector3(), w2: new THREE.Vector3(), seed: Math.random() * 6};
    if (mesh) { s.body = mesh; mesh.scale.setScalar(scale); scene.add(mesh); s.extra = [mesh]; s.band = new THREE.Object3D(); s.boom = boom; }
    else {
      s.body = mk(shellGeo, new THREE.MeshStandardMaterial({color: 0x454b44, roughness: .5, metalness: .25, flatShading: true}), meshes);
      s.band = mk(bandGeo, new THREE.MeshStandardMaterial({color: 0xb98a4e, roughness: .4, metalness: .4}), meshes);
      s.body.scale.setScalar(SHELL_L); s.band.scale.setScalar(SHELL_L);
    }
    s.r1 = ribbon(tr.rgba, tr.add, meshes); s.r2 = ribbon(tr.rgba, tr.add, meshes);
    s.ember = mk(sphere, mat(st === 'A' ? 0xfff0c0 : 0xff9a40, st === 'A' ? 1 : .8, true), meshes); s.ember.scale.setScalar(st === 'A' ? .08 : .045);
    shells.push(s); stats.launched++;
    posAt(s, 0, s.pos); for (const m of meshes) if (!m.userData.ownGeo) m.position.copy(from);   // 尾迹带的顶点本身就是世界坐标，网格位置必须保持 (0,0,0)
    if (muzzle) muzzleFx(from, to, to.y - .5);
    return s;
  }

  function stepShell(s, dt) {
    s.t += dt; const k = Math.min(1, s.t / s.T), k0 = Math.min(k, .97), tail = SHELL_L / 2 + .02;
    posAt(s, k0, s.pos); posAt(s, k0 + .03, s.pos2); s.dir.subVectors(s.pos2, s.pos).normalize(); posAt(s, k, s.pos);
    const face = m => m.lookAt(m.position.x + s.dir.x, m.position.y + s.dir.y, m.position.z + s.dir.z);
    s.body.position.copy(s.pos); face(s.body); s.band.position.copy(s.pos); face(s.band);
    s.ember.position.copy(s.pos).addScaledVector(s.dir, -tail);
    if (s.st === 'A') s.ember.scale.setScalar(.08 * (.85 + .3 * Math.sin(s.t * 70)));
    // 尾迹：两条十字交叉的带
    const w1 = s.w1.crossVectors(s.dir, up); if (w1.lengthSq() < 1e-4) w1.set(1, 0, 0); w1.normalize(); const w2 = s.w2.crossVectors(s.dir, w1).normalize();
    const dk = s.tr.lag / s.T / (NSEG - 1), pa = s.r1.geometry.attributes.position, pb = s.r2.geometry.attributes.position;
    for (let j = 0; j < NSEG; j++) {
      const u = j / (NSEG - 1), P = posAt(s, Math.max(0, k - j * dk), s.tmp).addScaledVector(s.dir, -tail);
      const fl = s.st === 'A' ? .85 + .3 * Math.sin(s.t * 60 + j * 1.7 + s.seed) : 1, hw = s.tr.hw(u, fl);
      const wob = s.st === 'B' ? Math.sin(j * 1.3 + s.seed) * .04 * u : 0, px = P.x + w1.x * wob, py = P.y + w1.y * wob, pz = P.z + w1.z * wob;
      pa.setXYZ(j * 2, px + w1.x * hw, py + w1.y * hw, pz + w1.z * hw); pa.setXYZ(j * 2 + 1, px - w1.x * hw, py - w1.y * hw, pz - w1.z * hw);
      pb.setXYZ(j * 2, px + w2.x * hw, py + w2.y * hw, pz + w2.z * hw); pb.setXYZ(j * 2 + 1, px - w2.x * hw, py - w2.y * hw, pz - w2.z * hw);
    }
    pa.needsUpdate = true; pb.needsUpdate = true;
    return k >= 1;
  }

  // ── 落点：小闪光 + 小火球 + 尘柱(5 团) + 地面冲击尘环 + 碎石 + 焦痕。scale=1 对应一格地块(2 单位)
  function explode(p, scale = 1) {
    const sc = scale, g = p.y - .5, meshes = [], ticks = [];
    const flash = mk(sphere, mat(0xfff1c0, 1, true), meshes); flash.position.copy(p);
    ticks.push(t => { const k = clamp01(t / .14); flash.scale.setScalar((.35 + ease(k) * 1.1) * sc); flash.material.opacity = 1 - k; });
    const fire = mk(sphere, mat(0xff7a1a, .9), meshes); fire.position.copy(p);
    ticks.push(t => { const k = clamp01(t / .4); fire.scale.setScalar((.25 + ease(k) * .7) * sc); fire.material.opacity = .9 * (1 - k * k); });
    const ring = mk(flatRing, mat(0xd8c29c, .7), meshes); ring.position.set(p.x, g + .05, p.z);
    ticks.push(t => { const k = clamp01(t / .5); ring.scale.setScalar((.4 + ease(k) * 2.4) * sc); ring.material.opacity = .7 * (1 - k); });
    const scorch = mk(disc, mat(0x1c1814, 0), meshes); scorch.position.set(p.x, g + .03, p.z); scorch.scale.setScalar(.75 * sc);
    ticks.push(t => { const a = Math.min(1, t * 6), f = t > 1.1 ? 1 - (t - 1.1) / .7 : 1; scorch.material.opacity = .5 * a * Math.max(0, f); });
    for (let i = 0; i < 5; i++) {
      const col = mk(sphere, mat(i < 2 ? 0x8a7a64 : 0x6a645c, 0), meshes), jx = (Math.random() - .5) * .3 * sc, jz = (Math.random() - .5) * .3 * sc, d = i * .06;
      ticks.push(t => { const tt = t - d; if (tt < 0) return; const k = clamp01(tt / 1.1); col.position.set(p.x + jx * (1 + k), g + (.2 + i * .28) * sc + ease(k) * (.5 + i * .12) * sc, p.z + jz * (1 + k)); col.scale.setScalar((.28 + .1 * i) * (1 + 1.6 * ease(k)) * sc); col.material.opacity = .8 * (1 - k) * Math.min(1, tt * 8); });
    }
    for (let i = 0; i < 7; i++) {
      const a = Math.random() * Math.PI * 2, sp = (1.3 + Math.random() * 1.7) * sc, vy = 2.6 + Math.random() * 2, m = mk(box, mat(0x3b342c, 1), meshes); m.scale.setScalar(.1 + Math.random() * .07); m.position.copy(p);
      ticks.push(t => { m.position.set(p.x + Math.cos(a) * sp * t, Math.max(g + .05, p.y + vy * t - 4.8 * t * t), p.z + Math.sin(a) * sp * t); m.material.opacity = Math.max(0, 1 - t / .8); m.rotation.x = t * 9; m.rotation.y = t * 7; });
    }
    anim(1.8, meshes, t => { for (const f of ticks) f(t); });
  }

  function update(dt) {
    for (let i = shells.length - 1; i >= 0; i--) {
      const s = shells[i];
      if (stepShell(s, dt)) { explode(s.to, s.boom ?? 1); stats.landed++; drop(s.meshes); if (s.extra) for (const m of s.extra) scene.remove(m); shells.splice(i, 1); if (s.onLand) s.onLand(); }
    }
    for (let i = anims.length - 1; i >= 0; i--) { const a = anims[i]; a.t += dt; if (a.t >= a.life) { drop(a.meshes); anims.splice(i, 1); } else a.tick(a.t); }
    return shells.length > 0 || anims.length > 0;
  }
  return {launch, explode, update, stats, busy: () => shells.length > 0 || anims.length > 0, setStyle: s => { style = s; }};
}
