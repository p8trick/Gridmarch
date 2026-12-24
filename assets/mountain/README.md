# Blender 山脉（1.96 起）

`gridmarch_mountains_pack.glb`：10 个网格，原点在格心贴地，1 张内嵌 64×64 调色板。
- `Mountain_{A,B,C}_{Natural,Occupied}`：单格山；驻扎面 Y = 0.6。
- `Mountain_Bridge_Ridge_{A,B}`：相邻两格山之间的岩脊（原向连 ±X，转 90° 连 ±Z）。
- `Mountain_Core_Valley_{A,B}`：2×2 山块中心的碎岩（高 < 0.6）。
接入代码：`src/game/mountains-glb.js`。积雪走全局着色器（`cloud-fx.js`），不用另换雪地贴图。
