// 现代风格海水测试页（1.31，开发者测试页，不跑冒烟）。
// 目的：看「近几年流行的海水做法」在 55° 正交视角下的效果，和现在战场里的海对比。
//  · 整张地图只有一块平面（2 个三角形），水和陆地都在着色器里画；岸线靠一张「带符号距离场」小图（海里为正、陆地为负）
//  · 颜色：按离岸距离分浅青→蓝→深蓝；两层往不同方向滚动的噪声做出波纹的法线，打光 + 高光闪点
//  · 岸边：贴岸白沫 + 一道道往岸边推的浪带；沙滩上有随潮涨落的湿沙
//  · 两种风格：平滑（连续渐变）/ 卡通色阶（分层上色 + 硬边高光和泡沫），后者更贴近现在的低多边形画风
import * as THREE from 'three';

const $ = id => document.getElementById(id);
const W = 32, H = 20, X0 = -W / 2, Z0 = -H / 2, RES = 8, TW = W / 2 * RES, TH = H / 2 * RES, MAXD = 3;   // 世界 32×20（16×10 格），距离场每格 8 像素

// ---------- 地形：用噪声摆几块陆地（北边一片大陆 + 一座岛 + 西南小半岛 + 两个小礁）----------
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) { const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy, u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy); const a = hash(ix, iy), b = hash(ix + 1, iy), c = hash(ix, iy + 1), d = hash(ix + 1, iy + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }
function land(x, z) {
  const n = vnoise(x * .45, z * .45) * .8 + vnoise(x * 1.1, z * 1.1) * .2;
  if (z < -6.3 + (n - .5) * 3.2) return true;                                            // 北边大陆
  if (Math.hypot((x - 5.2) * .9, z - 2.4) < 3.0 + (n - .5) * 2.4) return true;           // 东边岛
  if (Math.hypot(x + 11.5, (z - 5.6) * 1.1) < 3.1 + (n - .5) * 2.6) return true;         // 西南半岛
  if (Math.hypot(x + 2.2, z - 3.4) < 1.15 + (n - .5) * .9) return true;                  // 小礁
  if (Math.hypot(x - 11.2, z + 2.0) < 1.0 + (n - .5) * .8) return true;                  // 小礁
  return false;
}

// ---------- 带符号距离场（两遍 chamfer + 轻微模糊），存成 8 位，线性过滤 ----------
function buildSdf() {
  const mask = new Uint8Array(TW * TH);
  for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) mask[j * TW + i] = land(X0 + (i + .5) / RES * 2, Z0 + (j + .5) / RES * 2) ? 1 : 0;
  const dt = inside => {   // 到「另一类」像素的距离（像素）
    const INF = 1e6, d = new Float32Array(TW * TH);
    for (let k = 0; k < d.length; k++) d[k] = (mask[k] === inside) ? INF : 0;
    const A = 1, B = 1.4142;
    for (let j = 0; j < TH; j++) for (let i = 0; i < TW; i++) { const k = j * TW + i; let v = d[k];
      if (i > 0) v = Math.min(v, d[k - 1] + A); if (j > 0) { v = Math.min(v, d[k - TW] + A); if (i > 0) v = Math.min(v, d[k - TW - 1] + B); if (i < TW - 1) v = Math.min(v, d[k - TW + 1] + B); } d[k] = v; }
    for (let j = TH - 1; j >= 0; j--) for (let i = TW - 1; i >= 0; i--) { const k = j * TW + i; let v = d[k];
      if (i < TW - 1) v = Math.min(v, d[k + 1] + A); if (j < TH - 1) { v = Math.min(v, d[k + TW] + A); if (i < TW - 1) v = Math.min(v, d[k + TW + 1] + B); if (i > 0) v = Math.min(v, d[k + TW - 1] + B); } d[k] = v; }
    return d;
  };
  const toLand = dt(0), toWater = dt(1), px = 2 / RES;   // dt(0)：水像素到最近陆地的距离；dt(1)：陆地像素到最近水的距离（像素 → 世界单位）
  const sd = new Float32Array(TW * TH);
  for (let k = 0; k < sd.length; k++) sd[k] = mask[k] ? -(Math.min(toWater[k], 60) - .5) * px : (Math.min(toLand[k], 60) - .5) * px;   // 海 +，陆 −
  for (let pass = 0; pass < 2; pass++) { const t = sd.slice(); for (let j = 1; j < TH - 1; j++) for (let i = 1; i < TW - 1; i++) { const k = j * TW + i; sd[k] = (t[k] * 4 + t[k - 1] + t[k + 1] + t[k - TW] + t[k + TW]) / 8; } }
  const out = new Uint8Array(TW * TH);
  for (let k = 0; k < out.length; k++) out[k] = Math.max(0, Math.min(255, Math.round((sd[k] / MAXD * .5 + .5) * 255)));
  const tex = new THREE.DataTexture(out, TW, TH, THREE.RedFormat, THREE.UnsignedByteType);
  tex.magFilter = tex.minFilter = THREE.LinearFilter; tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping; tex.generateMipmaps = false; tex.needsUpdate = true;
  return tex;
}

