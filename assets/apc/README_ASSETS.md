# Gridmarch (《方寸战线》) — Armored Transport Vehicle (APC) Assets v1.0

Stylized hard-edge low-poly 6×6 Armored Transport Vehicle (装甲运输车 / APC) ready for Three.js r170 and `glb-lite.js`.

## 1. Files Included

| File | Description | Size / Details |
| --- | --- | --- |
| `apc_lod0.glb` | LOD0 (Armory 360° close-up / close tactical) | **8,244 tris**, 3 meshes (`apc_hull` 8,092 + `rear_door_left` 76 + `rear_door_right` 76), 1 shared material `Mat_APC` |
| `apc_lod1.glb` | LOD1 (55° tactical mid-range) | **4,954 tris** (`-39.9%`), 3 meshes (`apc_hull` 4,802 + `rear_door_left` 76 + `rear_door_right` 76), 1 shared material `Mat_APC` |
| `apc_lod2.glb` | LOD2 (55° far-range / large squads) | **3,404 tris** (`-58.7%`), 3 meshes (`apc_hull` 3,332 + `rear_door_left` 36 + `rear_door_right` 36), 1 shared material `Mat_APC` |
| `tex_apc_desert.png` | Desert faction `64×64` (`4×4` grid) palette PNG *(embedded default)* | `#AD915A` / `#8B7344` / `#6E5B37` |
| `tex_apc_arctic.png` | Arctic (Blue) faction `64×64` palette PNG *(high-contrast `#9ACBE0` ice-blue glass)* | `#5A7EA6` / `#446387` / `#314A69` |
| `tex_apc_crimson.png` | Crimson (Red) faction `64×64` palette PNG | `#A44E46` / `#823B35` / `#612B27` |
| `tex_apc_jungle.png` | Jungle (Green) faction `64×64` palette PNG | `#6F8252` / `#55683D` / `#3E4E2D` |
| `README_ASSETS.md` | This integration guide | — |

## 2. Coordinate, Scale & `glb-lite.js` Spec

- **World Scale**: `1` Blender unit = `1` Three.js world unit (board tile = `2.00 × 2.00`).
- **Locked Bounds (glTF Y-up, identical across LOD0/1/2)**:
  - **Length (`Z`)**: `1.7500` (`Z ∈ [-0.8750, +0.8750]`, front facing **`+Z`**, satisfies `<= DOCK_UNIT_MAX = 1.75` for Dockyard/Airport entry without runtime downscaling)
  - **Width (`X`)**: `0.7888` across side mirrors (`X ∈ [-0.3944, +0.3944]`, tire span `0.7316`)
  - **Height (`Y`)**: `0.8166` to observation cupola / `0.9419` to antenna tips (`Y ∈ [0.0000, +0.9419]`, flush ground contact `Y_min = 0.0000`)
- **Pure Core glTF 2.0**:
  - `extensionsUsed = []` (NO Draco, NO KHR extensions, NO cameras, NO lights, NO animations)
  - Strict `scale = [1, 1, 1]` on all nodes (`badScale = 0`)
  - Single `MeshStandardMaterial` (`Mat_APC`): `roughness = 0.78`, `metalness = 0.08`, `side = THREE.FrontSide` (`doubleSided: false`), flat-shaded geometry normals (`has_custom_normals = False`), `NearestFilter` (`magFilter = 9728`), zero `COLOR_0` vertex colors.

## 3. Node Hierarchy & Rear Door Animation (`setDoors`)

All three LOD files (`apc_lod0.glb`, `apc_lod1.glb`, `apc_lod2.glb`) share **100% identical node names, hierarchy, and coaxial hinge pivots**:

```text
apc_hull                       loc ( 0.00000,  0.00000,  0.00000)
├── rear_door_left             loc (+0.21946, +0.28963, -0.85695)
└── rear_door_right            loc (-0.21946, +0.28963, -0.85695)
```

> Note: Wheels are fixed (merged into `apc_hull`, no wheel animation required at 5-tile tactical distance). Rear cargo bay is a clean dark hollow cavity visible when doors swing open during infantry embark/disembark.

### Three.js Door Open/Close Control (`0..1`)

```js
// t = 0 (closed) .. 1 (open 108 deg; total length open ~1.96 < 2.00 tile)
const MAX_DOOR_RAD = THREE.MathUtils.degToRad(108); // 1.88496 rad

export function setApcDoors(root, t) {
  const k = THREE.MathUtils.clamp(t, 0, 1);
  const doorL = root.getObjectByName('rear_door_left');
  const doorR = root.getObjectByName('rear_door_right');
  if (doorL) doorL.rotation.y = -k * MAX_DOOR_RAD; // swings outward (+X side)
  if (doorR) doorR.rotation.y = +k * MAX_DOOR_RAD; // swings outward (-X side)
}
```

## 4. Four-Faction Runtime Skinning (`NearestFilter`)

All 4 faction palettes share the exact same `64×64` (`4×4` cell) UV layout (minimum UV border margin `>= 7.0 px` to prevent mobile GPU sampling bleed). `tex_apc_desert.png` is embedded in the GLBs as default; swap `material.map` at runtime for other factions:

```js
function loadFactionTexture(url) {
  const tex = new THREE.TextureLoader().load(url);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return tex;
}

// Apply to cloned/per-faction material on apc_hull + doors:
// tex_apc_desert.png | tex_apc_arctic.png | tex_apc_crimson.png | tex_apc_jungle.png
mat.map = factionTex;
mat.needsUpdate = true;
```

## 5. VFX Anchors (glTF Local Space)

| Anchor | glTF Local `(x, y, z)` | Usage |
| --- | --- | --- |
| **Idle Exhaust Smoke** | `(-0.2300, +0.1600, -0.7800)` | Rear-left underbody exhaust puff behind rear axle (clear of tires and bumper) |
| **Infantry Embark Entry** | `( 0.0000, +0.0000, -1.0500)` | Ground staging point just behind open twin rear doors |
