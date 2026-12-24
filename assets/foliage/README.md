> **v2（1.95 起，以此段为准）**：按游戏尺寸建模，接入缩放 1.0。高度：云杉 1.45/1.60、白桦 1.45/1.55、橡树 1.35/1.45、伞松 1.30/1.45、矮松 1.10/1.08、层叠阔叶（`Tree_Autumn_Maple_A/B`，已改深绿）1.32/1.24、灌木 .35、树桩 .28。14 个网格、3628 面、1 张内嵌调色板。树池权重见 `src/game/trees-glb.js`。下文的尺寸和金黄枫树描述是 v1 旧内容。

# Gridmarch (《方寸战线》) — Stylized Trees & Undergrowth 14-Asset Pack (v1.0)

Stylized hard-edge low-poly foliage library built in Blender 4.5 for Three.js (`55°` tactical top-down camera), designed for **`2.00 × 2.00`** board tiles with **single-draw-call `THREE.BatchedMesh` rendering** and **per-tree radial push-aside when units enter a forest tile**.

---

## 1. Package Contents

| File | Purpose |
| :--- | :--- |
| `gridmarch_foliage_pack.glb` | **Recommended**: All 14 named meshes at origin `(0, 0, 0)`, sharing `1` `MeshStandardMaterial` + `1` `64×64` `NearestFilter` palette PNG. Load in **1 HTTP request** and feed any subset into **1 `THREE.BatchedMesh` (`1` Draw Call total)**. |
| `individual/*.glb` | 14 standalone single-mesh GLBs (each at origin `(0, 0, 0)`, `scale = [1, 1, 1]`, `Y_min = 0.0000`) for standalone inspection or on-demand loading. |
| `tex_foliage_palette.png` | Standalone `64×64` (`8×4` swatches) sRGB palette texture (`magFilter = NearestFilter / 9728`). Already embedded inside every GLB; matches official Gridmarch building foliage (`#366E2E / #458536 / #579B42`), trunk (`#6D492E`), and rock (`#78766E / #96948A / #C9BEA8`) colors. |

---

## 2. World Scale, Coordinate & Technical Invariants

- **Scale**: `1` glTF unit = `1` Three.js world unit. Designed for **`2.00 × 2.00`** grid tiles (`X, Z ∈ [-1.00, +1.00]`).
- **Orientation & Origin**: glTF **Y-up**, exact ground-center pivot `(0, 0, 0)`, **`Y_min = 0.0000`** on every asset (safe for non-uniform `scale.y` stretching without floating or sinking), **`scale = [1, 1, 1]`** on every node.
- **Core glTF 2.0 Pure**: `extensionsUsed = []`, `1` `MeshStandardMaterial` (`roughness = 0.82`, `metalness = 0.0`), `NearestFilter (9728)`, identical vertex attribute layout (`POSITION`, `NORMAL`, `TEXCOORD_0`) across all 14 meshes for zero-conversion `THREE.BatchedMesh.addGeometry()` compatibility.
- **Watertight Geometry**: `non_manifold = 0`, `boundary = 0`, `loose = 0`, `degenerate_tris = 0`, `NaN/Inf = 0` on all 14 meshes.

---

## 3. All 14 Assets Inventory (glTF Y-Up Bounds)

