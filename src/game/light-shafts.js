// 1.48 云缝光束（上帝之光）：从云缝斜着照下来的暖色光束 + 地面光斑 + 光束里缓缓上飘的亮点。
//  · 光束位置由云场决定：在「宽尺度云层很密、但局部有缺口」的地方（cloudAt().beam 高）生出，随风向漂（和云影同速），云缝合上了就淡出；
//  · 每道光束是一条沿太阳方向的细长面片（始终朝向相机的宽度方向），加法混合、不写深度（被建筑 / 地面正常遮挡）；
//  · 只在主画面那一次 render 里显示（兵工厂转台 / 详细面板用同一个场景，begin / end 开关）；缩得很近时淡出，显示范围时减弱。
import * as THREE from 'three';
import {cloudAt, weather} from './cloud-fx.js';

const VERT = `uniform vec3 uBase, uAxis; uniform float uLen, uWid; varying vec2 vUv;
void main(){ vUv = uv; vec3 toCam = normalize(cameraPosition - uBase); vec3 right = normalize(cross(uAxis, toCam));
  vec3 wp = uBase + uAxis * (uv.y * uLen) + right * ((uv.x - .5) * uWid); gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0); }`;
const FRAG = `uniform float uTime, uStrength, uSeed; uniform vec3 uGlobal; varying vec2 vUv;
float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7)) + uSeed) * 43758.5453); }
void main(){
  float u = vUv.x, v = vUv.y;
  float across = exp(-pow((u - .5) / .21, 2.0)) + .38 * exp(-pow((u - .5) / .50, 2.0));   // 光束芯 + 一圈柔和光晕
  float along = smoothstep(.0, .12, v) * (1.0 - smoothstep(.40, 1.0, v));
  float stripe = .80 + .20 * sin(u * 22.0 + uSeed * 6.0 + uTime * .30) * sin(u * 8.5 - uTime * .17 + uSeed);
  float breathe = .90 + .10 * sin(uTime * .9 + uSeed * 9.0);
  float a = across * along * stripe * breathe;
  float motes = 0.0;
  for (int L = 0; L < 2; L++) {
    float fl = float(L);
    vec2 g = vec2(u * (7.0 + fl * 4.0), v * (16.0 + fl * 9.0) - uTime * (.22 + fl * .15));
    vec2 id = floor(g), f = fract(g) - .5;
    float h = hash(id + fl * 17.0), h2 = hash(id + 3.7 + fl * 9.0);
    vec2 off = (vec2(h, h2) - .5) * .55;
    float d = length(f - off);
    float tw = .55 + .45 * sin(uTime * (2.0 + h * 3.0) + h * 40.0);
    motes += step(.60, h2) * smoothstep(.11 + fl * .02, .0, d) * tw;
  }
  float al = (a * .56 + motes * across * along * .85) * uStrength * uGlobal.x;
  gl_FragColor = vec4(vec3(1.0, .88, .62), al);
}`;
const SPOT_FRAG = `uniform float uStrength; uniform vec3 uGlobal; varying vec2 vUv;
void main(){ float d = clamp(length(vUv - .5) * 2.0, 0.0, 1.0); float a = pow(1.0 - d, 1.4) * uStrength * uGlobal.x * .26; gl_FragColor = vec4(vec3(1.0, .90, .66), a); }`;
const SPOT_VERT = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const smooth = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const SHAFT_GAIN = (/[?&]shaft=([\d.]+)/.exec(typeof location !== 'undefined' ? location.search : '') || [])[1];   // 调试 / 真机调强弱：&shaft=0.6（默认 1，0 = 没有光束）
const GAIN = SHAFT_GAIN !== undefined ? +SHAFT_GAIN : 1;
const GLOBAL = {value: new THREE.Vector3(1, 0, 0)};   // x = 总强度（缩放淡出 × 显示范围时减弱）；所有光束共用

