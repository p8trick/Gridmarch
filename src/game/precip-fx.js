// 1.62 雨雪画面（只做画面，不影响规则）：世界坐标里循环下落的实例化小片；雨 = 斜雨丝 + 地面水花圈，雪 = 三种大小的飘雪；外加一层很淡的整屏色调。
import * as THREE from 'three';
const BOX = 48, TOP = 11;
const VERT = `
attribute vec4 seed; uniform float uT, uKind, uMode; uniform vec3 uC; uniform vec2 uRes; varying vec2 vUv; varying float vA;
void main(){
  vUv = position.xy;
  vec2 xz = mod(seed.xy * ${BOX}.0 - uC.xz, ${BOX}.0) - ${BOX}.0 * .5 + uC.xz;
  float snow = step(1.5, uKind), speed = mix(13.0, 1.5, snow) * (.8 + .4 * seed.w);
  float k = fract(seed.z + uT * speed / ${TOP}.0), y = ${TOP}.0 * (1.0 - k);
  vec3 p = vec3(xz.x, y, xz.y), vel = vec3(1.9, -13.0, .8);
  vec2 px = 2.0 / uRes, off;
  if (uMode > .5) {                       // 地面水花：小圈扩散后消失
    float c = fract(seed.z + uT * (1.3 + seed.w)), r = .025 + .12 * c;
    vA = (1.0 - c) * .45;
    vec2 jit = fract(seed.xy * 91.7 + floor(seed.z + uT * (1.3 + seed.w)) * .371) * 3.0;
    gl_Position = projectionMatrix * viewMatrix * vec4(p.x + jit.x + position.x * r, .06, p.z + jit.y + position.y * r, 1.0);
    return;
  }
  if (snow > .5) p.xz += vec2(sin(uT * (.7 + seed.w) + seed.x * 40.0), cos(uT * (.5 + seed.z) + seed.y * 40.0)) * .45 + vec2(.35, .12) * y;
  else p.xz -= vel.xz / vel.y * -y;
  vec4 c0 = projectionMatrix * viewMatrix * vec4(p, 1.0);
  if (snow > .5) {
    float size = (seed.w < .6 ? 2.4 : seed.w < .9 ? 3.8 : 5.6) * uRes.y / 804.0;
    off = position.xy * size; vA = .65 + .35 * seed.z;
  } else {
    vec4 c1 = projectionMatrix * viewMatrix * vec4(p - normalize(vel) * (.55 + .5 * seed.x), 1.0);
    vec2 d = (c0.xy - c1.xy) * uRes * .5; vec2 n = normalize(vec2(-d.y, d.x));
    off = n * position.x * 1.1 * uRes.y / 804.0 + d * (position.y * .5 - .5);
    vA = .28 + .38 * seed.w;
  }
  vA *= smoothstep(0.0, .08, k) * smoothstep(1.0, .92, k);
  gl_Position = vec4(c0.xy + off * px * c0.w, c0.zw);
}`;
const FRAG = `
uniform float uKind, uMode; varying vec2 vUv; varying float vA;
void main(){
  float a = vA;
  if (uMode > .5) { float r = length(vUv); a *= smoothstep(.45, .7, r) * smoothstep(1.0, .8, r); }
  else if (uKind > 1.5) a *= smoothstep(1.0, .35, length(vUv));
  else a *= (1.0 - abs(vUv.x)) * (.35 + .65 * (vUv.y * .5 + .5));
  if (a < .01) discard;
  gl_FragColor = vec4(uKind > 1.5 ? vec3(.97, .98, 1.0) : vec3(.80, .88, 1.0), a);
}`;
export function createPrecip({scene}) {
  const U = {uT: {value: 0}, uKind: {value: 0}, uC: {value: new THREE.Vector3()}, uRes: {value: new THREE.Vector2(874, 402)}};
  const layer = (n, mode, order) => {
    const g = new THREE.InstancedBufferGeometry(), q = new THREE.PlaneGeometry(2, 2), s = new Float32Array(n * 4);
    let r = 1234567 + mode; for (let i = 0; i < s.length; i++) { r = (r * 16807) % 2147483647; s[i] = r / 2147483647; }
    g.index = q.index; g.setAttribute('position', q.getAttribute('position')); g.setAttribute('seed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n;
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({uniforms: {...U, uMode: {value: mode}}, vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide}));
    m.frustumCulled = false; m.renderOrder = order; m.visible = false; m.raycast = () => {}; scene.add(m); return m;
  };
  const drops = layer(4200, 0, 1001), splash = layer(700, 1, 1000);
  const tint = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({uniforms: {uCol: {value: new THREE.Vector4()}}, vertexShader: 'void main(){ gl_Position = vec4(position.xy, 0.0, 1.0); }', fragmentShader: 'uniform vec4 uCol; void main(){ gl_FragColor = uCol; }', transparent: true, depthTest: false, depthWrite: false}));
  tint.frustumCulled = false; tint.renderOrder = 999; tint.visible = false; tint.raycast = () => {}; scene.add(tint);
  let kind = 0;
  return {
    setMode(mode) { kind = mode === 'rain' ? 1 : mode === 'snow' ? 2 : 0; U.uKind.value = kind; drops.geometry.instanceCount = kind === 2 ? 4200 : 2200; tint.material.uniforms.uCol.value.set(...(kind === 2 ? [.82, .87, .95, .10] : [.10, .17, .30, .10])); },
    tick(t) { U.uT.value = t % 3600; return kind > 0; },
    begin(camera, center, renderer) { if (!kind) return; U.uC.value.copy(center); renderer.getDrawingBufferSize(U.uRes.value); drops.visible = tint.visible = true; splash.visible = kind === 1; },
    end() { drops.visible = tint.visible = splash.visible = false; },
  };
}