| Mesh / Node Name | Standalone File | Tris | glTF Size `(W × H × D)` | Visual Role |
| :--- | :--- | :---: | :---: | :--- |
| `Tree_Spruce_Tall_A` | `individual/tree_spruce_tall_a.glb` | 216 | `0.55 × 1.07 × 0.56` | Hero 4-tier broad-shouldered alpine spruce (cool emerald) |
| `Tree_Spruce_Tall_B` | `individual/tree_spruce_tall_b.glb` | 248 | `0.46 × 1.16 × 0.46` | Tall slender 5-tier narrow spire spruce (pairs with A) |
| `Tree_Pine_Compact_A` | `individual/tree_pine_compact_a.glb` | 168 | `0.60 × 0.79 × 0.62` | Chunky 3-tier hillside pine (warmer mid-emerald) |
| `Tree_Pine_Compact_B` | `individual/tree_pine_compact_b.glb` | 264 | `0.66 × 0.75 × 0.54` | Twin-stem paired young pines on shared base |
| `Tree_Oak_Broad_A` | `individual/tree_oak_broad_a.glb` | 326 | `0.73 × 0.97 × 0.68` | Classic full-dome Y-forked broadleaf oak |
| `Tree_Oak_Broad_B` | `individual/tree_oak_broad_b.glb` | 326 | `0.71 × 1.04 × 0.57` | Tall gnarled split-crown oak with lower side bough |
| `Tree_Birch_Slender_A` | `individual/tree_birch_slender_a.glb` | 272 | `0.58 × 1.02 × 0.50` | Twin-stem ivory birch with airy sunlit lime clusters |
| `Tree_Birch_Slender_B` | `individual/tree_birch_slender_b.glb` | 262 | `0.56 × 1.12 × 0.44` | Arching single-stem tall plume birch |
| `Tree_Umbrella_Pine_A` | `individual/tree_umbrella_pine_a.glb` | 282 | `0.86 × 0.88 × 0.64` | S-curved cedar trunk with 3 tiered teal needle pads |
| `Tree_Umbrella_Pine_B` | `individual/tree_umbrella_pine_b.glb` | 370 | `0.76 × 0.98 × 0.68` | Tall dramatic Mediterranean parasol stone pine |
| `Tree_Autumn_Maple_A` | `individual/tree_autumn_maple_a.glb` | 282 | `0.64 × 0.93 × 0.54` | Compact golden-amber accent maple |
| `Tree_Autumn_Maple_B` | `individual/tree_autumn_maple_b.glb` | 308 | `0.73 × 0.84 × 0.64` | Wide spreading layered russet-amber maple |
| `Prop_Bush_Lush` | `individual/prop_bush_lush.glb` | 150 | `0.55 × 0.29 × 0.43` | 4-clump low undergrowth shrub (forests, cities, roadsides) |
| `Prop_Forest_StumpRock` | `individual/prop_forest_stump_rock.glb` | 154 | `0.45 × 0.21 × 0.36` | Cut tree stump + mossy stones + fern tufts |

- **Total 14-model geometry footprint**: `3,628` triangles combined.

---

## 4. Three.js Integration Recipe (`THREE.BatchedMesh` = `1` Draw Call)

All 14 meshes share the exact same material, palette texture, and vertex attributes, so **an entire map's forests render in `1` Draw Call** (`2` DC with shadows) while every individual tree smoothly slides aside when a unit enters its tile.

### 4.1 Per-Map Biome Presets (Pick Only What Each Map Needs)

