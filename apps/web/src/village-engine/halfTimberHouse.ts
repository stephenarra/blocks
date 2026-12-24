/**
 * Shared storybook half-timber house builder.
 *
 * One geometry path for the live `cottage` housing tiers (cottage → lodge →
 * inn), the live `inn`, and Hero Studio previews. The builder is
 * live-safe: it depends only on the registry, parts, kit and sketch geometry,
 * never on Studio modules. Hero Studio wraps it in `heroCottage.ts`.
 *
 * World scale: base footprint ~1.15 × 0.95, height ~1.65 (lodge), centred at
 * origin with the ground plane at y = 0. Live village builders fit the whole
 * house (including roof overhangs and side lean-to) inside one 1×1 cell.
 */

import * as THREE from "three";

import { mergeStaticGroup } from "./batch";
import {
  compositionHasAttachment,
  type BuildingComposition,
  type VillageHousingTier,
} from "./buildingRegistry";
import type { VillageMaterialKit } from "./kit";
import {
  addArchedDoor,
  addChimneyStack,
  addCornerQuoins,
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
  FireOverlayInstance,
  StateBounds,
} from "./stateParts";

export interface HalfTimberHouseInstance {
  group: THREE.Group;
  update(elapsed: number, duskFactor: number): void;
  dispose(): void;
}

export interface HalfTimberHouseOptions {
  seed?: number;
  kit: VillageMaterialKit;
  /** Precomposed registry definition for the active lifecycle/season/tier. */
  composition: BuildingComposition;
  /** Explicit housing tier; defaults to the composition tier. */
  housingTier?: VillageHousingTier;
  /** Roof material override; defaults to the kit's terracotta roof. */
  roofMaterial?: THREE.Material;
  /** Side lean-to placement. Defaults to the right side. */
  porchSide?: "right" | "left" | "none";
  /** Mount the Studio courtyard vignette when `courtyard-base` is active. */
  includeBase?: boolean;
  /**
   * Mount scaffolding/ruin/fire/wear inside the group (Studio close-ups).
   * Live village builders leave these to the mesh-layer overlays.
   */
  lifecycleDressing?: boolean;
  /** Scale to the live village footprint (0.86). Studio previews stay 1:1. */
  liveScale?: boolean;
  /** Root group name; defaults to `live-cottage` / `live-inn`. */
  rootName?: string;
  /**
   * Bake static geometry with `mergeStaticGroup` (Studio). Live builders
   * return raw groups so the mesh layer can merge and batch them with the
   * rest of the settlement.
   */
  mergeStatic?: boolean;
}

interface SmokePuff {
  mesh: THREE.Mesh;
  phase: number;
  lateral: number;
  sway: number;
}

interface LaundryPiece {
  object: THREE.Object3D;
  phase: number;
  speed: number;
  amp: number;
  baseRotX: number;
  baseRotZ: number;
}

