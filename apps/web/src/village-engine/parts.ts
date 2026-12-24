/**
 * Reusable structural parts for the procedural village architecture.
 *
 * Every builder takes `(parent, kit, options)` and draws only with materials
 * from the shared `VillageMaterialKit` (including `kit.inkLine`), so callers
 * can bake static geometry through `mergeStaticGroup` into one draw call per
 * material. All geometry is deterministic for a given seed.
 */

import * as THREE from "three";

import type { VillageMaterialKit } from "./kit";
import {
  createInkEdges,
  createSketchBox,
  createSketchCylinder,
  wobbleGeometry,
} from "./sketchGeometry";
import type { SketchBoxOptions } from "./sketchGeometry";

const DEFAULT_INK_THRESHOLD = 22;

interface BuilderContext {
  kit: VillageMaterialKit;
  nextSeed: () => number;
}

function createSeedSource(seed = 1): () => number {
  let cursor = ((Math.imul(seed | 0, 2654435761) >>> 0) % 900000) + 17;
  return () => {
    cursor = (Math.imul(cursor, 1103515245) + 12345) & 0x7fffffff;
    return cursor || 1;
  };
}

function createInkLine(
  geometry: THREE.BufferGeometry,
  kit: VillageMaterialKit,
  seed: number,
  thresholdAngle = DEFAULT_INK_THRESHOLD
): THREE.Mesh {
  const ink = createInkEdges(geometry, {
    seed,
    thresholdAngle,
  });
  const temporaryMaterial = ink.material as THREE.Material;
  temporaryMaterial.dispose();
  ink.material = kit.inkLine;
  ink.castShadow = false;
  ink.receiveShadow = false;
  return ink;
}

function attachInk(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  kit: VillageMaterialKit,
  seed: number,
  thresholdAngle = DEFAULT_INK_THRESHOLD
): THREE.Mesh {
  const ink = createInkLine(geometry, kit, seed, thresholdAngle);
  parent.add(ink);
  return ink;
}