```ts
export const BIOME_PRESETS: Record<string, { name: string; weight: number }[]> = {
  // Pure single-species natural alpine woods (zero repetition thanks to A+B + non-uniform scale!)
  pureConifer: [
    { name: 'Tree_Spruce_Tall_A', weight: 30 },
    { name: 'Tree_Spruce_Tall_B', weight: 28 },
    { name: 'Tree_Pine_Compact_A', weight: 18 },
    { name: 'Tree_Pine_Compact_B', weight: 14 },
    { name: 'Prop_Forest_StumpRock', weight: 10 },
  ],
  // Pure broadleaf oak woodland
  pureOak: [
    { name: 'Tree_Oak_Broad_A', weight: 42 },
    { name: 'Tree_Oak_Broad_B', weight: 38 },
    { name: 'Prop_Bush_Lush', weight: 14 },
    { name: 'Prop_Forest_StumpRock', weight: 6 },
  ],
  // Sunlit European mixed plains (great default for green grass maps)
  temperateMixed: [
    { name: 'Tree_Spruce_Tall_A', weight: 16 },
    { name: 'Tree_Spruce_Tall_B', weight: 12 },
    { name: 'Tree_Oak_Broad_A', weight: 20 },
    { name: 'Tree_Oak_Broad_B', weight: 14 },
    { name: 'Tree_Birch_Slender_A', weight: 12 },
    { name: 'Tree_Birch_Slender_B', weight: 10 },
    { name: 'Prop_Bush_Lush', weight: 10 },
    { name: 'Prop_Forest_StumpRock', weight: 6 },
  ],
  // Autumn hillside with warm gold/russet accents
  autumnHills: [
    { name: 'Tree_Oak_Broad_A', weight: 22 },
    { name: 'Tree_Oak_Broad_B', weight: 16 },
    { name: 'Tree_Birch_Slender_A', weight: 14 },
    { name: 'Tree_Autumn_Maple_A', weight: 20 },
    { name: 'Tree_Autumn_Maple_B', weight: 16 },
    { name: 'Prop_Bush_Lush', weight: 12 },
  ],
  // Coastal Mediterranean ridge
  coastalRidge: [
    { name: 'Tree_Umbrella_Pine_A', weight: 28 },
    { name: 'Tree_Umbrella_Pine_B', weight: 26 },
    { name: 'Tree_Pine_Compact_A', weight: 20 },
    { name: 'Tree_Pine_Compact_B', weight: 14 },
    { name: 'Prop_Forest_StumpRock', weight: 12 },
  ],
};
```

### 4.2 Build `1`-Draw-Call `BatchedMesh` + Per-Tile `2.00 × 2.00` Scatter + Unit Push-Aside