const VERT = `varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const FRAG = `
precision highp float;
uniform float uTime, uAmp, uCel, uFoam, uSpeed;
uniform sampler2D uSdf; uniform vec4 uBox;
varying vec2 vP;
const float MAXD = ${MAXD.toFixed(1)};
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float fbm(vec2 p){ return vnoise(p) * .6 + vnoise(p * 2.13 + 7.1) * .4; }
float height(vec2 p, float t){ return fbm(p * .55 + vec2(t * .30, t * .17)) * .6 + fbm(p * 1.05 + vec2(-t * .22, t * .27) + 3.7) * .4; }
float sdf(vec2 p){ return (texture2D(uSdf, (p - uBox.xy) / uBox.zw).r * 2. - 1.) * MAXD; }
void main(){
  vec2 p = vP; float t = uTime * uSpeed, d = sdf(p); vec3 c;
  if (d < 0.) {                                                  // 陆地：棋盘草地 + 沙滩边 + 湿沙
    float ck = mod(floor(p.x / 2.) + floor(p.y / 2.), 2.);
    vec3 grass = mix(vec3(.56, .82, .31), vec3(.50, .76, .26), ck);
    float sand = smoothstep(-.46, -.36, d);
    c = mix(grass, vec3(.94, .85, .61), sand);
    float tide = .5 + .5 * sin(uTime * uSpeed * .5);
    c *= 1. - .2 * sand * smoothstep(-.10 - .14 * tide, -.02, d);
    c *= 1. - .10 * smoothstep(-.05, 0., d);
  } else {                                                       // 水
    float e = .07, h0 = height(p, t), hx = height(p + vec2(e, 0.), t) - h0, hz = height(p + vec2(0., e), t) - h0;
    vec3 n = normalize(vec3(-hx / e * uAmp * .42, 1., -hz / e * uAmp * .42));
    vec3 L = normalize(vec3(-.5, .8, -.4)), V = normalize(vec3(0., .82, .57));
    float shade = dot(n, L) * .5 + .5, spec = pow(max(dot(reflect(-L, n), V), 0.), 110.);
    vec3 sh = vec3(.34, .84, .86), mi = vec3(.13, .60, .85), dp = vec3(.05, .34, .70), base;
    if (uCel > .5) { base = mix(sh, mi, smoothstep(.50, .56, d)); base = mix(base, dp, smoothstep(1.55, 1.61, d)); shade = floor(shade * 4. + .5) / 4.; }
    else base = mix(mix(sh, mi, smoothstep(0., .9, d)), dp, smoothstep(.8, 2.6, d));
    c = base * (.76 + .36 * shade);
    float sp = uCel > .5 ? step(.6, spec) : smoothstep(.3, .95, spec);
    c += sp * (.35 + .2 * uAmp) * vec3(1., .98, .9);
    float crest = smoothstep(.60, .72, h0) * smoothstep(.5, 1.2, d);              // 深水处浪峰的淡淡亮纹，随波纹一起漂
    c = mix(c, vec3(.78, .94, 1.), (uCel > .5 ? step(.5, crest) * .22 : crest * .20) * min(uAmp, 1.5));
    if (uFoam > .5) {
      float wob = vnoise(p * 2.6 + vec2(t * .5, -t * .3)) * .14;
      float rim = smoothstep(.20 + wob, .03, d);                                   // 贴岸白沫
      float ph = fract(d * .85 + t * .16 + vnoise(p * 1.2) * .25);                 // 往岸边推的浪带
      float band = smoothstep(.0, .07, ph) * smoothstep(.20, .09, ph) * smoothstep(1.7, .25, d) * (.55 + .45 * vnoise(p * 3. + t));
      float foam = clamp(rim + band * .85, 0., 1.);
      if (uCel > .5) foam = step(.5, foam);
      c = mix(c, vec3(.96, 1., 1.), foam * .92);
    }
  }
  gl_FragColor = vec4(c, 1.);
}`;

// ---------- 场景 ----------
const cv = $('cv'), renderer = new THREE.WebGLRenderer({canvas: cv, antialias: true}); renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
const scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -200, 200);
const PITCH = 55 * Math.PI / 180, YAW = .08 * Math.PI;
const view = {x: 0, z: 0, cells: 6.5};
const uni = {uTime: {value: 0}, uAmp: {value: 1}, uCel: {value: 0}, uFoam: {value: 1}, uSpeed: {value: 1}, uSdf: {value: buildSdf()}, uBox: {value: new THREE.Vector4(X0, Z0, W, H)}};
const geo = new THREE.PlaneGeometry(W, H); geo.rotateX(-Math.PI / 2);
scene.add(new THREE.Mesh(geo, new THREE.ShaderMaterial({uniforms: uni, vertexShader: VERT, fragmentShader: FRAG})));
function place() {
  const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false);
  const vh = view.cells * 2, vw = vh * w / h;
  cam.left = -vw / 2; cam.right = vw / 2; cam.top = vh / 2; cam.bottom = -vh / 2; cam.updateProjectionMatrix();
  const d = new THREE.Vector3(Math.sin(YAW) * Math.cos(PITCH), Math.sin(PITCH), Math.cos(YAW) * Math.cos(PITCH));
  cam.position.set(view.x, 0, view.z).addScaledVector(d, 60); cam.lookAt(view.x, 0, view.z);
}
addEventListener('resize', place);

// ---------- 手势：拖动平移、双指 / 滚轮缩放 ----------
const pts = new Map(); let pinch = 0;
const upp = () => view.cells * 2 / innerHeight;
cv.onpointerdown = e => { cv.setPointerCapture(e.pointerId); pts.set(e.pointerId, [e.clientX, e.clientY]); pinch = 0; };
cv.onpointermove = e => {
  const o = pts.get(e.pointerId); if (!o) return; const nx = e.clientX, ny = e.clientY;
  if (pts.size === 1) {
    const dx = nx - o[0], dy = ny - o[1], k = upp(), r = [Math.cos(YAW), -Math.sin(YAW)], u = [-Math.sin(YAW), -Math.cos(YAW)];
    view.x += -r[0] * dx * k + u[0] * dy * k / Math.sin(PITCH); view.z += -r[1] * dx * k + u[1] * dy * k / Math.sin(PITCH);
  }
  pts.set(e.pointerId, [nx, ny]);
  if (pts.size === 2) { const [a, b] = [...pts.values()], dd = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) view.cells = Math.max(3, Math.min(14, view.cells * pinch / dd)); pinch = dd; }
  place();
};
cv.onpointerup = cv.onpointercancel = e => { pts.delete(e.pointerId); pinch = 0; };
cv.onwheel = e => { e.preventDefault(); view.cells = Math.max(3, Math.min(14, view.cells * Math.exp(e.deltaY * .001))); place(); };

// ---------- 控件 ----------
const opt = {cel: 0, amp: 1, foam: 1, speed: 1, pause: 0};
const AMPS = [[.5, '动感 弱'], [1, '动感 中'], [1.8, '动感 强']];
const bar = $('bar');
function btn(label, fn) { const b = document.createElement('button'); b.onclick = () => { fn(b); }; b.textContent = label; bar.appendChild(b); return b; }
const bStyle = btn('风格：平滑', b => { opt.cel ^= 1; uni.uCel.value = opt.cel; b.textContent = '风格：' + (opt.cel ? '卡通色阶' : '平滑'); });
let ai = 1; btn(AMPS[1][1], b => { ai = (ai + 1) % 3; uni.uAmp.value = AMPS[ai][0]; b.textContent = AMPS[ai][1]; });
btn('泡沫：开', b => { opt.foam ^= 1; uni.uFoam.value = opt.foam; b.textContent = '泡沫：' + (opt.foam ? '开' : '关'); });
const SPEEDS = [[.5, '流速 慢'], [1, '流速 中'], [2, '流速 快']]; let si = 1;
btn(SPEEDS[1][1], b => { si = (si + 1) % 3; uni.uSpeed.value = SPEEDS[si][0]; b.textContent = SPEEDS[si][1]; });
btn('暂停', b => { opt.pause ^= 1; b.classList.toggle('on', !!opt.pause); });
btn('返回测试页', () => { location.href = './units-terrain.html' + location.search; });

// ---------- 循环 + 帧率 ----------
const hud = $('hud'); let last = performance.now(), acc = 0, frames = 0, fps = 0, simT = 0;
function loop(now) {
  const dt = Math.min(.1, (now - last) / 1000); last = now; if (!opt.pause) simT += dt; uni.uTime.value = simT;
  acc += dt; frames++; if (acc >= .5) { fps = frames / acc; acc = 0; frames = 0; hud.innerHTML = `<b>现代海水</b>：水面 + 陆地共 <b>2</b> 个三角形<br>当前战场里的水面约 <b>5.5 万</b>（海）+ <b>6 万</b>（河）个<br>帧率 <b>${Math.round(fps)}</b>（连续渲染）`; }
  renderer.render(scene, cam); requestAnimationFrame(loop);
}
place(); requestAnimationFrame(loop);