function addPlain(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  rot?: readonly [number, number, number]
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (rot) mesh.rotation.set(rot[0], rot[1], rot[2]);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addSketch(
  parent: THREE.Object3D,
  ctx: BuilderContext,
  width: number,
  height: number,
  depth: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  boxOpts: SketchBoxOptions = {},
  rot?: readonly [number, number, number],
  ink = true
): THREE.Mesh {
  const geometry = createSketchBox(width, height, depth, {
    seed: ctx.nextSeed(),
    amplitude: 0.006,
    frequency: 4,
    ...boxOpts,
  });
  const mesh = addPlain(parent, geometry, material, x, y, z, rot);
  if (ink) attachInk(mesh, geometry, ctx.kit, ctx.nextSeed());
  return mesh;
}

function addCylinder(
  parent: THREE.Object3D,
  ctx: BuilderContext,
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
): THREE.Mesh {
  const geometry = createSketchCylinder(
    radiusTop,
    radiusBottom,
    height,
    radialSegments,
    heightSegments,
    {
      seed: ctx.nextSeed(),
      amplitude: 0.007,
      frequency: 4,
    }
  );
  const mesh = addPlain(parent, geometry, material, x, y, z, rot);
  if (ink) attachInk(mesh, geometry, ctx.kit, ctx.nextSeed());
  return mesh;
}

// ---------------------------------------------------------------------------
// Corner quoins
// ---------------------------------------------------------------------------

export interface CornerQuoinsOptions {
  /** Outer X face of the stone drum at each corner. */
  cornerX?: number;
  /** Outer Z face of the stone drum at each corner. */
  cornerZ?: number;
  /** Alternating quoin blocks per corner. */
  count?: number;
  /** Centre Y of the lowest quoin. */
  startY?: number;
  /** Vertical spacing between quoins. */
  stepY?: number;
  /** Height of each quoin block. */
  height?: number;
  /** Thickness of the short arm. */
  thickness?: number;
  /** Length of the long arm. */
  longLength?: number;
  seed?: number;
}

export function addCornerQuoins(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: CornerQuoinsOptions = {}
): void {
  const {
    cornerX = 0.56,
    cornerZ = 0.46,
    count = 5,
    startY = 0.155,
    stepY = 0.099,
    height = 0.094,
    thickness = 0.1,
    longLength = 0.19,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (let level = 0; level < count; level += 1) {
        const longAlongZ =
          (level + (sx > 0 ? 0 : 1) + (sz > 0 ? 0 : 1)) % 2 === 0;
        const y = startY + level * stepY;
        const w = longAlongZ ? thickness : longLength;
        const d = longAlongZ ? longLength : thickness;
        const x =
          sx *
          (longAlongZ
            ? cornerX - thickness / 2
            : cornerX - longLength / 2);
        const z =
          sz *
          (longAlongZ
            ? cornerZ - longLength / 2
            : cornerZ - thickness / 2);
        addSketch(
          parent,
          ctx,
          w,
          height,
          d,
          kit.quoin,
          x + (sz > 0 ? 0.004 : -0.004) * (level % 2 === 0 ? 1 : -1),
          y,
          z + (sx > 0 ? 0.004 : -0.004) * (level % 2 === 0 ? 1 : -1),
          {
            amplitude: 0.005,
            frequency: 5,
            lockBottom: false,
          }
        );
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Arched plank door with stone voussoirs and doorstep
// ---------------------------------------------------------------------------

export interface ArchedDoorOptions {
  x?: number;
  y?: number;
  z?: number;
  /** Leaf width across the arched opening. */
  width?: number;
  /** Opening height from the door bottom to the arch crown. */
  height?: number;
  /** Local Y of the bottom of the plank leaf. */
  baseY?: number;
  rotationY?: number;
  /** Leaf swing in radians; positive opens inward into the doorway. */
  openAngle?: number;
  /** Knocks one plank slightly askew for a damaged ruin. */
  damaged?: boolean;
  seed?: number;
}

export function addArchedDoor(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: ArchedDoorOptions = {}
): THREE.Group {
  const {
    x = -0.21,
    y = 0,
    z = 0.442,
    width = 0.23,
    height = 0.345,
    baseY = 0.1,
    rotationY = 0,
    openAngle = 0,
    damaged = false,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  const doorGroup = new THREE.Group();
  doorGroup.name = "arched-door";
  doorGroup.position.set(x, y, z);
  doorGroup.rotation.y = rotationY;
  parent.add(doorGroup);

  const radius = width / 2;
  // Timber leaf pivots around the left hinge jamb while the stone arch stays put.
  const doorLeaf = new THREE.Group();
  doorLeaf.name = "door-leaf";
  doorLeaf.position.x = -radius;
  doorLeaf.rotation.y = openAngle;
  doorGroup.add(doorLeaf);
  const archCenterY = baseY + height - radius;
  const scale = radius / 0.115;

  // Dark recessed doorway backing.
  const backingHeight = height + 0.075 * scale;
  const backingY = baseY + height / 2 - 0.0225 * scale;
  addPlain(
    doorGroup,
    new THREE.BoxGeometry(width + 0.07 * scale, backingHeight, 0.05),
    kit.darkTimber,
    0,
    backingY,
    0.012
  );

  // Planked arched wooden door cut to the arch.
  const plankCount = 5;
  const plankW = width / plankCount;
  for (let i = 0; i < plankCount; i += 1) {
    const px = -radius + (i + 0.5) * plankW;
    const halfW = Math.min(radius, Math.abs(px) + plankW * 0.48);
    const archRise = Math.sqrt(
      Math.max(0, radius * radius - halfW * halfW)
    );
    const top = archCenterY + archRise;
    const plankHeight = Math.max(0.04, top - baseY);
    const plankMesh = addSketch(
      doorLeaf,
      ctx,
      plankW - 0.004 * scale,
      plankHeight,
      0.026 * scale,
      kit.doorWood,
      px + radius,
      baseY + plankHeight / 2,
      0.04,
      {
        amplitude: 0.003,
        frequency: 6,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 3,
        depthSegments: 1,
      }
    );
    if (damaged && i === 2) {
      plankMesh.position.y -= 0.02;
      plankMesh.position.z += 0.014;
      plankMesh.rotation.z = -0.13;
    }
  }

  // Two horizontal iron strap hinges + ring handle.
  for (const frac of [0.26, 0.58]) {
    const hingeY = baseY + height * frac;
    addSketch(
      doorLeaf,
      ctx,
      0.21 * scale,
      0.022 * scale,
      0.014 * scale,
      kit.iron,
      -0.018 * scale + radius,
      hingeY,
      0.058 * scale,
      { amplitude: 0.0015, frequency: 8, lockBottom: false },
      undefined,
      false
    );
    addPlain(
      doorLeaf,
      new THREE.BoxGeometry(0.024 * scale, 0.03 * scale, 0.018 * scale),
      kit.iron,
      -0.108 * scale + radius,
      hingeY,
      0.06 * scale
    );
  }

  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.024 * scale, 0.0065 * scale, 8, 18),
    kit.iron
  );
  ring.position.set(
    0.068 * scale + radius,
    archCenterY - 0.075 * scale,
    0.066 * scale
  );
  ring.castShadow = true;
  doorLeaf.add(ring);
  addPlain(
    doorLeaf,
    new THREE.CylinderGeometry(
      0.012 * scale,
      0.014 * scale,
      0.02 * scale,
      8
    ),
    kit.iron,
    0.068 * scale + radius,
    archCenterY - 0.047 * scale,
    0.06 * scale,
    [Math.PI / 2, 0, 0]
  );

  // Individual 3D stone voussoirs forming the arch.
  const voussoirCount = 7;
  for (let i = 0; i < voussoirCount; i += 1) {
    const angle = Math.PI * (0.11 + (0.78 * i) / (voussoirCount - 1));
    const vRadius = radius + 0.037 * scale;
    const vx = Math.cos(angle) * vRadius;
    const vy = archCenterY + Math.sin(angle) * vRadius;
    addSketch(
      doorGroup,
      ctx,
      0.064 * scale,
      0.086 * scale,
      0.078 * scale,
      kit.quoin,
      vx,
      vy,
      0.048 * scale,
      {
        amplitude: 0.004,
        frequency: 5,
        lockBottom: false,
        widthSegments: 2,
        heightSegments: 2,
        depthSegments: 1,
      },
      [0, 0, angle - Math.PI / 2]
    );
  }

  // Stone jamb blocks flanking the doorway.
  for (const side of [-1, 1]) {
    for (const jy of [0.17, 0.27]) {
      addSketch(
        doorGroup,
        ctx,
        0.062 * scale,
        0.092 * scale,
        0.07 * scale,
        kit.quoin,
        side * (radius + 0.041 * scale),
        baseY + (jy - 0.1) * scale,
        0.042 * scale,
        {
          amplitude: 0.004,
          frequency: 5,
          lockBottom: false,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 1,
        }
      );
    }
  }

  // Worn stone doorstep slab.
  addSketch(
    doorGroup,
    ctx,
    0.37 * scale,
    0.07 * scale,
    0.17 * scale,
    kit.apron,
    0,
    0.032,
    0.09 * scale,
    {
      amplitude: 0.012,
      frequency: 4.5,
      lockBottom: true,
      widthSegments: 5,
      heightSegments: 2,
      depthSegments: 3,
    }
  );

  return doorGroup;
}

// ---------------------------------------------------------------------------
// Leaded glowing window with optional propped shutters
// ---------------------------------------------------------------------------

export interface LeadedWindowOptions {
  x?: number;
  y?: number;
  z?: number;
  width?: number;
  height?: number;
  columns?: number;
  rows?: number;
  rotationY?: number;
  shutters?: boolean;
  seed?: number;
}

export function addLeadedWindow(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: LeadedWindowOptions = {}
): THREE.Group {
  const {
    x = 0,
    y = 0,
    z = 0,
    width: w = 0.19,
    height: h = 0.21,
    columns = 2,
    rows = 2,
    rotationY = 0,
    shutters = false,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  const win = new THREE.Group();
  win.name = "leaded-window";
  win.position.set(x, y, z);
  win.rotation.y = rotationY;
  parent.add(win);

  // Dark recessed backing.
  addPlain(
    win,
    new THREE.BoxGeometry(w + 0.055, h + 0.055, 0.03),
    kit.darkTimber,
    0,
    0,
    0.004
  );

  // Warm glowing honey glass pane.
  const pane = addPlain(
    win,
    new THREE.BoxGeometry(w, h, 0.014),
    kit.windowGlass,
    0,
    0,
    0.022
  );
  pane.castShadow = false;

  // 3D timber outer frame.
  const frameDepth = 0.052;
  const frameThick = 0.03;
  addSketch(
    win,
    ctx,
    w + frameThick * 2 + 0.01,
    frameThick,
    frameDepth,
    kit.oak,
    0,
    h / 2 + frameThick / 2,
    0.024,
    {
      amplitude: 0.003,
      frequency: 6,
      lockBottom: false,
      widthSegments: 4,
      heightSegments: 1,
      depthSegments: 1,
    }
  );
  addSketch(
    win,
    ctx,
    w + frameThick * 2 + 0.01,
    frameThick,
    frameDepth,
    kit.oak,
    0,
    -h / 2 - frameThick / 2,
    0.024,
    {
      amplitude: 0.003,
      frequency: 6,
      lockBottom: false,
      widthSegments: 4,
      heightSegments: 1,
      depthSegments: 1,
    }
  );
  for (const side of [-1, 1]) {
    addSketch(
      win,
      ctx,
      frameThick,
      h,
      frameDepth,
      kit.oak,
      side * (w / 2 + frameThick / 2),
      0,
      0.024,
      {
        amplitude: 0.003,
        frequency: 6,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 4,
        depthSegments: 1,
      }
    );
  }

  // Projecting timber sill.
  addSketch(
    win,
    ctx,
    w + 0.13,
    0.032,
    0.095,
    kit.darkTimber,
    0,
    -h / 2 - frameThick - 0.008,
    0.048,
    {
      amplitude: 0.004,
      frequency: 5,
      lockBottom: false,
      widthSegments: 5,
      heightSegments: 1,
      depthSegments: 2,
    }
  );

  // Cross muntin bars.
  for (let c = 1; c < columns; c += 1) {
    const mx = -w / 2 + (w * c) / columns;
    addSketch(
      win,
      ctx,
      0.016,
      h,
      0.02,
      kit.darkTimber,
      mx,
      0,
      0.038,
      {
        amplitude: 0.002,
        frequency: 7,
        lockBottom: false,
        widthSegments: 1,
        heightSegments: 3,
        depthSegments: 1,
      }
    );
  }
  for (let r = 1; r < rows; r += 1) {
    const my = -h / 2 + (h * r) / rows;
    addSketch(
      win,
      ctx,
      w,
      0.016,
      0.02,
      kit.darkTimber,
      0,
      my,
      0.038,
      {
        amplitude: 0.002,
        frequency: 7,
        lockBottom: false,
        widthSegments: 3,
        heightSegments: 1,
        depthSegments: 1,
      }
    );
  }

  // Propped-open wooden plank shutters.
  if (shutters) {
    const sw = w * 0.48;
    const sh = h * 1.04;
    const openAngle = 1.02;
    const hingeX = w / 2 + 0.036;
    for (const side of [-1, 1]) {
      const shutterRotY = -side * openAngle;
      const cx = side * hingeX + side * Math.cos(openAngle) * (sw / 2);
      const cz = 0.05 + Math.sin(openAngle) * (sw / 2);
      const shutter = new THREE.Group();
      shutter.position.set(cx, 0, cz);
      shutter.rotation.y = shutterRotY;
      win.add(shutter);

      addSketch(
        shutter,
        ctx,
        sw,
        sh,
        0.022,
        kit.shutter,
        0,
        0,
        0,
        {
          amplitude: 0.004,
          frequency: 5.5,
          lockBottom: false,
          widthSegments: 3,
          heightSegments: 4,
          depthSegments: 1,
        }
      );
      // Plank seam grooves.
      for (const seam of [-0.17, 0.17]) {
        addPlain(
          shutter,
          new THREE.BoxGeometry(0.008, sh * 0.92, 0.006),
          kit.darkTimber,
          seam * sw,
          0,
          0.014
        );
      }
      // Iron hinge straps.
      for (const hy of [-0.22, 0.22]) {
        addPlain(
          shutter,
          new THREE.BoxGeometry(sw * 0.72, 0.016, 0.008),
          kit.iron,
          side * -sw * 0.08,
          hy * sh,
          0.016
        );
      }
    }
  }

  return win;
}

// ---------------------------------------------------------------------------
// Jettied half-timbered upper storey framing
// ---------------------------------------------------------------------------

export interface HalfTimberFrameOptions {
  width?: number;
  height?: number;
  depth?: number;
  /** Bottom Y of the framed storey (jetty level). */
  baseY?: number;
  seed?: number;
  /**
   * Live map LOD: keep only the jetty beam ring, corner posts, eave plate and
   * short corner braces in warm oak so the plaster wall stays luminous instead
   * of collapsing into a block of timber at settlement distance.
   */
  simplified?: boolean;
}

export function addHalfTimberFrame(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: HalfTimberFrameOptions = {}
): void {
  const {
    width = 1.18,
    height = 0.5,
    depth = 0.96,
    baseY = 0.56,
    seed = 1,
    simplified = false,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  const sxScale = width / 1.18;
  const syScale = height / 0.5;
  const szScale = depth / 0.96;
  const hx = width / 2;
  const hz = depth / 2;
  const centerY = baseY + height / 2;
  const top = baseY + height;

  if (simplified) {
    // Slim oak jetty beam ring.
    const beamY = baseY + 0.018 * syScale;
    for (const sz of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        width + 0.06 * sxScale,
        0.068 * syScale,
        0.045 * szScale,
        kit.oak,
        0,
        beamY,
        sz * (hz + 0.008 * szScale),
        { amplitude: 0.005, frequency: 4.5, lockBottom: false }
      );
    }
    for (const sx of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        0.045 * sxScale,
        0.068 * syScale,
        depth + 0.05 * szScale,
        kit.oak,
        sx * (hx + 0.008 * sxScale),
        beamY,
        0,
        { amplitude: 0.005, frequency: 4.5, lockBottom: false }
      );
    }

    const timberDepth = 0.022;
    const frameH = height - 0.018 * syScale;
    const proudZ = hz + 0.005 * szScale;
    const proudX = hx + 0.005 * sxScale;
    for (const sz of [-1, 1]) {
      const z = sz * proudZ;
      for (const sx of [-1, 1]) {
        addSketch(
          parent,
          ctx,
          0.052 * sxScale,
          frameH,
          timberDepth * szScale,
          kit.oak,
          sx * (hx - 0.018 * sxScale),
          centerY,
          z,
          { amplitude: 0.003, frequency: 5, lockBottom: false }
        );
        addSketch(
          parent,
          ctx,
          0.145 * sxScale,
          0.034 * syScale,
          (timberDepth - 0.004) * szScale,
          kit.oak,
          sx * (hx - 0.095 * sxScale),
          baseY + 0.115 * syScale,
          z + sz * 0.002 * szScale,
          { amplitude: 0.003, frequency: 5, lockBottom: false },
          [0, 0, sx * -0.82]
        );
      }
      addSketch(
        parent,
        ctx,
        width + 0.02 * sxScale,
        0.042 * syScale,
        timberDepth * szScale,
        kit.oak,
        0,
        top - 0.028 * syScale,
        z,
        { amplitude: 0.003, frequency: 4.5, lockBottom: false }
      );
    }
    for (const sx of [-1, 1]) {
      const x = sx * proudX;
      for (const sz of [-1, 1]) {
        addSketch(
          parent,
          ctx,
          timberDepth * sxScale,
          frameH,
          0.052 * szScale,
          kit.oak,
          x,
          centerY,
          sz * (hz - 0.018 * szScale),
          { amplitude: 0.003, frequency: 5, lockBottom: false }
        );
        addSketch(
          parent,
          ctx,
          (timberDepth - 0.004) * sxScale,
          0.034 * syScale,
          0.145 * szScale,
          kit.oak,
          x + sx * 0.002 * sxScale,
          baseY + 0.115 * syScale,
          sz * (hz - 0.095 * szScale),
          { amplitude: 0.003, frequency: 5, lockBottom: false },
          [sz * 0.82, 0, 0]
        );
      }
      addSketch(
        parent,
        ctx,
        timberDepth * sxScale,
        0.042 * syScale,
        depth + 0.02 * szScale,
        kit.oak,
        x,
        top - 0.028 * syScale,
        0,
        { amplitude: 0.003, frequency: 4.5, lockBottom: false }
      );
    }
    return;
  }

  // Thick horizontal oak bressummer beam all around the jetty.
  const beamY = baseY + 0.018 * syScale;
  for (const sz of [-1, 1]) {
    addSketch(
      parent,
      ctx,
      width + 0.08 * sxScale,
      0.085 * syScale,
      0.06 * szScale,
      kit.oak,
      0,
      beamY,
      sz * (hz + 0.012 * szScale),
      { amplitude: 0.006, frequency: 4.5, lockBottom: false }
    );
  }
  for (const sx of [-1, 1]) {
    addSketch(
      parent,
      ctx,
      0.06 * sxScale,
      0.085 * syScale,
      depth + 0.06 * szScale,
      kit.oak,
      sx * (hx + 0.012 * sxScale),
      beamY,
      0,
      { amplitude: 0.006, frequency: 4.5, lockBottom: false }
    );
  }

  // Carved timber corbel brackets under the front & back overhangs.
  for (const sz of [-1, 1]) {
    for (const sx of [-1, 1]) {
      const bx = sx * (hx - 0.18 * sxScale);
      const bz = sz * (hz - 0.045 * szScale);
      addSketch(
        parent,
        ctx,
        0.085 * sxScale,
        0.075 * syScale,
        0.065 * szScale,
        kit.darkTimber,
        bx,
        baseY - 0.035 * syScale,
        bz,
        { amplitude: 0.004, frequency: 5, lockBottom: false }
      );
      addSketch(
        parent,
        ctx,
        0.036 * sxScale,
        0.19 * syScale,
        0.05 * szScale,
        kit.oak,
        bx,
        baseY - 0.09 * syScale,
        bz,
        { amplitude: 0.003, frequency: 5, lockBottom: false },
        [sz * 0.55, 0, 0]
      );
    }
  }

  // Proud 3D timber framing on all 4 upper walls.
  const proudZ = hz + 0.008 * szScale;
  const proudX = hx + 0.008 * sxScale;
  const timberDepth = 0.034;
  const frameH = height - 0.012 * syScale;

  for (const sz of [-1, 1]) {
    const z = sz * proudZ;
    for (const sx of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        0.07 * sxScale,
        frameH,
        timberDepth * szScale,
        kit.oak,
        sx * (hx - 0.02 * sxScale),
        centerY,
        z,
        { amplitude: 0.004, frequency: 5, lockBottom: false }
      );
    }
    addSketch(
      parent,
      ctx,
      width + 0.03 * sxScale,
      0.052 * syScale,
      timberDepth * szScale,
      kit.oak,
      0,
      top - 0.028 * syScale,
      z,
      { amplitude: 0.004, frequency: 4.5, lockBottom: false }
    );
    addSketch(
      parent,
      ctx,
      width + 0.01 * sxScale,
      0.046 * syScale,
      timberDepth * szScale,
      kit.oak,
      0,
      baseY + 0.05 * syScale,
      z,
      { amplitude: 0.004, frequency: 4.5, lockBottom: false }
    );
    for (const mx of [-0.18 * sxScale, 0.36 * sxScale]) {
      addSketch(
        parent,
        ctx,
        0.048 * sxScale,
        0.41 * syScale,
        timberDepth * szScale,
        kit.oak,
        mx,
        centerY + 0.01 * syScale,
        z,
        { amplitude: 0.003, frequency: 5, lockBottom: false }
      );
    }
    for (const sx of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        0.17 * sxScale,
        0.044 * syScale,
        (timberDepth - 0.004) * szScale,
        kit.darkTimber,
        sx * (hx - 0.12 * sxScale),
        baseY + 0.135 * syScale,
        z + sz * 0.002 * szScale,
        { amplitude: 0.003, frequency: 5, lockBottom: false },
        [0, 0, sx * -0.82]
      );
    }
  }

  for (const sx of [-1, 1]) {
    const x = sx * proudX;
    for (const sz of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        timberDepth * sxScale,
        frameH,
        0.07 * szScale,
        kit.oak,
        x,
        centerY,
        sz * (hz - 0.03 * szScale),
        { amplitude: 0.004, frequency: 5, lockBottom: false }
      );
    }
    addSketch(
      parent,
      ctx,
      timberDepth * sxScale,
      0.052 * syScale,
      depth + 0.02 * szScale,
      kit.oak,
      x,
      top - 0.028 * syScale,
      0,
      { amplitude: 0.004, frequency: 4.5, lockBottom: false }
    );
    addSketch(
      parent,
      ctx,
      timberDepth * sxScale,
      0.046 * syScale,
      depth + 0.01 * szScale,
      kit.oak,
      x,
      baseY + 0.05 * syScale,
      0,
      { amplitude: 0.004, frequency: 4.5, lockBottom: false }
    );
    for (const mz of [-0.15 * szScale, 0.15 * szScale]) {
      addSketch(
        parent,
        ctx,
        timberDepth * sxScale,
        0.41 * syScale,
        0.046 * szScale,
        kit.oak,
        x,
        centerY + 0.01 * syScale,
        mz,
        { amplitude: 0.003, frequency: 5, lockBottom: false }
      );
    }
    for (const sz of [-1, 1]) {
      addSketch(
        parent,
        ctx,
        (timberDepth - 0.004) * sxScale,
        0.044 * syScale,
        0.17 * szScale,
        kit.darkTimber,
        x + sx * 0.002 * sxScale,
        baseY + 0.135 * syScale,
        sz * (hz - 0.11 * szScale),
        { amplitude: 0.003, frequency: 5, lockBottom: false },
        [sz * 0.82, 0, 0]
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Stone-and-brick chimney stack with dynamic smoke puff group
// ---------------------------------------------------------------------------

export interface ChimneyStackOptions {
  x?: number;
  z?: number;
  /** Bottom Y of the stone shaft. */
  baseY?: number;
  /** Height of the stone shaft. */
  height?: number;
  width?: number;
  depth?: number;
  potHeight?: number;
  smokeCount?: number;
  seed?: number;
}

export interface ChimneyStackResult {
  smokeGroup: THREE.Group | null;
  emitterY: number;
}

export function addChimneyStack(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: ChimneyStackOptions = {}
): ChimneyStackResult {
  const {
    x = 0.36,
    z = -0.22,
    baseY = 1.2,
    height = 0.66,
    width = 0.21,
    depth = 0.19,
    potHeight = 0.14,
    smokeCount = 5,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  const stackGroup = new THREE.Group();
  stackGroup.name = "chimney-stack";
  parent.add(stackGroup);

  const top = baseY + height;

  // Battered stone shaft.
  addSketch(
    stackGroup,
    ctx,
    width,
    height,
    depth,
    kit.stone,
    x,
    baseY + height / 2,
    z,
    {
      batter: 0.2,
      amplitude: 0.008,
      frequency: 4.5,
      lockBottom: false,
      widthSegments: 4,
      heightSegments: 6,
      depthSegments: 4,
    }
  );

  // Flared terracotta brick collar / crown courses.
  const collarOneH = 0.045;
  const collarTwoH = 0.065;
  addSketch(
    stackGroup,
    ctx,
    width + 0.03,
    collarOneH,
    depth + 0.03,
    kit.ridge,
    x,
    top + collarOneH / 2,
    z,
    {
      amplitude: 0.005,
      frequency: 5,
      lockBottom: false,
      widthSegments: 3,
      heightSegments: 1,
      depthSegments: 3,
    }
  );
  addSketch(
    stackGroup,
    ctx,
    width + 0.07,
    collarTwoH,
    depth + 0.07,
    kit.ridge,
    x,
    top + collarOneH + 0.0125 + collarTwoH / 2,
    z,
    {
      amplitude: 0.006,
      frequency: 5,
      lockBottom: false,
      widthSegments: 3,
      heightSegments: 1,
      depthSegments: 3,
    }
  );

  // Terracotta chimney pot, rim and dark flue mouth.
  const potBaseY = top + collarOneH + collarTwoH + 0.0025;
  const potTopY = potBaseY + potHeight;
  addCylinder(
    stackGroup,
    ctx,
    0.052,
    0.07,
    potHeight,
    kit.ridge,
    x,
    potBaseY + potHeight / 2,
    z,
    12,
    3
  );
  const rimY = potTopY + 0.0075;
  addCylinder(
    stackGroup,
    ctx,
    0.064,
    0.064,
    0.028,
    kit.ridge,
    x,
    rimY,
    z,
    12,
    1
  );
  const flueY = rimY + 0.016;
  addPlain(
    stackGroup,
    new THREE.CylinderGeometry(0.04, 0.04, 0.008, 10),
    kit.darkTimber,
    x,
    flueY,
    z
  );

  const emitterY = flueY + 0.014;

  let smokeGroup: THREE.Group | null = null;
  if (smokeCount > 0) {
    smokeGroup = new THREE.Group();
    smokeGroup.name = "chimney-smoke";
    smokeGroup.userData.dynamic = true;
    parent.add(smokeGroup);

    const smokeGeometry = new THREE.SphereGeometry(1, 10, 8);
    for (let i = 0; i < smokeCount; i += 1) {
      const mesh = new THREE.Mesh(smokeGeometry, kit.smoke);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.position.set(x, emitterY, z);
      mesh.scale.set(0.06, 0.035, 0.055);
      smokeGroup.add(mesh);
    }
  }

  return { smokeGroup, emitterY };
}

// ---------------------------------------------------------------------------
// Lean-to side porch / shed
// ---------------------------------------------------------------------------

export interface LeanToPorchOptions {
  side?: "right" | "left";
  /** Wall face X the porch tucks against. */
  attachX?: number;
  /** Local Z offset of the whole porch. */
  z?: number;
  /** Local Y offset of the whole porch. */
  y?: number;
  roofMaterial?: THREE.Material;
  /** When false the pent roof + fascia are omitted (ruined / unfinished). */
  includeRoof?: boolean;
  /** Live map LOD: warmer oak posts/plate without dark bracing or fascia. */
  simplified?: boolean;
  seed?: number;
}

export function addLeanToPorch(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: LeanToPorchOptions = {}
): THREE.Group {
  const {
    side = "right",
    attachX = 0.59,
    z: zOffset = 0,
    y: yOffset = 0,
    roofMaterial = kit.terracottaRoof,
    includeRoof = true,
    simplified = false,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };
  const sx = side === "right" ? 1 : -1;
  const px = (dx: number): number => sx * (attachX + dx);
  const py = (v: number): number => yOffset + v;
  const pz = (v: number): number => zOffset + v;

  const leanToGroup = new THREE.Group();
  leanToGroup.name = "lean-to";
  parent.add(leanToGroup);

  // Stone floor apron.
  addSketch(
    leanToGroup,
    ctx,
    0.4,
    0.08,
    0.7,
    kit.apron,
    px(0.175),
    py(0.04),
    pz(0.02),
    {
      amplitude: 0.012,
      frequency: 4,
      lockBottom: true,
      widthSegments: 5,
      heightSegments: 2,
      depthSegments: 5,
    }
  );

  // Two crooked timber corner posts.
  addCylinder(
    leanToGroup,
    ctx,
    0.028,
    0.036,
    0.45,
    kit.oak,
    px(0.31),
    py(0.305),
    pz(-0.3),
    7,
    3
  );
  addCylinder(
    leanToGroup,
    ctx,
    0.027,
    0.035,
    0.44,
    kit.oak,
    px(0.31),
    py(0.3),
    pz(0.34),
    7,
    3
  );
  // Top wall plate along Z.
  addSketch(
    leanToGroup,
    ctx,
    0.05,
    0.048,
    0.76,
    simplified ? kit.oak : kit.darkTimber,
    px(0.31),
    py(0.5),
    pz(0.02),
    {
      amplitude: 0.004,
      frequency: 5,
      lockBottom: false,
      widthSegments: 2,
      heightSegments: 1,
      depthSegments: 5,
    }
  );
  // Diagonal knee braces from posts up to the plate (hero close-up detail).
  if (!simplified) {
    for (const pzValue of [-0.3, 0.34]) {
      addSketch(
        leanToGroup,
        ctx,
        0.23,
        0.04,
        0.034,
        kit.darkTimber,
        px(0.205),
        py(0.435),
        pz(pzValue),
        {
          amplitude: 0.003,
          frequency: 5,
          lockBottom: false,
          widthSegments: 3,
          heightSegments: 1,
          depthSegments: 1,
        },
        [0, 0, sx * 0.72]
      );
    }
  }

  if (includeRoof) {
    // Sloped pent roof tucked against the upper wall.
    addSketch(
      leanToGroup,
      ctx,
      0.47,
      0.042,
      0.8,
      roofMaterial,
      px(0.2),
      py(0.565),
      pz(0.02),
      {
        amplitude: 0.008,
        frequency: 4.2,
        lockBottom: false,
        widthSegments: 5,
        heightSegments: 1,
        depthSegments: 6,
      },
      [0, 0, -sx * 0.4]
    );
    // Timber fascia along the outer pent eave (hero close-up detail).
    if (!simplified) {
      addSketch(
        leanToGroup,
        ctx,
        0.036,
        0.06,
        0.8,
        kit.darkTimber,
        px(0.385),
        py(0.455),
        pz(0.02),
        {
          amplitude: 0.004,
          frequency: 5,
          lockBottom: false,
          widthSegments: 1,
          heightSegments: 1,
          depthSegments: 5,
        }
      );
    }
  }

  // Small wooden crate.
  const crateX = px(0.135);
  const crateZ = pz(0.23);
  const crateY = py(0.08 + 0.056);
  addSketch(
    leanToGroup,
    ctx,
    0.115,
    0.115,
    0.115,
    kit.oak,
    crateX,
    crateY,
    crateZ,
    {
      amplitude: 0.005,
      frequency: 5.5,
      lockBottom: false,
      widthSegments: 2,
      heightSegments: 2,
      depthSegments: 2,
    }
  );
  for (const sy of [-0.034, 0.034]) {
    addPlain(
      leanToGroup,
      new THREE.BoxGeometry(0.122, 0.012, 0.012),
      kit.darkTimber,
      crateX,
      crateY + sy,
      crateZ + 0.055
    );
  }
  addPlain(
    leanToGroup,
    new THREE.BoxGeometry(0.012, 0.11, 0.012),
    kit.darkTimber,
    crateX + sx * 0.045,
    crateY,
    crateZ + 0.056
  );

  // Wooden barrel with iron hoops.
  const barrelX = px(0.19);
  const barrelZ = pz(-0.13);
  const barrelY = py(0.08 + 0.088);
  addCylinder(
    leanToGroup,
    ctx,
    0.062,
    0.076,
    0.175,
    kit.oak,
    barrelX,
    barrelY,
    barrelZ,
    12,
    4
  );
  for (const hy of [-0.048, 0.048]) {
    addCylinder(
      leanToGroup,
      ctx,
      0.077,
      0.078,
      0.018,
      kit.iron,
      barrelX,
      barrelY + hy,
      barrelZ,
      12,
      1,
      undefined,
      false
    );
  }

  // Two terracotta flower pots with tiny sage herbs.
  const addHerbPot = (potX: number, baseY: number, potZ: number): void => {
    addCylinder(
      leanToGroup,
      ctx,
      0.048,
      0.034,
      0.078,
      kit.ridge,
      potX,
      baseY + 0.039,
      potZ,
      10,
      2
    );
    addCylinder(
      leanToGroup,
      ctx,
      0.058,
      0.058,
      0.022,
      kit.ridge,
      potX,
      baseY + 0.078,
      potZ,
      10,
      1
    );
    const tuft = new THREE.Group();
    tuft.position.set(potX, baseY + 0.09, potZ);
    leanToGroup.add(tuft);
    const leafGeo = wobbleGeometry(new THREE.IcosahedronGeometry(0.026, 1), {
      amplitude: 0.004,
      frequency: 9,
      seed: ctx.nextSeed(),
    });
    const offsets: Array<[number, number, number, number]> = [
      [0, 0.048, 0, 1.0],
      [0.03, 0.032, 0.012, 0.82],
      [-0.03, 0.034, -0.008, 0.86],
      [0.008, 0.04, -0.03, 0.78],
      [-0.006, 0.036, 0.03, 0.8],
    ];
    for (const [ox, oy, oz, sc] of offsets) {
      const leaf = new THREE.Mesh(leafGeo, kit.sage);
      leaf.position.set(ox, oy, oz);
      leaf.scale.set(sc, sc * 1.15, sc);
      leaf.castShadow = true;
      tuft.add(leaf);
    }
    const herbInk = createInkLine(leafGeo, kit, ctx.nextSeed());
    herbInk.position.set(0, 0.048, 0);
    tuft.add(herbInk);
  };
  addHerbPot(px(0.34), py(0.08), pz(0.14));
  addHerbPot(px(0.07), py(0.03), pz(0.43));

  return leanToGroup;
}

// ---------------------------------------------------------------------------
// Dry-stone garden wall run
// ---------------------------------------------------------------------------

export interface DryStoneWallOptions {
  /** Centre X of the wall run. */
  x?: number;
  /** Base Y of the wall run. */
  y?: number;
  /** Centre Z of the wall run. */
  z?: number;
  /** Total length of the run along its local X axis. */
  length?: number;
  depth?: number;
  courses?: number;
  courseHeight?: number;
  capHeight?: number;
  rotationY?: number;
  seed?: number;
}

export function addDryStoneWall(
  parent: THREE.Group,
  kit: VillageMaterialKit,
  opts: DryStoneWallOptions = {}
): THREE.Group {
  const {
    x = 0,
    y = 0,
    z = 0,
    length = 0.48,
    depth = 0.12,
    courses = 3,
    courseHeight = 0.056,
    capHeight = 0.032,
    rotationY = 0,
    seed = 1,
  } = opts;
  const ctx: BuilderContext = { kit, nextSeed: createSeedSource(seed) };

  const wall = new THREE.Group();
  wall.name = "dry-stone-wall";
  wall.position.set(x, y, z);
  wall.rotation.y = rotationY;
  parent.add(wall);

  if (length <= 0) return wall;

  const gap = 0.008;
  for (let course = 0; course < courses; course += 1) {
    const yCourse = courseHeight / 2 + course * courseHeight;
    const odd = course % 2 === 1;
    const count = Math.max(
      1,
      Math.round(length / (odd ? 0.12 : 0.16))
    );
    const pitch = length / count;
    const stoneLen = Math.max(0.02, pitch - gap);
    for (let i = 0; i < count; i += 1) {
      const jitter = ((ctx.nextSeed() % 100) / 100 - 0.5) * 0.004;
      const isQuoin = ctx.nextSeed() % 3 === 0;
      const centerX = -length / 2 + pitch / 2 + i * pitch;
      addSketch(
        wall,
        ctx,
        stoneLen,
        courseHeight,
        depth,
        isQuoin ? kit.quoin : kit.stone,
        centerX + jitter * 0.5,
        yCourse,
        jitter,
        {
          amplitude: 0.0045,
          frequency: 6,
          lockBottom: false,
          widthSegments: 2,
          heightSegments: 2,
          depthSegments: 2,
          belly: 0.22,
        },
        [0, jitter * 4, 0]
      );
    }
  }

  // Staggered rounded capstones along the top of the run.
  const capCount = Math.max(1, Math.round(length / 0.17));
  const capPitch = length / capCount;
  const capLen = capPitch * 0.98;
  const capY = courses * courseHeight + capHeight / 2;
  for (let i = 0; i < capCount; i += 1) {
    const jitter = ((ctx.nextSeed() % 100) / 100 - 0.5) * 0.005;
    const centerX = -length / 2 + capPitch / 2 + i * capPitch;
    addSketch(
      wall,
      ctx,
      capLen,
      capHeight,
      depth + 0.032,
      kit.quoin,
      centerX,
      capY,
      jitter,
      {
        amplitude: 0.0035,
        frequency: 6,
        lockBottom: false,
        widthSegments: 2,
        heightSegments: 2,
        depthSegments: 2,
        belly: 0.05,
      },
      [0, jitter * 3, 0]
    );
  }

  return wall;
}
