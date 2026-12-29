# Gridmarch (《方寸战线》) — Medium Tank Assets v1.0

Stylized hard-edge low-poly **Medium Tank (中型坦克)** asset pack ready for Three.js r170 and `glb-lite.js`.

## 1. Files Included

| File | Description | Size / Details |
| --- | --- | --- |
| `medium_tank_lod0.glb` | LOD0 (Armory 360° close-up / close tactical) | **10,452 tris**, 4 meshes (`tank_hull` 6,648 + `tank_turret` 2,336 + `tank_barrel` 296 + `tank_mg` 1,172), 1 shared material `Mat_MediumTank` |
| `medium_tank_lod1.glb` | LOD1 (55° tactical mid-range) | **7,396 tris** (`-29.2%`), 4 meshes (`tank_hull` 4,824 + `tank_turret` 1,728 + `tank_barrel` 160 + `tank_mg` 684), 1 shared material `Mat_MediumTank` |
| `medium_tank_lod2.glb` | LOD2 (55° far-range / large formations) | **5,100 tris** (`-51.2%`), 4 meshes (`tank_hull` 3,620 + `tank_turret` 952 + `tank_barrel` 128 + `tank_mg` 400), 1 shared material `Mat_MediumTank` |
| `tex_medium_tank_desert.png` | Desert faction `64×64` (`4×4` grid) palette PNG *(embedded default)* | `#C2A76E` / `#AD915A` / `#8B7344` / `#6E5B37` |
| `tex_medium_tank_arctic.png` | Arctic (Blue) faction `64×64` palette PNG *(high-contrast `#8AC0D8` ice-blue optics)* | `#7296BF` / `#5A7EA6` / `#446387` / `#314A69` |
| `tex_medium_tank_crimson.png` | Crimson (Red) faction `64×64` palette PNG | `#BD625A` / `#A44E46` / `#823B35` / `#612B27` |
| `tex_medium_tank_jungle.png` | Jungle (Green) faction `64×64` palette PNG | `#839664` / `#6F8252` / `#55683D` / `#3E4E2D` |
| `README_ASSETS.md` | This integration guide | — |

## 2. Coordinate, Scale & `glb-lite.js` Spec

- **World Scale**: `1` Blender unit = `1` Three.js world unit (board tile = `2.00 × 2.00`, Infantry benchmark `H = 1.8000`).
- **Locked Bounds (glTF Y-up, identical across LOD0/1/2)**:
  - **Length (`Z`)**: `1.8500` (`Z ∈ [-0.9250, +0.9250]`, front & muzzle facing **`+Z`**)
  - **Width (`X`)**: `1.0073` (`X ∈ [-0.5036, +0.5036]`)
  - **Height (`Y`)**: `1.0429` to twin whip antenna tips (`Y ∈ [0.0000, +1.0429]`, flush ground contact `Y_min = 0.0000`)
- **Pure Core glTF 2.0**:
  - `extensionsUsed = []` (NO Draco, NO KHR extensions, NO cameras, NO lights, NO animations)
  - Strict `scale = [1, 1, 1]` on all nodes (`badScale = 0`)
  - **4 Draw Calls / 1 Shared Material (`Mat_MediumTank`)**: `roughness = 0.78`, `metalness = 0.08`, `side = THREE.FrontSide` (`doubleSided: false`), flat-shaded geometry normals (`has_custom_normals = False`), `NearestFilter` (`magFilter = 9728`), zero `COLOR_0` vertex colors, `100%` watertight (`boundary = 0`, `non_manifold = 0`).

## 3. Node Hierarchy & Runtime Controls (Turret Yaw / Gun Recoil / MG Swivel)

All three LOD files (`medium_tank_lod0.glb`, `medium_tank_lod1.glb`, `medium_tank_lod2.glb`) share **100% identical node names, parent-child hierarchy, and local pivots**:

```text
tank_hull                      loc ( 0.00000,  0.00000,  0.00000)
└── tank_turret                loc ( 0.00000, +0.43560, -0.06148)
    ├── tank_barrel            loc ( 0.00000, +0.10146, +0.33408)
    └── tank_mg                loc (-0.07012, +0.22147, -0.02028)
```

> - **360° Zero-Collision Yaw**: `tank_turret` origin is centered on the circular turret ring and BVH-verified every 5° across full 360° rotation with zero clipping against `tank_hull`.
> - **Clean Horizontal Gun Recoil**: `tank_barrel` has a straight cylindrical slide shaft nested inside the stationary armored breech sleeve on `tank_turret` — sliding `tank_barrel.position.z` backward (`-Z`) up to `0.11` units produces crisp firing recoil with zero clipping.
> - **Fixed Tracks & Wheels**: Merged into `tank_hull` for optimal mobile draw-call budget (4 draw calls total per tank).

### Three.js Turret, Recoil & MG Control

```js
const BARREL_REST_Z = 0.33408; // exact glTF local Z of tank_barrel
const MAX_RECOIL = 0.10;       // safe clip-free stroke inside breech sleeve

export function updateMediumTankRig(root, { turretYawRad = 0, recoil01 = 0, mgYawRad = 0 }) {
  const turret = root.getObjectByName('tank_turret');
  const barrel = root.getObjectByName('tank_barrel');
  const mg     = root.getObjectByName('tank_mg');

  if (turret) turret.rotation.y = turretYawRad;
  if (barrel) barrel.position.z = BARREL_REST_Z - THREE.MathUtils.clamp(recoil01, 0, 1) * MAX_RECOIL;
  if (mg)     mg.rotation.y     = mgYawRad;
}
```

## 4. Four-Faction Runtime Skinning (`NearestFilter`)

All 4 faction palettes share the exact same `64×64` (`4×4` cell) UV layout (`8.0 px` cell-center margin, zero sampling bleed). `tex_medium_tank_desert.png` is embedded in the GLBs as default; swap `material.map` at runtime for other factions:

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

// Swap on shared Mat_MediumTank across all 4 meshes:
// tex_medium_tank_desert.png | tex_medium_tank_arctic.png
// tex_medium_tank_crimson.png | tex_medium_tank_jungle.png
mat.map = factionTex;
mat.needsUpdate = true;
```

## 5. VFX Anchors (glTF Local Space)

| Anchor | Parent Node | glTF Local `(x, y, z)` | World at Rest `(x, y, z)` | Usage |
| --- | --- | --- | --- | --- |
| **Main Gun Muzzle** | `tank_barrel` | `( 0.0000,  0.0000, +0.6524)` | `( 0.0000, +0.5371, +0.9250)` | Cannon muzzle flash, smoke ring, shell spawn (moves automatically with yaw & recoil) |
| **Heavy MG Muzzle** | `tank_mg` | `( 0.0000, +0.1027, +0.3569)` | `(-0.0701, +0.7598, +0.2751)` | Anti-infantry tracer & muzzle spark (follows turret + independent MG swivel) |
| **Rear Exhaust Left** | `tank_hull` | `(-0.1912, +0.3515, -0.9023)` | `(-0.1912, +0.3515, -0.9023)` | Left rear engine louver idle/drive exhaust puff |
| **Rear Exhaust Right** | `tank_hull` | `(+0.1913, +0.3515, -0.9023)` | `(+0.1913, +0.3515, -0.9023)` | Right rear engine louver idle/drive exhaust puff |