```ts
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

interface TreeInstanceRecord {
  instanceId: number;
  tileKey: string;
  baseX: number;
  baseZ: number;
  pushedX: number;
  pushedZ: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  sx: number;
  sy: number;
  sz: number;
  pushT: number; // 0 = idle forest, 1 = unit occupying tile
}

export async function createFoliageBatch(
  url: string,
  biomeEntries: { name: string; weight: number }[],
  maxInstances = 1200
) {
  const gltf = await new GLTFLoader().loadAsync(url);

  // 1. Collect requested geometries & shared NearestFilter material
  const geos = new Map<string, THREE.BufferGeometry>();
  let sharedMat: THREE.MeshStandardMaterial | null = null;
  let totalVerts = 0;
  let totalIndices = 0;

  for (const { name } of biomeEntries) {
    const mesh = gltf.scene.getObjectByName(name) as THREE.Mesh | undefined;
    if (!mesh) continue;
    const g = mesh.geometry;
    geos.set(name, g);
    totalVerts += g.attributes.position.count;
    totalIndices += g.index ? g.index.count : g.attributes.position.count;
    if (!sharedMat) {
      sharedMat = (mesh.material as THREE.MeshStandardMaterial).clone();
      if (sharedMat.map) {
        sharedMat.map.magFilter = THREE.NearestFilter;
        sharedMat.map.minFilter = THREE.NearestFilter;
        sharedMat.map.generateMipmaps = false;
        sharedMat.map.needsUpdate = true;
      }
    }
  }

  // 2. Create ONE BatchedMesh (1 Draw Call for all species combined!)
  const batched = new THREE.BatchedMesh(maxInstances, totalVerts, totalIndices, sharedMat!);
  batched.castShadow = true;
  batched.receiveShadow = true;

  const geoIds = new Map<string, number>();
  for (const [name, g] of geos) {
    geoIds.set(name, batched.addGeometry(g));
  }

  const records: TreeInstanceRecord[] = [];
  const dummy = new THREE.Object3D();
  const color = new THREE.Color();

  // Helper: scatter N trees inside a 2.00 x 2.00 tile centered at (tileX, tileZ)
  function populateTile(
    tileKey: string,
    tileX: number,
    tileZ: number,
    count = 5,            // Freely adjust per tile (e.g. 3..6)
    rng = Math.random     // Pass a deterministic seeded PRNG per tile!
  ) {
    const totalW = biomeEntries.reduce((s, e) => s + e.weight, 0);
    const pickName = () => {
      let r = rng() * totalW;
      for (const e of biomeEntries) {
        r -= e.weight;
        if (r <= 0) return e.name;
      }
      return biomeEntries[0].name;
    };

    for (let i = 0; i < count; i++) {
      const name = pickName();
      const geoId = geoIds.get(name)!;
      const instanceId = batched.addInstance(geoId);

      // Jittered ring/grid placement inside [-0.72, +0.72] so canopies never bleed harshly
      const angle = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.7;
      const radius = 0.22 + rng() * 0.48;
      const localX = Math.cos(angle) * radius;
      const localZ = Math.sin(angle) * radius;

      // Radial push-aside target near tile edge (radius ~ 0.80..0.88 inside 2.0x2.0 tile)
      const dirLen = Math.hypot(localX, localZ) || 1;
      const pushR = 0.82 + rng() * 0.08;
      const pushedX = tileX + (localX / dirLen) * pushR;
      const pushedZ = tileZ + (localZ / dirLen) * pushR;

      // Non-uniform height/width scaling for natural single-species variation!
      const isProp = name.startsWith('Prop_');
      const baseW = isProp ? 0.85 + rng() * 0.30 : 0.84 + rng() * 0.34;
      const sx = baseW * (0.94 + rng() * 0.12);
      const sz = baseW * (0.94 + rng() * 0.12);
      const sy = isProp ? 0.85 + rng() * 0.30 : 0.80 + rng() * 0.44; // Tall vs stout!

      const rotY = rng() * Math.PI * 2;
      const rotX = isProp ? 0 : (rng() - 0.5) * 0.09; // ±2.5 deg organic lean
      const rotZ = isProp ? 0 : (rng() - 0.5) * 0.09;

      dummy.position.set(tileX + localX, 0, tileZ + localZ);
      dummy.rotation.set(rotX, rotY, rotZ);
      dummy.scale.set(sx, sy, sz);
      dummy.updateMatrix();
      batched.setMatrixAt(instanceId, dummy.matrix);

      // Subtle per-instance luminance/warmth tint (0 extra Draw Calls!)
      const luma = 0.92 + rng() * 0.16;
      const warm = (rng() - 0.5) * 0.05;
      color.setRGB(luma + warm, luma, luma - warm * 0.6);
      batched.setColorAt(instanceId, color);

      records.push({
        instanceId, tileKey,
        baseX: tileX + localX, baseZ: tileZ + localZ,
        pushedX, pushedZ,
        rotX, rotY, rotZ, sx, sy, sz,
        pushT: 0,
      });
    }
  }

  // Call each frame ONLY for tiles whose occupancy transition is animating!
  function setTileOccupied(tileKey: string, occupied: boolean, lerpFactor = 1.0) {
    const target = occupied ? 1 : 0;
    for (const r of records) {
      if (r.tileKey !== tileKey) continue;
      r.pushT += (target - r.pushT) * lerpFactor;
      const x = THREE.MathUtils.lerp(r.baseX, r.pushedX, r.pushT);
      const z = THREE.MathUtils.lerp(r.baseZ, r.pushedZ, r.pushT);
      // Optional slight shrink (92%) when pushed to perimeter for extra unit readability
      const k = 1 - r.pushT * 0.08;
      dummy.position.set(x, 0, z);
      dummy.rotation.set(r.rotX, r.rotY, r.rotZ);
      dummy.scale.set(r.sx * k, r.sy * k, r.sz * k);
      dummy.updateMatrix();
      batched.setMatrixAt(r.instanceId, dummy.matrix);
    }
  }

  return { batched, populateTile, setTileOccupied, records };
}
```

> **InstancedMesh Fallback**: If you prefer standard `THREE.InstancedMesh` (e.g., older Three.js `< r160`), load the same `gridmarch_foliage_pack.glb` and create one `InstancedMesh` per chosen biome species using the exact same `sharedMat`. Every species still costs only `1` Draw Call with zero material switches.