export class LightShafts {
  constructor(scene, sunDir, {max = 12, bounds = null} = {}) {
    this.boundsFn = bounds; this.box = null;   // 棋盘范围（世界坐标，第一次用到时取）：光束只生在棋盘上，漂出棋盘就淡出
    this.group = new THREE.Group(); this.group.name = 'light_shafts'; this.group.visible = false; scene.add(this.group);
    this.axis = sunDir.clone().normalize();   // 从地面指向太阳
    this.max = max; this.items = []; this.cam = null; this.lastT = null; this.n = 0;
    this.geo = new THREE.PlaneGeometry(1, 1); this.spotGeo = new THREE.PlaneGeometry(1, 1);
  }
  // 主画面渲染前：记下相机对准的地面点 / 视距；有光束时才显示
  begin(camera, cells, dimF) {
    if (weather.mode === 'off') { this.group.visible = false; return; }
    const m = camera.matrixWorld.elements, ox = m[12], oy = m[13], oz = m[14], fx = -m[8], fy = -m[9], fz = -m[10];
    if (fy < -1e-3) { const t = -oy / fy; this.cam = {cx: ox + fx * t, cz: oz + fz * t, cells}; }
    GLOBAL.value.x = smooth(5.5, 8.5, cells) * dimF * GAIN;   // 视距近于约 6 格时光束淡出（太大、太抢）
    this.group.visible = this.items.some(i => i.s > .01);
  }
  end() { this.group.visible = false; }
  active() { return weather.mode !== 'off' && (this.items.length > 0 || weather.master > .004); }
  _inside(x, z, m = 1.0) { if (!this.box && this.boundsFn) this.box = this.boundsFn(); const b = this.box; return !b || (x > b.min.x + m && x < b.max.x - m && z > b.min.z + m && z < b.max.z - m); }
  _spawn(t) {
    const c = this.cam; if (!c) return false; const R = c.cells * 1.05 + 2; let best = null, bs = 0;
    for (let i = 0; i < 28; i++) {
      const ang = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * R, x = c.cx + Math.cos(ang) * r, z = c.cz + Math.sin(ang) * r;
      if (!this._inside(x, z, 1.5) || this.items.some(o => Math.hypot(o.x - x, o.z - z) < 4.0)) continue;
      const here = cloudAt(x, z); if (here.beam < .45) continue;
      let sh = 0; for (let k = 0; k < 4; k++) sh += cloudAt(x + Math.cos(k * 1.57) * 2.6, z + Math.sin(k * 1.57) * 2.6).shade; sh /= 4;   // 周围要有云影（有对比才像光束）
      const score = here.beam * (.4 + sh) + Math.random() * .1; if (score > bs) { bs = score; best = {x, z}; }
    }
    if (!best) return false;
    const wid = 2.8 + Math.random() * 1.8, len = 15 + Math.random() * 3, seed = Math.random() * 100;
    const mat = new THREE.ShaderMaterial({vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
      uniforms: {uBase: {value: new THREE.Vector3(best.x, .03, best.z)}, uAxis: {value: this.axis}, uLen: {value: len}, uWid: {value: wid}, uTime: {value: t}, uStrength: {value: 0}, uSeed: {value: seed}, uGlobal: GLOBAL}});
    const mesh = new THREE.Mesh(this.geo, mat); mesh.frustumCulled = false; mesh.renderOrder = 10; mesh.raycast = () => {}; mesh.castShadow = false; mesh.receiveShadow = false;
    const smat = new THREE.ShaderMaterial({vertexShader: SPOT_VERT, fragmentShader: SPOT_FRAG, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: {uStrength: {value: 0}, uGlobal: GLOBAL}});
    const spot = new THREE.Mesh(this.spotGeo, smat); spot.rotation.x = -Math.PI / 2; spot.scale.set(wid * 2.2, wid * 2.2, 1); spot.position.set(best.x, .05, best.z); spot.frustumCulled = false; spot.renderOrder = 9; spot.raycast = () => {};
    this.group.add(mesh, spot);
    this.items.push({mesh, spot, mat, smat, x: best.x, z: best.z, s: 0, age: 0, life: 14 + Math.random() * 22, dying: false, low: 0});
    return true;
  }
  _drop(it) { this.group.remove(it.mesh, it.spot); it.mat.dispose(); it.smat.dispose(); }
  // 每次云影时钟推进（约 30 次/秒）调用：光束随风漂、按云缝淡入淡出、不足就补、多了就收
  update(t) {
    const dt = this.lastT === null ? 0 : Math.max(0, Math.min(.5, t - this.lastT)); this.lastT = t;
    const w = weather.info(), on = weather.mode !== 'off' && w.master > .01 && this.cam;
    const beamK = on ? Math.max(0, Math.min(1, w.beam / .2)) : 0, want = beamK < .12 ? 0 : Math.round(2 + beamK * 8);
    const vx = Math.cos(w.wind || 0) * (w.speed || 0) * 2, vz = Math.sin(w.wind || 0) * (w.speed || 0) * 2;
    const live = this.items.filter(i => !i.dying).length;
    if (on && live < want && this.items.length < this.max && (this.n++ % 4 === 0)) this._spawn(t);   // 总数（含渐隐中的）封顶
    const fade = 1 - Math.exp(-dt / 1.1);
    for (const it of this.items) {
      it.x += vx * dt; it.z += vz * dt; it.age += dt;
      let tgt = 0;
      if (on && !it.dying) {
        tgt = Math.max(0, Math.min(1, cloudAt(it.x, it.z).beam * 1.5 - .1));
        if (it.age > it.life || (tgt < .08 && it.age > 2.5) || !this._inside(it.x, it.z, 1.5) || Math.hypot(it.x - this.cam.cx, it.z - this.cam.cz) > this.cam.cells * 1.5 + 5) it.dying = true;
        if (live > want + 1 && it.age > 4) it.dying = true;
      }
      if (it.dying || !on) tgt = 0;
      it.s += (tgt - it.s) * fade;
      it.mat.uniforms.uBase.value.set(it.x, .03, it.z); it.mat.uniforms.uTime.value = t; it.mat.uniforms.uStrength.value = it.s * (.5 + .5 * beamK); it.smat.uniforms.uStrength.value = it.s * (.5 + .5 * beamK);
      it.spot.position.set(it.x, .05, it.z);
    }
    for (let i = this.items.length - 1; i >= 0; i--) { const it = this.items[i]; if ((it.dying || !on) && it.s < .015) { this._drop(it); this.items.splice(i, 1); } }
    return this.items.length > 0;
  }
  info() { return {count: this.items.length, live: this.items.filter(i => !i.dying).length, strengths: this.items.map(i => +i.s.toFixed(2))}; }
}
