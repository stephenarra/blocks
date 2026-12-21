/**
 * Hero Half-Timbered Storybook Cottage.
 *
 * A hand-inked, fully 3D-relieved Beatrix Potter / coastal pen-and-wash
 * centrepiece: battered stone ground floor with proud quoins and an arched
 * plank door, jettied half-timbered upper storey on carved corbels, tall
 * sagging roof with bargeboards, rafter tails and ridge caps, a weathered
 * stone-and-brick chimney trailing watercolor smoke, leaded glowing windows
 * with propped shutters, an asymmetric side lean-to, and an optional mossy
 * courtyard vignette base.
 *
 * World scale: footprint ~1.15 x 0.95, height ~1.65, centred at origin with
 * the ground plane at y = 0.
 */

import * as THREE from "three";

import { mergeStaticGroup } from "./batch";
import { createVillageMaterialKit } from "./kit";
import type { VillageMaterialKit } from "./kit";
import {
  addArchedDoor,
  addChimneyStack,
  addCornerQuoins,
  addDryStoneWall,
  addHalfTimberFrame,
  addLeanToPorch,
  addLeadedWindow,
} from "./parts";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  createSketchRoof,
  wobbleGeometry,
} from "./sketchGeometry";
import type { SketchBoxOptions } from "./sketchGeometry";
import {
  addBlueprintStakes,
  addRubbleAndOvergrowth,
  addScaffolding,
  addWearDressing,
  createFireOverlay,
} from "./stateParts";
import type {
  BuildingLifecycleState,
  BuildingWear,
  FireOverlayInstance,
  StateBounds,
} from "./stateParts";

export type HeroCottageRoofVariant = "terracotta" | "slate" | "thatch";
export type HeroCottagePorchSide = "right" | "left" | "none";

export interface HeroCottageInstance {
  group: THREE.Group;
  update(elapsed: number, duskFactor: number): void;
  dispose(): void;
}

export interface HeroCottageOptions {
  includeBase?: boolean;
  kit?: VillageMaterialKit;
  roofVariant?: HeroCottageRoofVariant;
  porchSide?: HeroCottagePorchSide;
  /** Lifecycle state to construct (defaults to the finished `complete` cottage). */
  state?: BuildingLifecycleState;
  /** Optional simulation-driven wear dressing (age / scorch / overgrowth). */
  wear?: BuildingWear;
  season?: "bloom" | "high_water" | "winter";
}

interface SmokePuff {
  mesh: THREE.Mesh;
  phase: number;
  lateral: number;
  sway: number;
}

