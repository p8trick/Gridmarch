// 树随风轻摆（1.54，1.55 改）：只在顶点着色器里整棵树从树根顺风微倾（1.54 逐顶点摆动像水波，别改回去），合批和逐棵的树共用一份材质，不增加绘制调用。
// 风向取云的风向；跟「待机动画」开关走。阴影贴图不跟着摆（省一次阴影重画）。
import * as THREE from 'three';

const U = {uSwayT: {value: 0}, uSwayDir: {value: new THREE.Vector2(.8, .6)}, uSwayAmp: {value: .03}};
export function createSwayMaterial(base) {
  const m = base.clone();
  m.onBeforeCompile = function (shader, renderer) {
    THREE.Material.prototype.onBeforeCompile.call(this, shader, renderer);   // 云影 / 接触阴影的默认注入
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayT; uniform vec2 uSwayDir; uniform float uSwayAmp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec3 sw = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float ph = dot(sw.xz, uSwayDir) * 0.15;                                  // 相位随位置变得极慢：同一树冠内几乎一致，不起波纹
  float t = uSwayT - ph * 2.0;
  float gust = smoothstep(0.15, 0.85, 0.6 * sin(t * 0.55) + 0.5 * sin(t * 0.23 + 1.7));   // 阵风：之间有完全静止的时候
  float lean = gust * (1.0 + 0.25 * sin(t * 3.4));                          // 只顺风倾、轻轻回弹，不来回摆
  vec3 off = vec3(uSwayDir.x, 0.0, uSwayDir.y) * lean * uSwayAmp * max(sw.y, 0.0);        // 按高度线性倾斜：树形不变
  mvPosition.xyz += (viewMatrix * vec4(off, 0.0)).xyz;
  gl_Position = projectionMatrix * mvPosition; }`);
  };
  m.customProgramCacheKey = () => 'gm-tree-sway';
  return m;
}
export function swayTick(t, wind) { U.uSwayT.value = t; if (wind != null) U.uSwayDir.value.set(Math.cos(wind), Math.sin(wind)); }
