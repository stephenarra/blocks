/**
 * Shared sketch tools and village materials for Hero Studio procedural
 * building previews (isolated from the live mesh layer).
 */

import * as THREE from "three";

import type { VillageMaterialKit } from "../kit";
import { createVillageMaterialKit } from "../kit";
import { mixPaintedHex, PAINTED_PALETTE } from "../palette";
import { createWashMaterial } from "../paint";
import type { WashMaterialOptions } from "../paint";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchPlank,
  createSketchRoof,
  wobbleGeometry,
} from "../sketchGeometry";
import type { WobbleOptions } from "../sketchGeometry";
import {
  mountGableRoof,
  type GableRoofCraftOptions,
} from "../gableRoofAssembly";
import type { ProceduralCivicDeps, ProceduralCivicTools } from "../buildings/procedural/proceduralCivicCompose";
import type { ProceduralSketchTools } from "../buildings/procedural/proceduralCompose";
export interface StudioCraftContext {
  kit: VillageMaterialKit;
  deps: ProceduralCivicDeps;
  cottageTools: ProceduralSketchTools;
  roofFor: (paletteIndex: number) => THREE.Material;
  dispose(): void;
}

export function createStudioCraftContext(seed: number): StudioCraftContext {
  const kit = createVillageMaterialKit();
  const textures = kit.textures;
  const materialCache = new Map<string, THREE.MeshStandardMaterial>();

  const makeMaterial = (
    key: string,
    color: THREE.ColorRepresentation,
    options: WashMaterialOptions = {}
  ): THREE.MeshStandardMaterial => {
    const existing = materialCache.get(key);
    if (existing) return existing;
    const created = createWashMaterial(color, undefined, {
      roughness: 0.92,
      metalness: 0.02,
      ...options,
    });
    materialCache.set(key, created);
    return created;
  };

  const mats = {
    cream: makeMaterial("cream", PAINTED_PALETTE.plaster.lit, {
      map: textures.plaster,
      surfaceStyle: "plaster",
      hatchStrength: 0.28,
      shadeColor: PAINTED_PALETTE.plaster.shade,
    }),
    warmStone: makeMaterial("warmStone", PAINTED_PALETTE.stone.lit, {
      map: textures.stone,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
      shadeColor: PAINTED_PALETTE.stone.shade,
    }),
    thatch: kit.thatchRoof,
    terracotta: makeMaterial("terracotta", PAINTED_PALETTE.tile.lit, {
      map: textures.shingle,
      surfaceStyle: "stone",
      hatchStrength: 0.35,
      shadeColor: PAINTED_PALETTE.tile.shade,
    }),
    roofTerracotta: kit.terracottaRoof,
    roofOchre: makeMaterial("roofOchre", PAINTED_PALETTE.thatch.lit, {
      map: textures.thatch,
      surfaceStyle: "thatch",
      hatchStrength: 0.32,
      shadeColor: PAINTED_PALETTE.thatch.shade,
    }),
    sage: kit.sage,
    slate: kit.slateRoof,
    ochre: makeMaterial(
      "ochre",
      mixPaintedHex(PAINTED_PALETTE.thatch.shade, PAINTED_PALETTE.tile.shade, 0.35)
    ),
    rose: makeMaterial(
      "rose",
      mixPaintedHex(PAINTED_PALETTE.tile.lit, PAINTED_PALETTE.plaster.lit, 0.38),
      {
        map: textures.shingle,
        surfaceStyle: "tile",
        hatchStrength: 0.32,
        shadeColor: PAINTED_PALETTE.tile.shade,
      }
    ),
    wood: kit.oak,
    woodLight: makeMaterial(
      "woodLight",
      mixPaintedHex(PAINTED_PALETTE.timber.lit, "#ffffff", 0.3),
      {
        map: textures.timber,
        surfaceStyle: "timber",
        hatchStrength: 0.3,
        shadeColor: PAINTED_PALETTE.timber.shade,
      }
    ),
    woodDark: kit.darkTimber,
    stone: kit.stone,
    stoneDark: makeMaterial(
      "stoneDark",
      mixPaintedHex(PAINTED_PALETTE.stone.lit, PAINTED_PALETTE.stone.shade, 0.38),
      {
        map: textures.stone,
        surfaceStyle: "stone",
        hatchStrength: 0.35,
        shadeColor: PAINTED_PALETTE.stone.shade,
      }
    ),
    window: kit.windowBacking,
    bread: makeMaterial(
      "bread",
      mixPaintedHex(PAINTED_PALETTE.thatch.shade, PAINTED_PALETTE.tile.lit, 0.45)
    ),
    smoke: kit.smoke,
  };

  const roofMaterials = [
    mats.thatch,
    mats.roofTerracotta,
    mats.sage,
    mats.slate,
    mats.roofOchre,
    mats.rose,
  ];

  const roofFor = (paletteIndex: number): THREE.Material =>
    roofMaterials[
      ((paletteIndex % roofMaterials.length) + roofMaterials.length) %
        roofMaterials.length
    ]!;

  const geometryOwner = new WeakMap<THREE.BufferGeometry, string>();
  const sharedGeos = new Set<THREE.BufferGeometry>();
  const share = <T extends THREE.BufferGeometry>(geometry: T): T => {
    sharedGeos.add(geometry);
    return geometry;
  };
  const unitSphere = share(new THREE.SphereGeometry(1, 10, 8));
  const bushSphere = share(new THREE.SphereGeometry(1, 8, 6));

  let sketchSeedCursor = Math.max(1, seed | 0);
  const nextSketchSeed = (): number => {
    sketchSeedCursor =
      (Math.imul(sketchSeedCursor, 1103515245) + 12345) & 0x7fffffff;
    return sketchSeedCursor || 1;
  };

  const attachInk = (
    mesh: THREE.Mesh,
    geometry: THREE.BufferGeometry,
    edgeThreshold = 28,
    wobble = 0.01,
    inkSeed = nextSketchSeed()
  ): void => {
    const ink = createInkEdges(geometry, {
      thresholdAngle: edgeThreshold,
      wobble,
      seed: inkSeed,
      opacity: 0.82,
    });
    const temporaryMaterial = ink.material as THREE.Material;
    temporaryMaterial.dispose();
    ink.material = kit.inkLine;
    geometryOwner.set(ink.geometry, "owned");
    ink.castShadow = false;
    ink.receiveShadow = false;
    mesh.add(ink);
  };

  interface MeshAddOptions {
    position?: readonly [number, number, number];
    scale?: number | readonly [number, number, number];
    rotation?: readonly [number, number, number];
    outline?: boolean;
    edgeThreshold?: number;
    castShadow?: boolean;
    receiveShadow?: boolean;
  }

  const addMesh = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    options: MeshAddOptions = {}
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    if (options.position) mesh.position.set(...options.position);
    if (options.rotation) mesh.rotation.set(...options.rotation);
    if (options.scale !== undefined) {
      if (typeof options.scale === "number") mesh.scale.setScalar(options.scale);
      else mesh.scale.set(options.scale[0], options.scale[1], options.scale[2]);
    }
    mesh.castShadow = options.castShadow ?? true;
    mesh.receiveShadow = options.receiveShadow ?? true;
    parent.add(mesh);
    if (options.outline) {
      attachInk(mesh, geometry, options.edgeThreshold ?? 28);
    }
    return mesh;
  };

  interface SketchMeshOptions extends Omit<MeshAddOptions, "position"> {
    seed?: number;
    batter?: number;
    belly?: number;
    amplitude?: number;
    frequency?: number;
    lockBottom?: boolean;
    yWeight?: number;
    heightSegments?: number;
  }

  const makeBox = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      batter,
      belly,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments: _heightSegments,
      ...meshOptions
    } = options;
    const boxSeed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.min(
      Math.abs(width),
      Math.abs(height),
      Math.abs(depth)
    );
    const geometry = createSketchBox(width, height, depth, {
      batter: batter ?? 0.06,
      belly: belly ?? 0.025,
      amplitude: amplitude ?? Math.min(0.02, Math.max(0.002, minDim * 0.09)),
      frequency,
      seed: boxSeed,
      lockBottom: lockBottom ?? true,
      yWeight,
    });
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCylinder = (
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const cylSeed = requestedSeed ?? nextSketchSeed();
    const minDim = Math.max(
      0.001,
      Math.min(Math.abs(radiusTop), Math.abs(radiusBottom), Math.abs(height))
    );
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      heightSegments ??
        Math.max(2, Math.min(5, Math.round(Math.abs(height) / 0.18) + 2)),
      {
        amplitude: amplitude ?? Math.min(0.018, Math.max(0.002, minDim * 0.12)),
        frequency,
        seed: cylSeed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeCone = (
    parent: THREE.Object3D,
    radius: number,
    height: number,
    radialSegments: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: SketchMeshOptions = {}
  ): THREE.Mesh => {
    const {
      seed: requestedSeed,
      amplitude,
      frequency,
      lockBottom,
      yWeight,
      heightSegments,
      ...meshOptions
    } = options;
    const coneSeed = requestedSeed ?? nextSketchSeed();
    const geometry = createSketchCylinder(
      Math.max(0.001, radius * 0.03),
      radius,
      height,
      radialSegments,
      heightSegments ?? 4,
      {
        amplitude:
          amplitude ??
          Math.min(0.018, Math.max(0.003, Math.min(radius, height) * 0.08)),
        frequency,
        seed: coneSeed,
        lockBottom,
        yWeight,
      }
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makePlank = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    options: Omit<MeshAddOptions, "position"> & { seed?: number } = {}
  ): THREE.Mesh => {
    const { seed: requestedSeed, ...meshOptions } = options;
    const geometry = createSketchPlank(
      width,
      height,
      depth,
      requestedSeed ?? nextSketchSeed()
    );
    geometryOwner.set(geometry, "owned");
    return addMesh(parent, geometry, material, {
      ...meshOptions,
      position: [x, y, z],
    });
  };

  const makeGableRoof = (
    parent: THREE.Object3D,
    width: number,
    height: number,
    depth: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    craft?: GableRoofCraftOptions
  ): THREE.Group => {
    const roofSeed = craft?.roofSeed ?? craft?.seed ?? nextSketchSeed();
    const assembly = mountGableRoof({
      parent,
      width,
      height,
      depth,
      material,
      eaveY: y,
      x,
      z,
      kit,
      craft: {
        ...craft,
        roofSeed,
        seed: craft?.seed ?? roofSeed,
      },
    });
    const roofMesh = assembly.children.find(
      (child): child is THREE.Mesh => child instanceof THREE.Mesh
    );
    if (roofMesh) {
      geometryOwner.set(roofMesh.geometry, "owned");
    }
    return assembly;
  };

  const addChimneyCrown = (
    parent: THREE.Object3D,
    y: number,
    size: number,
    crownMaterial: THREE.Material = mats.stoneDark,
    capMaterial: THREE.Material = mats.stone
  ): void => {
    makeBox(
      parent,
      0.13 * size,
      0.062 * size,
      0.13 * size,
      crownMaterial,
      0,
      y + 0.031 * size,
      0,
      { outline: true, batter: -0.55, amplitude: 0.008, seed: nextSketchSeed() }
    );
    makeBox(
      parent,
      0.185 * size,
      0.03 * size,
      0.185 * size,
      capMaterial,
      0,
      y + 0.075 * size,
      0,
      { outline: true, batter: -0.16, amplitude: 0.008, seed: nextSketchSeed() }
    );
  };

  const tools: ProceduralCivicTools = {
    makeBox,
    makePlank,
    makeGableRoof,
    makeCylinder,
    makeCone,
  };

  const cottageTools: ProceduralSketchTools = {
    makeBox,
    makePlank,
    makeGableRoof,
    addChimneyCrown,
  };

  const addCrate = (
    parent: THREE.Object3D,
    x: number,
    y: number,
    z: number,
    scale = 1,
    crateSeed = nextSketchSeed()
  ): THREE.Object3D => {
    const crate = new THREE.Group();
    crate.position.set(x, y, z);
    crate.scale.setScalar(scale);
    makeBox(crate, 0.14, 0.1, 0.12, mats.wood, 0, 0.05, 0, {
      outline: true,
      seed: crateSeed,
    });
    makePlank(crate, 0.14, 0.018, 0.02, mats.woodDark, 0, 0.05, 0.062, {
      outline: true,
      seed: crateSeed + 3,
    });
    parent.add(crate);
    return crate;
  };

  const deps: ProceduralCivicDeps = {
    kit,
    tools,
    mats,
    roofFor,
    addMesh,
    addCrate,
    nextSketchSeed,
    wobbleGeometry: (
      geometry: THREE.BufferGeometry,
      options?: WobbleOptions
    ) => wobbleGeometry(geometry, options),
    geometryOwner,
    unitSphere,
    bushSphere,
  };

  return {
    kit,
    deps,
    cottageTools,
    roofFor,
    dispose() {
      for (const material of materialCache.values()) material.dispose();
      for (const geometry of sharedGeos) geometry.dispose();
      kit.dispose();
    },
  };
}