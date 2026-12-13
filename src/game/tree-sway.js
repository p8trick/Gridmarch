// 树随风轻摆（1.54）：只在顶点着色器里按高度偏移（树根不动），合批和逐棵的树共用一份材质，不增加绘制调用。
// 风向取云的风向；跟「待机动画」开关走。阴影贴图不跟着摆（省一次阴影重画）。
import * as THREE from 'three';

const U = {uSwayT: {value: 0}, uSwayDir: {value: new THREE.Vector2(.8, .6)}, uSwayAmp: {value: .11}};
export function createSwayMaterial(base) {
  const m = base.clone();
  m.onBeforeCompile = function (shader, renderer) {
    THREE.Material.prototype.onBeforeCompile.call(this, shader, renderer);   // 云影 / 接触阴影的默认注入
    Object.assign(shader.uniforms, U);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uSwayT; uniform vec2 uSwayDir; uniform float uSwayAmp;')
      .replace('#include <project_vertex>', `#include <project_vertex>
{ vec3 sw = (modelMatrix * vec4(transformed, 1.0)).xyz;
  float h = smoothstep(0.15, 1.5, sw.y);                                   // 树根不动，越高摆得越多
  float ph = dot(sw.xz, uSwayDir);
  float gust = 0.65 + 0.35 * sin(uSwayT * 0.6 - ph * 0.45);                // 一阵一阵地顺风扫过
  float s = (sin(uSwayT * 2.1 - ph * 1.3) + 0.3 * sin(uSwayT * 3.7 + sw.x * 2.3 + sw.z * 1.9)) * gust;
  vec3 off = vec3(uSwayDir.x, 0.0, uSwayDir.y) * s * uSwayAmp * h * h;
  mvPosition.xyz += (viewMatrix * vec4(off, 0.0)).xyz;
  gl_Position = projectionMatrix * mvPosition; }`);
  };
  m.customProgramCacheKey = () => 'gm-tree-sway';
  return m;
}
export function swayTick(t, wind) { U.uSwayT.value = t; if (wind != null) U.uSwayDir.value.set(Math.cos(wind), Math.sin(wind)); }
