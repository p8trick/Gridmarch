# Gridmarch (《方寸战线》) — Headquarters (HQ) Three.js Asset Pack (v1.0, 2×2 Tile)

## 1. Scale, Tile Alignment & Coordinate Standard
- **Tile Grid**: Designed for **`2.00 × 2.00`** world-unit board tiles (`X ∈ [-1.00, +1.00]`, `Z ∈ [-1.00, +1.00]`), sitting directly on the map's ground plane (`Y = 0.0000`, no raised slab to prevent unit foot clipping).
- **Orientation**: glTF **Y-up**, front grand double doors & stairs facing **`+Z`**, origin centered at the `2×2` tile center on the ground (`(0, 0, 0)`).
- **Transforms**: Strict `scale = [1, 1, 1]` on every node (`badScale = 0`).
- **Rendering Budget**:
  - **Total Draw Calls per HQ**: **`3` Draw Calls** (`1` for `hq.glb` + `2` for `hq_props.glb`, dropping to **`1` Draw Call** when front props are hidden during unit occupation).
  - **Shared Material & Texture**: All meshes share **`Mat_Gridmarch_HQ`** (`MeshStandardMaterial`) and a single **`64×64` `NearestFilter (9728)`** compact palette PNG (`extensionsUsed = []`).
  - **Geometry Health**: 100% hard-edge flat-shaded watertight geometry (`non_manifold = 0`, `boundary = 0`, `degenerate = 0`).
  - **No LODs Needed**: Only 2–4 HQs exist on a map (`2,572` tris combined per HQ), so a single crisp asset tier avoids LOD popping and redundant downloads.

## 2. Files Included
| File | Meshes / Draw Calls | Tris | Notes |
| --- | :---: | ---: | --- |
| `hq.glb` | 1 (`HQ_Building`) | 2,140 | Main HQ building + left Satcom radar dish + right twin-whip comms tower (default embedded: `tex_hq_arctic.png`) |
| `hq_props.glb` | 2 (`HQ_Props_L`, `HQ_Props_R`) | 432 (`216` + `216`) | Symmetrical sleek L-walls + 4 organic-asymmetric tiered low-poly pine trees; each side has its own ground-center pivot (`Y = 0`) for smooth push-apart or hide |
| `tex_hq_arctic.png` | — | — | `64×64` `NearestFilter` palette — **Arctic Steel-Blue** (exact Infantry RGB: `#5A7EA6 / #314A69 / #446387`) |
| `tex_hq_desert.png` | — | — | `64×64` `NearestFilter` palette — **Desert Khaki-Gold** (exact Infantry RGB: `#AD915A / #6E5B37 / #8B7344`) |
| `tex_hq_crimson.png` | — | — | `64×64` `NearestFilter` palette — **Crimson Tactical Red** (exact Infantry RGB: `#A44E46 / #612B27 / #823B35`) |
| `tex_hq_jungle.png` | — | — | `64×64` `NearestFilter` palette — **Jungle Olive-Green** (exact Infantry RGB: `#6F8252 / #3E4E2D / #55683D`) |

> **No Neutral HQ**: Per game rules, HQs always belong to a faction, so only the 4 official faction palettes are bundled.

## 3. Exact glTF Local Bounds & Pivots (`2×2` Tile Space)
- **`HQ_Building`** (origin `(0.0000, 0.0000, 0.0000)`):
  - Bounds: `X ∈ [-0.8600, +0.8600]`, `Y ∈ [0.0000, +0.8850]`, `Z ∈ [-0.7700, -0.0434]`
  - Leaves **`Z ∈ [-0.0434, +1.0000]`** (`1.04 × 2.00` open front yard) clear for occupying units!
- **`HQ_Props_L`** (ground-center pivot `(-0.6482, 0.0000, +0.4980)`):
  - Bounds: `X ∈ [-0.8950, -0.4014]`, `Y ∈ [0.0000, +0.3650]`, `Z ∈ [+0.2249, +0.7710]`
