# Blender 沙漠（1.98 起）

`gridmarch_desert_pack.glb`：16 个网格（沙丘 6、仙人掌 4、砂岩 3、植物枯木 3），原点底面中心，1 张内嵌调色板，共 3088 面。
接入代码：`src/game/desert-glb.js`（一个 BatchedMesh；沙丘缩到不出沙漠范围；约 30% 的格子有点缀，单位靠近时挤开）。
未做：原说明 §5 的草沙有机边缘（边界仍是方格）。