const INK_THRESHOLD = 22;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function createHeroCottage(
  seed = 1,
  options: HeroCottageOptions = {}
): HeroCottageInstance {
  const includeBase = options.includeBase !== false;
  const roofVariant = options.roofVariant ?? "terracotta";
  const porchSide = options.porchSide ?? "right";
  const state: BuildingLifecycleState = options.state ?? "complete";
  const isBlueprint = state === "blueprint";
  const isBuilding = state === "building";
  const isRuined = state === "ruined";
  const isBurning = state === "burning";
  const showFull = state === "complete" || state === "burning";
  const showUpper = showFull || isBuilding;
  const showRoof = showFull;
  const showChimney = showFull;
  const providedKit = options.kit;
  const kit = providedKit ?? createVillageMaterialKit();
  const ownsKit = providedKit === undefined;

  const roofMat =
    roofVariant === "slate"
      ? kit.slateRoof
      : roofVariant === "thatch"
        ? kit.thatchRoof
        : kit.terracottaRoof;

  const root = new THREE.Group();
  root.name = "hero-cottage";

  // Deterministic seed cursor for geometry, ink and props.
  let seedCursor = ((Math.imul(seed | 0, 2654435761) >>> 0) % 900000) + 17;
  const nextSeed = (): number => {
    seedCursor = (Math.imul(seedCursor, 1103515245) + 12345) & 0x7fffffff;
    return seedCursor || 1;
  };

  // --- Mesh helpers --------------------------------------------------------
  const attachInk = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    thresholdAngle = INK_THRESHOLD
  ): void => {
    const ink = createInkEdges(geometry, {
      seed: nextSeed(),
      thresholdAngle,
    });
    const temporaryMaterial = ink.material as THREE.Material;
    temporaryMaterial.dispose();
    ink.material = kit.inkLine;
    ink.castShadow = false;
    ink.receiveShadow = false;
    parent.add(ink);
  };

  const addPlain = (
    parent: THREE.Object3D,
    geometry: THREE.BufferGeometry,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    rot?: readonly [number, number, number]
  ): THREE.Mesh => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.position.set(x, y, z);
    if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };

  const addSketch = (
    parent: THREE.Object3D,
    w: number,
    h: number,
    d: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    boxOpts: SketchBoxOptions = {},
    rot?: readonly [number, number, number],
    ink = true
  ): THREE.Mesh => {
    const geometry = createSketchBox(w, h, d, {
      seed: nextSeed(),
      amplitude: 0.006,
      frequency: 4,
      ...boxOpts,
    });
    const mesh = addPlain(parent, geometry, material, x, y, z, rot);
    if (ink) attachInk(mesh, geometry);
    return mesh;
  };

  const addCylinder = (
    parent: THREE.Object3D,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    material: THREE.Material,
    x: number,
    y: number,
    z: number,
    radialSegments = 10,
    heightSegments = 3,
    rot?: readonly [number, number, number],
    ink = true
  ): THREE.Mesh => {
    const geometry = createSketchCylinder(
      radiusTop,
      radiusBottom,
      height,
      radialSegments,
      heightSegments,
      {
        seed: nextSeed(),
        amplitude: 0.007,
        frequency: 4,
      }
    );
    const mesh = addPlain(parent, geometry, material, x, y, z, rot);
    if (ink) attachInk(mesh, geometry);
    return mesh;
  };

  // =========================================================================
  // 1. Ground floor — battered stone drum, plinth, quoins, arched door
  // =========================================================================
  const groundGroup = new THREE.Group();
  groundGroup.name = isBlueprint ? "foundation-plinth" : "ground-floor";
  root.add(groundGroup);

  const GROUND_W = 1.08;
  const GROUND_H = 0.56;
  const GROUND_D = 0.88;

  if (isBlueprint) {
    // Blueprint state shows only the stone foundation plinth.
    addSketch(
      groundGroup,
      1.14,
      0.1,
      0.94,
      kit.stone,
      0,
      0.05,
      0,
      {
        amplitude: 0.01,
        frequency: 3.6,
        lockBottom: true,
        widthSegments: 8,
        heightSegments: 2,
        depthSegments: 6,
      }
    );
    addSketch(
      groundGroup,
      1.06,
      0.08,
      0.86,
      kit.apron,
      0,
      0.09,
      0,
      {
        amplitude: 0.008,
        frequency: 4,
        lockBottom: false,
        widthSegments: 6,
        heightSegments: 1,
        depthSegments: 5,
      }
    );
  } else {
    addSketch(
      groundGroup,
      GROUND_W,
      GROUND_H,
      GROUND_D,
      kit.stone,
      0,
      GROUND_H / 2,
      0,
      {
        batter: 0.04,
        amplitude: 0.012,
        frequency: 3.4,
        lockBottom: true,
        widthSegments: 8,
        heightSegments: 6,
        depthSegments: 6,
      }
    );

    // Proud stone plinth course around the base.
    addSketch(
      groundGroup,
      1.14,
      0.1,
      0.94,
      kit.stone,
      0,
      0.05,
      0,
      {
        amplitude: 0.01,
        frequency: 3.6,
        lockBottom: true,
        widthSegments: 8,
        heightSegments: 2,
        depthSegments: 6,
      }
    );

    // Proud 3D corner quoins — alternating long/short blocks on all 4 corners.
    addCornerQuoins(groundGroup, kit, { seed: nextSeed() });

    // Recessed arched wooden door (front +Z, off-centre left).
    addArchedDoor(groundGroup, kit, {
      seed: nextSeed(),
      openAngle: isRuined ? 0.34 : 0,
      damaged: isRuined,
    });
  }

  // =========================================================================
  // 2. Jettied half-timbered upper storey
  // =========================================================================
  const upperGroup = new THREE.Group();
  upperGroup.name = "upper-storey";
  if (showUpper) root.add(upperGroup);

  const UPPER_W = 1.18;
  const UPPER_H = 0.5;
  const UPPER_D = 0.96;
  const UPPER_Y0 = 0.56;
  const UPPER_CY = UPPER_Y0 + UPPER_H / 2; // 0.81
  const UPPER_TOP = UPPER_Y0 + UPPER_H; // 1.06
  const UPPER_HX = UPPER_W / 2; // 0.59
  const UPPER_HZ = UPPER_D / 2; // 0.48

  if (showUpper) {
    // Cream plaster jetty box is applied after the frame is raised.
    if (!isBuilding) {
      addSketch(
        upperGroup,
        UPPER_W,
        UPPER_H,
        UPPER_D,
        kit.plaster,
        0,
        UPPER_CY,
        0,
        {
          amplitude: 0.008,
          frequency: 4.2,
          lockBottom: false,
          widthSegments: 8,
          heightSegments: 5,
          depthSegments: 6,
        }
      );
    }

    addHalfTimberFrame(upperGroup, kit, {
      width: UPPER_W,
      height: UPPER_H,
      depth: UPPER_D,
      baseY: UPPER_Y0,
      seed: nextSeed(),
    });

    if (isBuilding) {
      // Exposed open roof rafters + ridge beam before the roof is laid.
      const rafterGroup = new THREE.Group();
      rafterGroup.name = "open-rafters";
      upperGroup.add(rafterGroup);

      const eaveY = UPPER_TOP + 0.04;
      const ridgeY = UPPER_TOP + 0.52;
      const run = UPPER_HZ + 0.06;
      const rise = ridgeY - eaveY;
      const rafterLength = Math.hypot(run, rise) + 0.04;
      const rafterAngle = Math.atan2(rise, run);
      const rafterXs = [-0.52, -0.35, -0.17, 0.02, 0.2, 0.37, 0.54];
      for (const rx of rafterXs) {
        for (const sz of [-1, 1]) {
          addSketch(
            rafterGroup,
            0.044,
            0.05,
            rafterLength,
            kit.darkTimber,
            rx,
            eaveY + rise / 2,
            sz * (run / 2),
            {
              amplitude: 0.003,
              frequency: 5,
              lockBottom: false,
              widthSegments: 1,
              heightSegments: 1,
              depthSegments: 4,
            },
            [sz * rafterAngle, 0, 0]
          );
        }
      }
      // Ridge beam + two mid-slope purlins tying the rafters together.
      addSketch(
        rafterGroup,
        UPPER_W + 0.04,
        0.055,
        0.06,
        kit.oak,
        0,
        ridgeY,
        0,
        {
          amplitude: 0.004,
          frequency: 5,
          lockBottom: false,
          widthSegments: 5,
          heightSegments: 1,
          depthSegments: 1,
        }
      );
      for (const sz of [-1, 1]) {
        addSketch(
          rafterGroup,
          UPPER_W + 0.02,
          0.04,
          0.046,
          kit.oak,
          0,
          eaveY + rise * 0.5,
          sz * (run / 2),
          {
            amplitude: 0.003,
            frequency: 5,
            lockBottom: false,
            widthSegments: 5,
            heightSegments: 1,
            depthSegments: 1,
          }
        );
      }
    }
  }

  // =========================================================================
  // 3. Steeply pitched sagging roof
  // =========================================================================
  const ROOF_W = 1.34;
  const ROOF_H = 0.58;
  const ROOF_D = 1.14;
  const ROOF_SAG = 0.045;
  const ROOF_FLARE = 0.04;
  const ROOF_CY = UPPER_TOP + ROOF_H / 2 - 0.035; // 1.315
  const RIDGE_BASE_Y = ROOF_CY + ROOF_H / 2; // 1.605
  const HALF_ROOF_D = ROOF_D / 2; // 0.57
  const HALF_ROOF_W = ROOF_W / 2; // 0.67
  const GABLE_BASE_Y = UPPER_TOP + 0.012; // 1.072
  const GABLE_H = 0.515;
  const GABLE_HALF_D = UPPER_HZ; // 0.48

  const roofGroup = new THREE.Group();
  roofGroup.name = "roof";
  if (showRoof) root.add(roofGroup);

  if (showRoof) {
  const roofGeometry = createSketchRoof(ROOF_W, ROOF_H, ROOF_D, {
    sag: ROOF_SAG,
    eavesFlare: ROOF_FLARE,
    amplitude: 0.014,
    frequency: 4.2,
    seed: nextSeed(),
  });
  const roofMesh = addPlain(roofGroup, roofGeometry, roofMat, 0, ROOF_CY, 0);
  attachInk(roofMesh, roofGeometry, INK_THRESHOLD);

  // Thick dark-oak bargeboards framing both gable ends.
  const bargeRun = HALF_ROOF_D + ROOF_FLARE; // 0.61
  const bargeRise = ROOF_H - ROOF_FLARE * 0.35; // 0.566
  const bargeLength = Math.hypot(bargeRun, bargeRise) + 0.035;
  const bargeAngle = Math.atan2(bargeRise, bargeRun);
  for (const gx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addSketch(
        roofGroup,
        0.038,
        0.085,
        bargeLength,
        kit.darkTimber,
        gx * (HALF_ROOF_W + 0.07),
        RIDGE_BASE_Y - bargeRise / 2 + 0.012,
        sz * (bargeRun / 2),
        {
          amplitude: 0.004,
          frequency: 5,
          lockBottom: false,
          widthSegments: 1,
          heightSegments: 2,
          depthSegments: 5,
        },
        [sz * bargeAngle, 0, 0]
      );
    }
    // Small carved apex pendant where the two bargeboards meet.
    addSketch(
      roofGroup,
      0.045,
      0.12,
      0.05,
      kit.darkTimber,
      gx * (HALF_ROOF_W + 0.072),
      RIDGE_BASE_Y - 0.01,
      0,
      { amplitude: 0.003, frequency: 5, lockBottom: false }
    );
  }

  // Exposed 3D timber rafter tails (7 per eave side).
  const rafterCount = 7;
  for (const sz of [-1, 1]) {
    for (let i = 0; i < rafterCount; i += 1) {
      const rx = -0.57 + (1.14 * i) / (rafterCount - 1);
      addSketch(
        roofGroup,
        0.046,
        0.038,
        0.21,
        kit.darkTimber,
        rx,
        1.015,
        sz * (UPPER_HZ + 0.055),
        {
          amplitude: 0.003,
          frequency: 5,
          lockBottom: false,
          widthSegments: 1,
          heightSegments: 1,
          depthSegments: 2,
        },
        [sz * 0.55, 0, 0]
      );
    }
  }

  // 3D ridge cap along the sagging spine.
  const ridgeSegmentCount = 5;
  const ridgePieceLength = 0.28;
  for (let i = 0; i < ridgeSegmentCount; i += 1) {
    const rx = -0.54 + (1.08 * i) / (ridgeSegmentCount - 1);
    const u = rx / HALF_ROOF_W;
    const across = 1 - u * u;
    const ry = RIDGE_BASE_Y - ROOF_SAG * across;
    addCylinder(
      roofGroup,
      0.032,
      0.032,
      ridgePieceLength,
      kit.ridge,
      rx,
      ry + 0.008,
      0,
      10,
      2,
      [0, 0, Math.PI / 2]
    );
  }
  // Rounded terracotta end finials on the ridge.
  for (const gx of [-1, 1]) {
    const finial = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 10, 8),
      kit.ridge
    );
    finial.position.set(gx * 0.675, RIDGE_BASE_Y + 0.012, 0);
    finial.castShadow = true;
    roofGroup.add(finial);
  }

  // Gable infill triangle + timber framing on both gable ends.
  for (const gx of [-1, 1]) {
    const gableShape = new THREE.Shape();
    gableShape.moveTo(-GABLE_HALF_D + 0.03, 0);
    gableShape.lineTo(GABLE_HALF_D - 0.03, 0);
    gableShape.lineTo(0, GABLE_H);
    gableShape.closePath();
    const gableGeo = new THREE.ExtrudeGeometry(gableShape, {
      depth: 0.055,
      bevelEnabled: false,
      steps: 1,
    });
    gableGeo.translate(0, 0, -0.0275);
    gableGeo.rotateY(Math.PI / 2);
    wobbleGeometry(gableGeo, {
      amplitude: 0.006,
      frequency: 4.2,
      seed: nextSeed(),
    });
    const gableMesh = addPlain(
      roofGroup,
      gableGeo,
      kit.plaster,
      gx * (HALF_ROOF_W + 0.004),
      GABLE_BASE_Y,
      0
    );
    attachInk(gableMesh, gableGeo, INK_THRESHOLD);

    const frameX = gx * (HALF_ROOF_W + 0.04);
    // Gable tie beam along Z at the base.
    addSketch(
      roofGroup,
      0.036,
      0.052,
      0.99,
      kit.oak,
      frameX,
      GABLE_BASE_Y + 0.022,
      0,
      { amplitude: 0.004, frequency: 5, lockBottom: false }
    );
    // Vertical king post.
    addSketch(
      roofGroup,
      0.036,
      0.2,
      0.05,
      kit.oak,
      frameX,
      GABLE_BASE_Y + 0.14,
      0,
      { amplitude: 0.003, frequency: 5, lockBottom: false }
    );
    // Diagonal struts from base corners up to the king post.
    for (const sz of [-1, 1]) {
      const midZ = sz * 0.22;
      const midY = GABLE_BASE_Y + 0.135;
      const strutAngle = sz * 0.515;
      addSketch(
        roofGroup,
        0.034,
        0.044,
        0.43,
        kit.darkTimber,
        frameX,
        midY,
        midZ,
        { amplitude: 0.003, frequency: 5, lockBottom: false },
        [strutAngle, 0, 0]
      );
    }
    // Short collar beam under the gable window.
    addSketch(
      roofGroup,
      0.034,
      0.04,
      0.25,
      kit.oak,
      frameX,
      GABLE_BASE_Y + 0.245,
      0,
      { amplitude: 0.003, frequency: 5, lockBottom: false }
    );
  }
  }

  // =========================================================================
  // 4. Multi-pane leaded windows
  // =========================================================================
  // Front upper left & centre windows (with shutters).
  if (showFull) {
    addLeadedWindow(upperGroup, kit, {
      x: -0.38,
      y: 0.86,
      z: 0.483,
      width: 0.19,
      height: 0.21,
      columns: 2,
      rows: 2,
      shutters: true,
      seed: nextSeed(),
    });
    addLeadedWindow(upperGroup, kit, {
      x: 0.07,
      y: 0.86,
      z: 0.483,
      width: 0.23,
      height: 0.25,
      columns: 3,
      rows: 2,
      shutters: true,
      seed: nextSeed(),
    });
  }

  // Front ground floor right window.
  if (!isBlueprint) {
    addLeadedWindow(groundGroup, kit, {
      x: 0.3,
      y: 0.335,
      z: 0.443,
      width: 0.23,
      height: 0.22,
      columns: 2,
      rows: 2,
      seed: nextSeed(),
    });
  }

  // Left (-X) side windows — upper storey and ground floor.
  if (showFull) {
    addLeadedWindow(upperGroup, kit, {
      x: -0.593,
      y: 0.84,
      z: 0.0,
      rotationY: -Math.PI / 2,
      width: 0.19,
      height: 0.24,
      columns: 2,
      rows: 3,
      shutters: true,
      seed: nextSeed(),
    });
  }
  if (!isBlueprint) {
    addLeadedWindow(groundGroup, kit, {
      x: -0.548,
      y: 0.34,
      z: -0.02,
      rotationY: -Math.PI / 2,
      width: 0.2,
      height: 0.2,
      columns: 2,
      rows: 2,
      seed: nextSeed(),
    });
  }

  // Gable peak windows on both ends.
  if (showRoof) {
    for (const gx of [-1, 1]) {
      addLeadedWindow(roofGroup, kit, {
        x: gx * (HALF_ROOF_W + 0.033),
        y: GABLE_BASE_Y + 0.34,
        z: 0.0,
        rotationY: (gx * Math.PI) / 2,
        width: 0.09,
        height: 0.085,
        columns: 2,
        rows: 2,
        seed: nextSeed(),
      });
    }
  }

  // =========================================================================
  // 5. Tall weathered stone-and-brick chimney with animated smoke
  // =========================================================================
  const CHIM_X = 0.36;
  const CHIM_Z = -0.22;
  const smokePuffs: SmokePuff[] = [];
  let SMOKE_BASE_Y = 2.15;
  if (showChimney) {
    const { smokeGroup, emitterY } = addChimneyStack(root, kit, {
      x: CHIM_X,
      z: CHIM_Z,
      seed: nextSeed(),
    });
    SMOKE_BASE_Y = emitterY;
    let smokeIndex = 0;
    smokeGroup.traverse((node) => {
      const candidate = node as THREE.Mesh;
      if (candidate.isMesh !== true) return;
      const index = smokeIndex;
      smokeIndex += 1;
      smokePuffs.push({
        mesh: candidate,
        phase: index / Math.max(1, smokeGroup.children.length),
        lateral: (index % 2 === 0 ? 1 : -1) * (0.025 + index * 0.008),
        sway: 0.5 + index * 0.37,
      });
    });
  }

  // =========================================================================
  // 6. Asymmetric side lean-to porch / shed
  // =========================================================================
  if (porchSide !== "none" && !isBlueprint) {
    addLeanToPorch(root, kit, {
      side: porchSide,
      roofMaterial: roofMat,
      includeRoof: showFull,
      seed: nextSeed(),
    });
  }

  // =========================================================================
  // 7. Optional courtyard vignette base
  // =========================================================================
  if (includeBase) {
    const baseGroup = new THREE.Group();
    baseGroup.name = "courtyard-base";
    root.add(baseGroup);

    // Flatter, smoother low mossy grass mound (top sits at y = 0).
    const moundGeo = createSketchCylinder(1.0, 1.09, 0.08, 28, 2, {
      amplitude: 0.005,
      frequency: 2.6,
      seed: nextSeed(),
    });
    const mound = addPlain(baseGroup, moundGeo, kit.grass, 0, -0.04, 0);
    attachInk(mound, moundGeo, INK_THRESHOLD);

    // Stone apron slab grounding the cottage.
    addSketch(
      baseGroup,
      1.26,
      0.036,
      1.06,
      kit.apron,
      0,
      0.012,
      0.02,
      {
        amplitude: 0.014,
        frequency: 3.5,
        lockBottom: true,
        widthSegments: 7,
        heightSegments: 2,
        depthSegments: 6,
      }
    );

    // Delicate, low dry-stone garden wall tucked to the front-left of the door.
    addDryStoneWall(baseGroup, kit, {
      x: -0.82,
      z: 0.486,
      length: 0.48,
      rotationY: Math.PI / 2,
      seed: nextSeed(),
    });
    addDryStoneWall(baseGroup, kit, {
      x: -0.555,
      z: 0.72,
      length: 0.37,
      seed: nextSeed(),
    });

    // Two small sage / wildflower shrub tufts tucked beside the wall.
    const addShrubTuft = (
      px: number,
      pz: number,
      tuftScale: number,
      bloomMat: THREE.Material
    ): void => {
      const tuft = new THREE.Group();
      tuft.position.set(px, 0.01, pz);
      tuft.scale.setScalar(tuftScale);
      baseGroup.add(tuft);

      const leafGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.03, 1), {
        amplitude: 0.004,
        frequency: 8,
        seed: nextSeed(),
      });
      const leafOffsets: Array<[number, number, number, number]> = [
        [0, 0.04, 0, 1.0],
        [0.038, 0.028, 0.014, 0.82],
        [-0.036, 0.03, -0.01, 0.86],
        [0.01, 0.034, -0.038, 0.78],
        [-0.008, 0.03, 0.036, 0.8],
        [0.026, 0.046, 0.024, 0.66],
        [-0.024, 0.045, -0.02, 0.62],
      ];
      for (const [ox, oy, oz, sc] of leafOffsets) {
        const leaf = new THREE.Mesh(leafGeo, kit.sage);
        leaf.position.set(ox, oy, oz);
        leaf.scale.set(sc, sc * 1.12, sc);
        leaf.castShadow = true;
        leaf.receiveShadow = true;
        tuft.add(leaf);
      }

      // Tiny wildflower blossoms dotted over the sage leaves.
      const blossomGeo = new THREE.IcosahedronGeometry(0.014, 1);
      const flowerOffsets: Array<[number, number, number]> = [
        [0.012, 0.088, 0.01],
        [-0.034, 0.068, 0.02],
        [0.032, 0.066, -0.02],
      ];
      for (const [fx, fy, fz] of flowerOffsets) {
        addPlain(tuft, blossomGeo, bloomMat, fx, fy, fz);
      }
    };
    addShrubTuft(-0.89, 0.43, 1.0, kit.thatchRoof);
    addShrubTuft(-0.56, 0.8, 0.82, kit.terracottaRoof);

    // Clean stepping stones leading from the arched front door to the mound edge.
    const stones: Array<[number, number, number]> = [
      [-0.21, 0.665, 0.085],
      [-0.19, 0.77, 0.078],
      [-0.225, 0.872, 0.082],
      [-0.2, 0.962, 0.07],
    ];
    for (const [sx, sz, radius] of stones) {
      const stoneGeo = createSketchCylinder(radius, radius * 1.04, 0.03, 16, 1, {
        amplitude: 0.003,
        frequency: 5,
        seed: nextSeed(),
      });
      const stone = addPlain(baseGroup, stoneGeo, kit.apron, sx, 0.014, sz);
      attachInk(stone, stoneGeo, 30);
    }
  }

  // =========================================================================
  // 8. Lifecycle state dressing (scaffolding, ruin, blueprint, fire overlay)
  // =========================================================================
  const stateBounds: StateBounds = {
    width: GROUND_W,
    depth: GROUND_D,
    groundHeight: GROUND_H,
    totalHeight: RIDGE_BASE_Y,
  };

  if (isBuilding) {
    addScaffolding(root, kit, stateBounds, nextSeed());
  }
  if (isRuined) {
    addRubbleAndOvergrowth(root, kit, stateBounds, nextSeed());
  }
  if (isBlueprint) {
    addBlueprintStakes(root, kit, stateBounds, nextSeed());
  }
  let fireOverlay: FireOverlayInstance | null = null;
  if (isBurning) {
    fireOverlay = createFireOverlay(stateBounds, nextSeed());
    root.add(fireOverlay.group);
  }

  const wear = options.wear;
  if (
    wear &&
    ((wear.age ?? 0) > 0.08 ||
      (wear.scorch ?? 0) > 0.06 ||
      (wear.overgrowth ?? 0) > 0.06)
  ) {
    addWearDressing(root, kit, stateBounds, wear, nextSeed(), {
      season: options.season,
    });
  }

  // Bake all static geometry + ink into one draw call per shared material.
  mergeStaticGroup(root);

  // =========================================================================
  // Lifecycle: animation + disposal
  // =========================================================================
  const update = (elapsed: number, duskFactor: number): void => {
    const dusk = clamp01(duskFactor);
    const flicker = 1 + Math.sin(elapsed * 2.3) * 0.025;
    kit.setDusk(dusk);
    kit.windowGlass.emissiveIntensity *= flicker;

    kit.smoke.opacity = 0.28 - dusk * 0.06;

    for (const puff of smokePuffs) {
      const t = (elapsed * 0.17 + puff.phase) % 1;
      const rise = t * 0.56;
      const drift = Math.pow(t, 1.35);
      puff.mesh.position.set(
        CHIM_X +
          Math.sin(elapsed * 0.8 + puff.sway) * 0.03 * t +
          puff.lateral * drift,
        SMOKE_BASE_Y + rise,
        CHIM_Z +
          Math.cos(elapsed * 0.6 + puff.sway * 1.3) * 0.022 * t -
          drift * 0.03
      );
      const scale =
        0.04 +
        Math.sin(Math.min(1, t * 1.4) * Math.PI * 0.5) * 0.06 +
        t * 0.045;
      // Wash-like wisp: stretched along the rise and feathering outward.
      puff.mesh.scale.set(
        scale * (1.2 + t * 0.55),
        scale * (0.62 + t * 0.5),
        scale * (1.15 + t * 0.5)
      );
      const fade = smoothstep(0, 0.16, t) * (1 - smoothstep(0.55, 1, t));
      puff.mesh.visible = fade > 0.01;
    }

    fireOverlay?.update(elapsed);
  };

  const dispose = (): void => {
    if (fireOverlay) {
      fireOverlay.dispose();
      fireOverlay = null;
    }
    const geometries = new Set<THREE.BufferGeometry>();
    root.traverse((obj) => {
      const geometry = (obj as { geometry?: THREE.BufferGeometry }).geometry;
      if (geometry) geometries.add(geometry);
    });
    for (const geometry of geometries) geometry.dispose();
    if (ownsKit) kit.dispose();
    root.clear();
  };

  update(0, 0);

  return { group: root, update, dispose };
}