const INK_THRESHOLD = 22;

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function smoothstep(edge0: number, edge1: number, value: number): number {
  const t = clamp01((value - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

export function createHalfTimberHouse(
  options: HalfTimberHouseOptions
): HalfTimberHouseInstance {
  const seed = options.seed ?? 1;
  const kit = options.kit;
  const composition = options.composition;
  const state: BuildingLifecycleState = composition.state;
  const isBlueprint = state === "blueprint";
  const isBuilding = state === "building";
  const isRuined = state === "ruined";
  const housingTier =
    options.housingTier ?? composition.housingTier ?? "cottage";
  const isInn = composition.kind === "inn" || housingTier === "inn";
  const hasUpperStorey = isInn || housingTier !== "cottage";
  const showFull = composition.tiers.roof;
  const showUpper = composition.tiers.upperTimber && hasUpperStorey;
  const showRoof = composition.tiers.roof;
  const showChimney = composition.tiers.chimney;
  const roofMat = options.roofMaterial ?? kit.terracottaRoof;
  const includeBase = options.includeBase === true;
  const lifecycleDressing = options.lifecycleDressing === true;
  const porchSide = options.porchSide ?? "right";
  const liveScale = options.liveScale === true;
  const mergeStatic = options.mergeStatic !== false;
  // Live map LOD: at settlement distance the painted roof/plaster masses carry
  // the watercolor read, so hero-only exposed roof carpentry (bargeboards,
  // rafter tails, gable beams, purlins) is omitted instead of turning every
  // house into a dark mass of wood. Studio previews keep the full framing.
  const showRoofFraming = !liveScale;

  const hasLeadedWindows =
    compositionHasAttachment(composition, "cottage-leaded-windows") ||
    (isInn && compositionHasAttachment(composition, "inn-identity"));
  const hasSideLeanTo =
    compositionHasAttachment(composition, "cottage-side-lean-to") ||
    (isInn && compositionHasAttachment(composition, "inn-identity"));
  const hasChimneySmoke =
    compositionHasAttachment(composition, "cottage-chimney-smoke") ||
    compositionHasAttachment(composition, "inn-chimney-smoke");
  const hasDormer = compositionHasAttachment(
    composition,
    "cottage-roof-dormer"
  );
  const hasSecondChimney = compositionHasAttachment(
    composition,
    "cottage-second-chimney"
  );
  const hasLaundryLine = compositionHasAttachment(
    composition,
    "cottage-laundry-line"
  );
  const hasDoorstepProp = compositionHasAttachment(
    composition,
    "cottage-doorstep-prop"
  );
  const hasCourtyardBase = compositionHasAttachment(
    composition,
    "courtyard-base"
  );

  const root = new THREE.Group();
  root.name = options.rootName ?? (isInn ? "live-inn" : "live-cottage");
  root.userData["lifecycleState"] = state;
  root.userData["season"] = composition.season;
  root.userData["scope"] = composition.scope;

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

  // --- Dimensions ----------------------------------------------------------
  // Inn broadens and deepens the whole massing; lodge keeps the hero
  // footprint and adds the jettied upper storey.
  const widthScale = isInn ? 1.16 : 1;
  const depthScale = isInn ? 1.06 : 1;

  const GROUND_W = 1.08 * widthScale;
  const GROUND_H = 0.56;
  const GROUND_D = 0.88 * depthScale;

  const UPPER_W = 1.18 * widthScale;
  const UPPER_H = 0.5;
  const UPPER_D = 0.96 * depthScale;
  const UPPER_Y0 = GROUND_H;
  const UPPER_CY = UPPER_Y0 + UPPER_H / 2;
  const UPPER_TOP = hasUpperStorey ? UPPER_Y0 + UPPER_H : UPPER_Y0;
  const UPPER_HX = UPPER_W / 2;
  const UPPER_HZ = UPPER_D / 2;

  const ROOF_W = 1.34 * widthScale;
  const ROOF_H = 0.58;
  const ROOF_D = 1.14 * depthScale;
  const ROOF_SAG = 0.045;
  const ROOF_FLARE = 0.04;
  const ROOF_CY = UPPER_TOP + ROOF_H / 2 - 0.035;
  const RIDGE_BASE_Y = ROOF_CY + ROOF_H / 2;
  const HALF_ROOF_D = ROOF_D / 2;
  const HALF_ROOF_W = ROOF_W / 2;
  const GABLE_BASE_Y = UPPER_TOP + 0.012;
  const GABLE_H = 0.515;
  const GABLE_HALF_D = (hasUpperStorey ? UPPER_D : GROUND_D) / 2;

  // =========================================================================
  // 1. Ground floor — battered stone drum, plinth, quoins, arched door
  // =========================================================================
  const groundGroup = new THREE.Group();
  groundGroup.name = isBlueprint ? "foundation-plinth" : "ground-floor";
  root.add(groundGroup);

  if (isBlueprint) {
    // Blueprint state shows only the stone foundation plinth.
    addSketch(
      groundGroup,
      GROUND_W + 0.06,
      0.1,
      GROUND_D + 0.06,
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
      GROUND_W - 0.02,
      0.08,
      GROUND_D - 0.02,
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
      GROUND_W + 0.06,
      0.1,
      GROUND_D + 0.06,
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
    addCornerQuoins(groundGroup, kit, {
      seed: nextSeed(),
      cornerX: GROUND_W / 2 + 0.02,
      cornerZ: GROUND_D / 2 + 0.02,
      count: 5,
    });

    // Recessed arched wooden door (front +Z, off-centre left).
    addArchedDoor(groundGroup, kit, {
      seed: nextSeed(),
      x: -0.21 * Math.min(widthScale, 1.08),
      z: GROUND_D / 2 + 0.002,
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
      simplified: !showRoofFraming,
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
      for (const baseX of rafterXs) {
        const rx = baseX * widthScale;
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

    // Exposed roof carpentry lives in one hero-only group. Live map houses
    // skip it so the roof reads as a painted watercolor mass rather than dark
    // wood framing.
    const roofFraming = new THREE.Group();
    roofFraming.name = "roof-framing";
    if (showRoofFraming) roofGroup.add(roofFraming);

    // Thick dark-oak bargeboards framing both gable ends.
    const bargeRun = HALF_ROOF_D + ROOF_FLARE;
    const bargeRise = ROOF_H - ROOF_FLARE * 0.35;
    const bargeLength = Math.hypot(bargeRun, bargeRise) + 0.035;
    const bargeAngle = Math.atan2(bargeRise, bargeRun);
    for (const gx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addSketch(
          roofFraming,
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
        roofFraming,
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
    const rafterStart = -(HALF_ROOF_W - 0.1);
    const rafterSpan = ROOF_W - 0.2;
    for (const sz of [-1, 1]) {
      for (let i = 0; i < rafterCount; i += 1) {
        const rx = rafterStart + (rafterSpan * i) / (rafterCount - 1);
        addSketch(
          roofFraming,
          0.046,
          0.038,
          0.21,
          kit.darkTimber,
          rx,
          UPPER_TOP - 0.045,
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
    const ridgePieceLength = 0.28 * widthScale;
    const ridgeStart = -(HALF_ROOF_W - 0.13);
    const ridgeSpan = (HALF_ROOF_W - 0.13) * 2;
    for (let i = 0; i < ridgeSegmentCount; i += 1) {
      const rx = ridgeStart + (ridgeSpan * i) / (ridgeSegmentCount - 1);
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
      finial.position.set(gx * (HALF_ROOF_W + 0.005), RIDGE_BASE_Y + 0.012, 0);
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
        roofFraming,
        0.036,
        0.052,
        GABLE_HALF_D * 2 + 0.03,
        kit.oak,
        frameX,
        GABLE_BASE_Y + 0.022,
        0,
        { amplitude: 0.004, frequency: 5, lockBottom: false }
      );
      // Vertical king post.
      addSketch(
        roofFraming,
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
      const strutLength = GABLE_HALF_D * 0.9;
      for (const sz of [-1, 1]) {
        const midZ = sz * GABLE_HALF_D * 0.46;
        const midY = GABLE_BASE_Y + 0.135;
        const strutAngle = sz * 0.515;
        addSketch(
          roofFraming,
          0.034,
          0.044,
          strutLength,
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
        roofFraming,
        0.034,
        0.04,
        GABLE_HALF_D * 0.52,
        kit.oak,
        frameX,
        GABLE_BASE_Y + 0.245,
        0,
        { amplitude: 0.003, frequency: 5, lockBottom: false }
      );
    }

    // Optional dormer peeking from the upper roof slope.
    if (hasDormer && hasUpperStorey) {
      const dormerGroup = new THREE.Group();
      dormerGroup.name = "roof-dormer";
      const dormerSideZ = (seed & 1) === 0 ? 1 : -1;
      const dormerSideX = (seed & 2) === 0 ? 1 : -1;
      dormerGroup.position.set(
        dormerSideX * 0.22 * widthScale,
        GABLE_BASE_Y + ROOF_H * 0.25,
        dormerSideZ * 0.26 * depthScale
      );
      dormerGroup.rotation.y = dormerSideZ === 1 ? 0 : Math.PI;
      roofGroup.add(dormerGroup);

      // Bowed plaster dormer body jutting out from the roof slope.
      addSketch(
        dormerGroup,
        0.2,
        0.19,
        0.16,
        kit.plaster,
        0,
        0.095,
        0,
        {
          amplitude: 0.005,
          frequency: 4.5,
          lockBottom: false,
          batter: 0.06,
          belly: 0.03,
        }
      );
      // Tiny gable roof crowning the dormer (ridge perpendicular to the main roof).
      const dormerRoofGeo = createSketchRoof(0.24, 0.1, 0.24, {
        sag: 0.008,
        eavesFlare: 0.012,
        amplitude: 0.004,
        frequency: 5,
        seed: nextSeed(),
      });
      const dormerRoof = addPlain(
        dormerGroup,
        dormerRoofGeo,
        roofMat,
        0,
        0.235,
        0.01
      );
      dormerRoof.rotation.y = Math.PI / 2;
      attachInk(dormerRoof, dormerRoofGeo, INK_THRESHOLD);
      // Timber fascia under the little gable.
      if (showRoofFraming) {
        addSketch(
          dormerGroup,
          0.22,
          0.032,
          0.03,
          kit.darkTimber,
          0,
          0.18,
          0.085,
          { amplitude: 0.003, frequency: 5, lockBottom: false }
        );
      }
      // Warm amber glass + mullions set into the front face.
      addSketch(
        dormerGroup,
        0.105,
        0.105,
        0.02,
        kit.darkTimber,
        0,
        0.1,
        0.082,
        { amplitude: 0.002, frequency: 6, lockBottom: false }
      );
      addPlain(
        dormerGroup,
        new THREE.BoxGeometry(0.085, 0.085, 0.014),
        kit.windowGlass,
        0,
        0.1,
        0.094
      );
      addSketch(
        dormerGroup,
        0.012,
        0.09,
        0.012,
        kit.oak,
        0,
        0.1,
        0.102,
        { amplitude: 0.0015, frequency: 6, lockBottom: false }
      );
      addSketch(
        dormerGroup,
        0.09,
        0.012,
        0.012,
        kit.oak,
        0,
        0.1,
        0.102,
        { amplitude: 0.0015, frequency: 6, lockBottom: false }
      );
      // Small flowerbox under the dormer glass.
      addSketch(
        dormerGroup,
        0.16,
        0.032,
        0.05,
        kit.oak,
        0,
        0.026,
        0.094,
        { amplitude: 0.003, frequency: 5, lockBottom: false }
      );
    }
  }

  // =========================================================================
  // 4. Multi-pane leaded windows
  // =========================================================================
  if (showFull && hasLeadedWindows && hasUpperStorey) {
    addLeadedWindow(upperGroup, kit, {
      x: -0.38 * widthScale,
      y: UPPER_Y0 + 0.3,
      z: UPPER_HZ + 0.003,
      width: 0.19,
      height: 0.21,
      columns: 2,
      rows: 2,
      shutters: true,
      seed: nextSeed(),
    });
    addLeadedWindow(upperGroup, kit, {
      x: 0.07 * widthScale,
      y: UPPER_Y0 + 0.3,
      z: UPPER_HZ + 0.003,
      width: 0.23,
      height: 0.25,
      columns: 3,
      rows: 2,
      shutters: true,
      seed: nextSeed(),
    });
  }

  // Front ground floor right window.
  if (!isBlueprint && hasLeadedWindows) {
    addLeadedWindow(groundGroup, kit, {
      x: 0.3 * widthScale,
      y: 0.335,
      z: GROUND_D / 2 + 0.003,
      width: 0.23,
      height: 0.22,
      columns: 2,
      rows: 2,
      seed: nextSeed(),
    });
    if (!hasUpperStorey) {
      // Single-storey cottage gets a second front light beside the door.
      addLeadedWindow(groundGroup, kit, {
        x: 0.02 * widthScale,
        y: 0.335,
        z: GROUND_D / 2 + 0.003,
        width: 0.16,
        height: 0.21,
        columns: 2,
        rows: 2,
        seed: nextSeed(),
      });
    }
  }

  // Left (-X) side windows — upper storey and ground floor.
  if (showFull && hasLeadedWindows && hasUpperStorey) {
    addLeadedWindow(upperGroup, kit, {
      x: -(UPPER_HX + 0.003),
      y: UPPER_Y0 + 0.28,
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
  if (!isBlueprint && hasLeadedWindows) {
    addLeadedWindow(groundGroup, kit, {
      x: -(GROUND_W / 2 + 0.008),
      y: 0.34,
      z: -0.02 * depthScale,
      rotationY: -Math.PI / 2,
      width: 0.2,
      height: 0.2,
      columns: 2,
      rows: 2,
      seed: nextSeed(),
    });
  }

  // Gable peak windows on both ends.
  if (showRoof && hasLeadedWindows) {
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
  const CHIM_X = 0.36 * widthScale;
  const CHIM_Z = -0.22 * depthScale;
  const smokePuffs: SmokePuff[] = [];
  let SMOKE_BASE_Y = RIDGE_BASE_Y + 0.45;
  let smokeOuter: THREE.Group | null = null;
  if (hasChimneySmoke) {
    // Stable per-kind smoke node, even while construction hides the stack.
    smokeOuter = new THREE.Group();
    smokeOuter.name = isInn ? "inn-smoke" : "cottage-smoke";
    smokeOuter.userData.dynamic = true;
    root.add(smokeOuter);
  }
  if (showChimney) {
    const { smokeGroup, emitterY } = addChimneyStack(root, kit, {
      x: CHIM_X,
      z: CHIM_Z,
      baseY: UPPER_TOP + 0.14,
      height: hasUpperStorey ? 0.66 : 0.5,
      width: 0.21,
      depth: 0.19,
      seed: nextSeed(),
      smokeCount: hasChimneySmoke ? 5 : 0,
    });
    SMOKE_BASE_Y = emitterY;
    if (smokeGroup) {
      // Keep the `chimney-smoke` node expected by registry attachments under
      // the stable per-kind wrapper.
      root.remove(smokeGroup);
      smokeOuter?.add(smokeGroup);

      let smokeIndex = 0;
      const childCount = smokeGroup.children.length;
      smokeGroup.traverse((node) => {
        const candidate = node as THREE.Mesh;
        if (candidate.isMesh !== true) return;
        const index = smokeIndex;
        smokeIndex += 1;
        smokePuffs.push({
          mesh: candidate,
          phase: index / Math.max(1, childCount),
          lateral: (index % 2 === 0 ? 1 : -1) * (0.025 + index * 0.008),
          sway: 0.5 + index * 0.37,
        });
      });
    }
  }

  // =========================================================================
  // 5b. Inn second crooked chimney
  // =========================================================================
  if (showRoof && hasSecondChimney && isInn) {
    const secondChimney = new THREE.Group();
    secondChimney.name = "second-chimney";
    secondChimney.position.set(
      -CHIM_X - 0.16,
      UPPER_TOP + 0.16,
      (seed & 2) === 0 ? 0.14 : -0.16
    );
    secondChimney.rotation.set(0.02, 0, -0.05);
    root.add(secondChimney);
    addChimneyStack(secondChimney, kit, {
      x: 0,
      z: 0,
      baseY: 0,
      height: 0.34,
      width: 0.165,
      depth: 0.15,
      potHeight: 0.11,
      seed: nextSeed(),
      smokeCount: 0,
    });
  }

  // =========================================================================
  // 5c. Jettied clock-and-bell turret — far-read landmark on inn roofs
  // =========================================================================
  if (isInn && showRoof) {
    const clockTower = new THREE.Group();
    clockTower.name = "inn-clock-tower";
    clockTower.userData.dynamic = true;
    clockTower.position.set(0.34 * widthScale, UPPER_TOP - 0.02, 0.4 * depthScale);
    root.add(clockTower);

    // Stone corbel base sitting on the jettied upper storey.
    addSketch(
      clockTower,
      0.27,
      0.12,
      0.2,
      kit.stone,
      0,
      0.06,
      0,
      {
        batter: 0.09,
        amplitude: 0.008,
        frequency: 4.5,
        lockBottom: false,
        widthSegments: 4,
        heightSegments: 2,
        depthSegments: 4,
      }
    );

    // Plaster clock stage framed in dark timber.
    addSketch(
      clockTower,
      0.23,
      0.32,
      0.16,
      kit.plaster,
      0,
      0.28,
      0,
      {
        amplitude: 0.007,
        frequency: 4.5,
        lockBottom: false,
        widthSegments: 5,
        heightSegments: 3,
        depthSegments: 4,
      }
    );
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addSketch(
          clockTower,
          0.032,
          0.34,
          0.032,
          kit.darkTimber,
          sx * 0.1,
          0.28,
          sz * 0.066,
          {
            amplitude: 0.003,
            frequency: 5,
            lockBottom: false,
            widthSegments: 1,
            heightSegments: 2,
            depthSegments: 1,
          }
        );
      }
    }
    // Oak sill and bell-cage floor.
    addSketch(
      clockTower,
      0.27,
      0.038,
      0.19,
      kit.oak,
      0,
      0.11,
      0,
      { amplitude: 0.004, frequency: 5, lockBottom: false }
    );
    addSketch(
      clockTower,
      0.27,
      0.04,
      0.19,
      kit.oak,
      0,
      0.455,
      0,
      { amplitude: 0.004, frequency: 5, lockBottom: false }
    );

    // Round clock face on the front jetty, with simple dark hands.
    addCylinder(
      clockTower,
      0.092,
      0.092,
      0.022,
      kit.darkTimber,
      0,
      0.29,
      0.085,
      12,
      1,
      [Math.PI / 2, 0, 0]
    );
    addCylinder(
      clockTower,
      0.072,
      0.072,
      0.014,
      kit.plaster,
      0,
      0.29,
      0.096,
      12,
      1,
      [Math.PI / 2, 0, 0]
    );
    addSketch(
      clockTower,
      0.012,
      0.056,
      0.008,
      kit.darkTimber,
      0.004,
      0.304,
      0.107,
      {
        amplitude: 0.002,
        frequency: 5,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 1,
        depthSegments: 1,
      }
    );
    addSketch(
      clockTower,
      0.042,
      0.012,
      0.008,
      kit.darkTimber,
      0.011,
      0.288,
      0.107,
      {
        amplitude: 0.002,
        frequency: 5,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 1,
        depthSegments: 1,
      }
    );
    addCylinder(
      clockTower,
      0.012,
      0.012,
      0.012,
      kit.ridge,
      0,
      0.29,
      0.112,
      8,
      1,
      [Math.PI / 2, 0, 0]
    );

    // Open timber bell cage above the clock stage — negative space in the sky.
    const bellCage = new THREE.Group();
    bellCage.name = "inn-bell-cage";
    bellCage.position.set(0, 0.455, 0);
    clockTower.add(bellCage);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        addSketch(
          bellCage,
          0.03,
          0.36,
          0.028,
          kit.darkTimber,
          sx * 0.095,
          0.185,
          sz * 0.062,
          {
            amplitude: 0.003,
            frequency: 5,
            lockBottom: false,
            widthSegments: 1,
            heightSegments: 2,
            depthSegments: 1,
          }
        );
      }
    }
    addSketch(
      bellCage,
      0.25,
      0.04,
      0.18,
      kit.oak,
      0,
      0.37,
      0,
      { amplitude: 0.004, frequency: 5, lockBottom: false }
    );
    // Terracotta-shaded bell and iron clapper hanging in the open cage.
    addCylinder(bellCage, 0.025, 0.062, 0.11, kit.ridge, 0, 0.205, 0, 8, 2);
    addCylinder(bellCage, 0.018, 0.018, 0.05, kit.iron, 0, 0.14, 0, 6, 1);

    // Pyramidal terracotta cap + finial clear the cottage ridge band.
    addCylinder(
      bellCage,
      0.02,
      0.18,
      0.28,
      roofMat,
      0,
      0.515,
      0,
      4,
      3,
      [0, Math.PI / 4, 0]
    );
    const clockFinial = new THREE.Mesh(
      new THREE.SphereGeometry(0.026, 8, 6),
      kit.ridge
    );
    clockFinial.position.set(0, 0.665, 0);
    clockFinial.castShadow = true;
    bellCage.add(clockFinial);
  }

  // =========================================================================
  // 6. Asymmetric side lean-to porch / shed
  // =========================================================================
  if (porchSide !== "none" && !isBlueprint && hasSideLeanTo) {
    addLeanToPorch(root, kit, {
      side: porchSide,
      attachX: hasUpperStorey ? UPPER_HX : GROUND_W / 2,
      roofMaterial: roofMat,
      includeRoof: showFull,
      simplified: !showRoofFraming,
      seed: nextSeed(),
    });
  }

  // =========================================================================
  // 7. Optional courtyard vignette base (Studio)
  // =========================================================================
  if (includeBase && hasCourtyardBase) {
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
    const addDryStoneWall = (
      parent: THREE.Object3D,
      wx: number,
      wz: number,
      length: number,
      rotationY = 0
    ): void => {
      const wallGroup = new THREE.Group();
      wallGroup.position.set(wx, 0.012, wz);
      wallGroup.rotation.y = rotationY;
      parent.add(wallGroup);
      const courseCount = 4;
      const stoneCount = Math.max(3, Math.round(length / 0.085));
      for (let course = 0; course < courseCount; course += 1) {
        for (let i = 0; i < stoneCount; i += 1) {
          const jitter = (nextSeed() % 100) / 100 - 0.5;
          const stoneWidth = (length / stoneCount) * 1.04;
          const h = 0.034 + (nextSeed() % 10) * 0.0012;
          addSketch(
            wallGroup,
            stoneWidth,
            h,
            0.085,
            course % 2 === 0 ? kit.stone : kit.quoin,
            -length / 2 + (i + 0.5) * (length / stoneCount),
            course * 0.04 + h / 2 + jitter * 0.003,
            jitter * 0.012,
            {
              amplitude: 0.005,
              frequency: 5,
              lockBottom: false,
              widthSegments: 2,
              heightSegments: 2,
              depthSegments: 2,
            }
          );
        }
      }
    };
    addDryStoneWall(baseGroup, -0.82, 0.486, 0.48, Math.PI / 2);
    addDryStoneWall(baseGroup, -0.555, 0.72, 0.37);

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
  // 8. Doorstep prop
  // =========================================================================
  if (hasDoorstepProp && !isBlueprint) {
    const doorstep = new THREE.Group();
    doorstep.name = "cottage-doorstep-prop";
    const propX = 0.31 * widthScale;
    const propZ = GROUND_D / 2 + 0.115;
    doorstep.position.set(propX, 0.012, propZ);
    root.add(doorstep);
    const propRoll = seed % 2;
    if (propRoll === 0) {
      const barrel = new THREE.Group();
      barrel.position.y = 0.0;
      barrel.rotation.y = (seed % 97) * 0.065;
      doorstep.add(barrel);
      addCylinder(
        barrel,
        0.038,
        0.043,
        0.056,
        kit.oak,
        0,
        0.045,
        0,
        8,
        3,
        undefined,
        false
      );
      addCylinder(
        barrel,
        0.035,
        0.038,
        0.04,
        kit.oak,
        0,
        0.093,
        0,
        8,
        2,
        undefined,
        false
      );
      for (const hoopY of [0.02, 0.055, 0.095]) {
        addCylinder(
          barrel,
          0.044,
          0.044,
          0.011,
          kit.darkTimber,
          0,
          hoopY,
          0,
          8,
          1,
          undefined,
          false
        );
      }
    } else {
      addSketch(
        doorstep,
        0.12,
        0.115,
        0.115,
        kit.oak,
        0,
        0.058,
        0,
        {
          amplitude: 0.005,
          frequency: 5.5,
          lockBottom: false,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 2,
        }
      );
      addSketch(
        doorstep,
        0.14,
        0.02,
        0.025,
        kit.darkTimber,
        0,
        0.108,
        0.05,
        { amplitude: 0.003, frequency: 5, lockBottom: false }
      );
    }
  }

  // =========================================================================
  // 9. Laundry line (dynamic dressing)
  // =========================================================================
  const laundryPieces: LaundryPiece[] = [];
  if (hasLaundryLine && !isBlueprint) {
    const laundryRoot = new THREE.Group();
    laundryRoot.name = "laundry-line";
    laundryRoot.userData.dynamic = true;
    root.add(laundryRoot);

    const roll = seed % 100;
    const side = roll % 2 === 0 ? 1 : -1;
    const lineZ = GROUND_D / 2 + 0.13;
    const lineY = 0.47;
    const span = 0.28;
    const centerX = side * 0.06;
    for (const endX of [-span, span]) {
      addCylinder(
        laundryRoot,
        0.009,
        0.013,
        0.5,
        kit.darkTimber,
        centerX + endX,
        0.25,
        lineZ,
        5,
        2,
        undefined,
        false
      );
    }
    addCylinder(
      laundryRoot,
      0.006,
      0.006,
      span * 2,
      kit.darkTimber,
      centerX,
      lineY,
      lineZ,
      4,
      1,
      [0, 0, Math.PI / 2],
      false
    );

    const clothMaterials = [kit.plaster, kit.terracottaRoof, kit.thatchRoof, kit.oak];
    const clothCount = 3 + (roll % 2);
    for (let i = 0; i < clothCount; i += 1) {
      const offset = -0.17 + (i / Math.max(1, clothCount - 1)) * 0.34;
      const pivot = new THREE.Group();
      pivot.name = "laundry-cloth";
      pivot.position.set(centerX + offset, lineY - 0.012, lineZ);
      laundryRoot.add(pivot);
      const width = 0.062 + ((i * 13 + roll) % 5) * 0.006;
      const height = 0.105 + ((i * 7 + roll) % 4) * 0.012;
      addSketch(
        pivot,
        width,
        height,
        0.012,
        clothMaterials[(i + roll) % clothMaterials.length]!,
        0,
        -height / 2,
        0,
        {
          amplitude: 0.004,
          frequency: 5,
          lockBottom: false,
          batter: 0.03,
          belly: 0.02,
        },
        undefined,
        false
      );
      laundryPieces.push({
        object: pivot,
        phase: (i / clothCount) * Math.PI * 2 + (roll % 9) * 0.17,
        speed: 1.45 + ((i + roll) % 4) * 0.22,
        amp: 0.16 + ((i + roll) % 3) * 0.035,
        baseRotX: 0,
        baseRotZ: 0,
      });
    }
  }

  // =========================================================================
  // 10. Lifecycle state dressing (Studio close-ups)
  // =========================================================================
  const stateBounds: StateBounds = {
    width: GROUND_W,
    depth: GROUND_D,
    groundHeight: GROUND_H,
    totalHeight: RIDGE_BASE_Y,
  };
  let fireOverlay: FireOverlayInstance | null = null;
  if (lifecycleDressing) {
    if (compositionHasAttachment(composition, "scaffolding")) {
      addScaffolding(root, kit, stateBounds, nextSeed());
    }
    if (compositionHasAttachment(composition, "ruin-rubble")) {
      addRubbleAndOvergrowth(root, kit, stateBounds, nextSeed());
    }
    if (compositionHasAttachment(composition, "blueprint-stakes")) {
      addBlueprintStakes(root, kit, stateBounds, nextSeed());
    }
    if (compositionHasAttachment(composition, "fire-overlay")) {
      fireOverlay = createFireOverlay(stateBounds, nextSeed());
      root.add(fireOverlay.group);
    }
    if (compositionHasAttachment(composition, "wear-dressing")) {
      addWearDressing(
        root,
        kit,
        stateBounds,
        {
          age: composition.wear.age,
          scorch: composition.wear.scorch,
          overgrowth: composition.wear.overgrowth,
        },
        nextSeed(),
        { season: composition.season }
      );
    }
  }

  if (mergeStatic) {
    // Bake all static geometry + ink into one draw call per shared material.
    mergeStaticGroup(root);
  }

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

    for (const piece of laundryPieces) {
      const phase = elapsed * piece.speed + piece.phase;
      piece.object.rotation.x =
        piece.baseRotX + Math.sin(phase) * piece.amp * 0.55;
      piece.object.rotation.z =
        piece.baseRotZ + Math.sin(phase * 1.37 + piece.phase) * piece.amp;
      piece.object.scale.x =
        1 - Math.sin(phase * 1.9 + piece.phase) * 0.035;
      piece.object.scale.y =
        1 + Math.sin(phase * 1.6 + piece.phase * 0.6) * 0.055;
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
    root.clear();
  };

  update(0, 0);
  if (liveScale) {
    // Fit the complete static footprint (roof trim overhangs and side lean-to
    // included) inside one 1×1 village cell, then re-center it on the cell.
    // The horizontal scale is constant across tiers so inn visibly
    // widens over lodge/cottage without ever spilling into neighbours, while
    // a slightly taller vertical factor preserves the storybook proportions.
    root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(root);
    const horizontal = 0.47;
    const vertical = 0.66;
    root.position.set(
      -((box.min.x + box.max.x) / 2) * horizontal,
      0,
      -((box.min.z + box.max.z) / 2) * horizontal
    );
    root.scale.set(horizontal, vertical, horizontal);
  }

  return { group: root, update, dispose };
}