- **`HQ_Props_R`** (ground-center pivot `(+0.6426, 0.0000, +0.4790)`):
  - Bounds: `X ∈ [+0.3901, +0.8950]`, `Y ∈ [0.0000, +0.3650]`, `Z ∈ [+0.1870, +0.7710]`

## 4. VFX Anchor Coordinates (glTF Local Space on `HQ_Building`)
- **Right Signal Tower Tip — Code-Driven Breathing Red Beacon Light**:
  - Exact flat mast tip center (zero blue cap interference): **`(0.6130, 0.8850, -0.4500)`**
  - If your glowing red beacon sphere has radius `r` (e.g. `0.024`), mount it at **`(0.6130, 0.8850 + r, -0.4500)`** so it sits flush atop the steel rod.
- **Left Tactical Satcom Radar Dish Center**: **`(-0.6030, 0.6750, -0.4450)`** (aimed toward `(-0.35, +0.48, +0.82)` in glTF Y-up).

## 5. Three.js Integration Snippet (Faction Swap + Push-Apart / Hide Front Props)
```js
import * as THREE from 'three';

// 1) Load faction palette PNG once & cache per faction (arctic | desert | crimson | jungle)
function loadFactionPalette(texLoader, faction) {
  const tex = texLoader.load(`textures/tex_hq_${faction}.png`);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.flipY = false; // Mandatory for glTF UV convention!
  return tex;
}

// 2) Assemble HQ tile group at tile center (0, 0, 0) & apply shared faction material
function createHQTile(hqGltf, propsGltf, factionTex) {
  const root = new THREE.Group();
  const building = hqGltf.scene.clone(true);
  const props = propsGltf.scene.clone(true);

  const sharedMat = new THREE.MeshStandardMaterial({
    map: factionTex,
    roughness: 0.78,
    metalness: 0.05,
  });

  [building, props].forEach((g) => {
    g.traverse((obj) => {
      if (obj.isMesh) obj.material = sharedMat;
    });
  });

  root.add(building);
  root.add(props);

  // Attach code-driven pulsing red signal beacon cleanly atop right mast tip
  const beaconRadius = 0.024;
  const beacon = new THREE.Mesh(
    new THREE.SphereGeometry(beaconRadius, 8, 6),
    new THREE.MeshBasicMaterial({ color: 0xff2222 })
  );
  beacon.position.set(0.6130, 0.8850 + beaconRadius, -0.4500);
  building.add(beacon);

  const propsL = props.getObjectByName('HQ_Props_L');
  const propsR = props.getObjectByName('HQ_Props_R');
  const baseLX = propsL.position.x; // -0.6482
  const baseRX = propsR.position.x; // +0.6426

  // 3) Smoothly push apart or hide front props when a unit enters the HQ tile
  //    mode: 'idle' | 'push' (small/medium unit) | 'hide' (large tank/vehicle)
  function setOccupancyState(mode, pushOffset = 0.18) {
    if (mode === 'hide') {
      props.visible = false;
    } else if (mode === 'push') {
      props.visible = true;
      propsL.position.x = baseLX - pushOffset;
      propsR.position.x = baseRX + pushOffset;
    } else {
      props.visible = true;
      propsL.position.x = baseLX;
      propsR.position.x = baseRX;
    }
  }

  return { root, building, props, propsL, propsR, beacon, setOccupancyState };
}
```


## 6. Optional Zero-DC Alternating Window Glow (`emissiveMap`, 4 Groups A/B/C/D)
All 8 window glass panes on `HQ_Building` are UV-mapped to 4 independent `4×4` pixel sub-quadrants inside the `8×8` glass cell (Canvas top-down `x ∈ [0..7], y ∈ [16..23]`, `flipY = false`):
- **Group A**: `fillRect(0, 16, 4, 4)`
- **Group B**: `fillRect(4, 16, 4, 4)`
- **Group C**: `fillRect(0, 20, 4, 4)`
- **Group D**: `fillRect(4, 20, 4, 4)`
*(Zero extra Draw Calls, zero edits to faction PNGs. Leave `emissiveMap = null` for classic unlit daytime glass, or animate the 4 squares on a `64×64` `NearestFilter` `CanvasTexture` for subtle Advance Wars 2-style alternating window lights.)*
