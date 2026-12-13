import * as THREE from "three";
import {
  VILLAGE_CARDINAL_BITS,
  elevationToWorldY,
  getTileAt,
  type DerivedVillageFeatures,
  type VillageWorld,
} from "@blocks/core";

const TEX_SIZE = 128;
const COARSE_SIZE = 64;
const RIVERBED_Y = -0.28;
const HEIGHT_PAD = 3;

const CARDINALS = [
  { bit: VILLAGE_CARDINAL_BITS.N, dx: 0, dz: -1 },
  { bit: VILLAGE_CARDINAL_BITS.E, dx: 1, dz: 0 },
  { bit: VILLAGE_CARDINAL_BITS.S, dx: 0, dz: 1 },
  { bit: VILLAGE_CARDINAL_BITS.W, dx: -1, dz: 0 },
] as const;

const NEIGHBORS = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;

const FLOW_SCRATCH: [number, number] = [0, 0];
const FLOW_ACCUM: [number, number] = [0, 0];

/**
 * Continuous ground and river field for one village snapshot.
 *
 * `waterTexture` is a 128×128 RGBA `UnsignedByteType` texture covering
 * `[-worldSize/2, worldSize/2]` on both X and Z. Row 0 is -Z (`flipY` is
 * off), so shader UVs are `(x / worldSize + 0.5, z / worldSize + 0.5)`.
 *
 * - R: `clamp(0.5 + waterDistance * 0.1, 0, 1)`
 * - G: `clamp(0.5 + flowX * 0.5, 0, 1)`
 * - B: `clamp(0.5 + flowZ * 0.5, 0, 1)`
 * - A: water depth, 0 on land and 1 in deep water
 */
export interface VillageField {
  worldSize: number;
  sampleHeight: (wx: number, wz: number) => number;
  sampleWaterDistance: (wx: number, wz: number) => number;
  sampleFlowVector: (wx: number, wz: number) => [number, number];
  waterTexture: THREE.DataTexture | null;
  dispose: () => void;
}

export function buildVillageField(
  world: VillageWorld,
  features: DerivedVillageFeatures
): VillageField {
  const { width, height, seed } = world;
  const worldSize = Math.max(width, height);
  const half = worldSize * 0.5;
  const originX = (width - 1) / 2;
  const originZ = (height - 1) / 2;
  const cellCount = width * height;

  const water = new Uint8Array(cellCount);
  const gridW = width + HEIGHT_PAD * 2;
  const gridH = height + HEIGHT_PAD * 2;
  const heights = new Float32Array(gridW * gridH);
  heights.fill(RIVERBED_Y);

  for (let gz = 0; gz < height; gz += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const tile = getTileAt(world, gx, gz);
      const index = gz * width + gx;
      if (tile.terrain === "water") {
        water[index] = 1;
        continue;
      }
      heights[(gz + HEIGHT_PAD) * gridW + (gx + HEIGHT_PAD)] =
        elevationToWorldY(tile.elevation);
    }
  }

  const tileFlowX = new Float32Array(cellCount);
  const tileFlowZ = new Float32Array(cellCount);
  buildChannelFlow(water, width, height, seed, features, tileFlowX, tileFlowZ);

  const coarseSdf = new Float32Array(COARSE_SIZE * COARSE_SIZE);
  const coarseFlowX = new Float32Array(COARSE_SIZE * COARSE_SIZE);
  const coarseFlowZ = new Float32Array(COARSE_SIZE * COARSE_SIZE);
  rasterSignedDistance(
    water,
    width,
    height,
    originX,
    originZ,
    worldSize,
    COARSE_SIZE,
    coarseSdf
  );
  const coarseStep = worldSize / COARSE_SIZE;
  const coarseOrigin = -half + coarseStep * 0.5;
  for (let z = 0; z < COARSE_SIZE; z += 1) {
    const wz = coarseOrigin + z * coarseStep;
    const row = z * COARSE_SIZE;
    for (let x = 0; x < COARSE_SIZE; x += 1) {
      if ((coarseSdf[row + x] ?? 0) >= 0) continue;
      writeFlow(
        coarseOrigin + x * coarseStep,
        wz,
        originX,
        originZ,
        width,
        height,
        water,
        tileFlowX,
        tileFlowZ,
        seed
      );
      coarseFlowX[row + x] = FLOW_SCRATCH[0];
      coarseFlowZ[row + x] = FLOW_SCRATCH[1];
    }
  }

  const sdf = new Float32Array(TEX_SIZE * TEX_SIZE);
  const flowX = new Float32Array(TEX_SIZE * TEX_SIZE);
  const flowZ = new Float32Array(TEX_SIZE * TEX_SIZE);
  const bytes = new Uint8Array(TEX_SIZE * TEX_SIZE * 4);
  for (let z = 0; z < TEX_SIZE; z += 1) {
    const v = z * 0.5 - 0.25;
    const row = z * TEX_SIZE;
    for (let x = 0; x < TEX_SIZE; x += 1) {
      const u = x * 0.5 - 0.25;
      const dist = sampleCoarse(coarseSdf, u, v);
      const offset = (row + x) * 4;
      const encodedDist = 0.5 + dist * 0.1;
      bytes[offset] =
        encodedDist <= 0
          ? 0
          : encodedDist >= 1
            ? 255
            : (encodedDist * 255 + 0.5) | 0;
      sdf[row + x] = dist;
      if (dist >= 0) {
        bytes[offset + 1] = 128;
        bytes[offset + 2] = 128;
        bytes[offset + 3] = 0;
        continue;
      }
      let fx = sampleCoarse(coarseFlowX, u, v);
      let fz = sampleCoarse(coarseFlowZ, u, v);
      const mag = Math.hypot(fx, fz);
      if (mag > 1e-5) {
        fx /= mag;
        fz /= mag;
      } else {
        fx = 0;
        fz = 0;
      }
      flowX[row + x] = fx;
      flowZ[row + x] = fz;
      const g = 0.5 + fx * 0.5;
      const b = 0.5 + fz * 0.5;
      const depth = -dist / 1.05;
      bytes[offset + 1] = g <= 0 ? 0 : g >= 1 ? 255 : (g * 255 + 0.5) | 0;
      bytes[offset + 2] = b <= 0 ? 0 : b >= 1 ? 255 : (b * 255 + 0.5) | 0;
      bytes[offset + 3] = depth >= 1 ? 255 : (depth * 255 + 0.5) | 0;
    }
  }

  const waterTexture = new THREE.DataTexture(
    bytes,
    TEX_SIZE,
    TEX_SIZE,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  waterTexture.name = "village-water-field";
  waterTexture.colorSpace = THREE.NoColorSpace;
  waterTexture.wrapS = THREE.ClampToEdgeWrapping;
  waterTexture.wrapT = THREE.ClampToEdgeWrapping;
  waterTexture.magFilter = THREE.LinearFilter;
  waterTexture.minFilter = THREE.LinearFilter;
  waterTexture.generateMipmaps = false;
  waterTexture.flipY = false;
  waterTexture.needsUpdate = true;

  const sampleWaterDistance = (wx: number, wz: number): number =>
    bilinear(sdf, wx, wz, worldSize);

  const sampleFlowVector = (wx: number, wz: number): [number, number] => {
    if (bilinear(sdf, wx, wz, worldSize) >= 0) return [0, 0];
    const fx = bilinear(flowX, wx, wz, worldSize);
    const fz = bilinear(flowZ, wx, wz, worldSize);
    const mag = Math.hypot(fx, fz);
    if (mag < 1e-4) return [0, 0];
    return [fx / mag, fz / mag];
  };

  const sampleHeight = (wx: number, wz: number): number => {
    const fx = wx + originX;
    const fz = wz + originZ;
    const x = Math.floor(fx);
    const z = Math.floor(fz);
    const tx = fx - x;
    const tz = fz - z;
    const h = catmull(
      catmull(
        baseAt(heights, gridW, width, height, x - 1, z - 1),
        baseAt(heights, gridW, width, height, x, z - 1),
        baseAt(heights, gridW, width, height, x + 1, z - 1),
        baseAt(heights, gridW, width, height, x + 2, z - 1),
        tx
      ),
      catmull(
        baseAt(heights, gridW, width, height, x - 1, z),
        baseAt(heights, gridW, width, height, x, z),
        baseAt(heights, gridW, width, height, x + 1, z),
        baseAt(heights, gridW, width, height, x + 2, z),
        tx
      ),
      catmull(
        baseAt(heights, gridW, width, height, x - 1, z + 1),
        baseAt(heights, gridW, width, height, x, z + 1),
        baseAt(heights, gridW, width, height, x + 1, z + 1),
        baseAt(heights, gridW, width, height, x + 2, z + 1),
        tx
      ),
      catmull(
        baseAt(heights, gridW, width, height, x - 1, z + 2),
        baseAt(heights, gridW, width, height, x, z + 2),
        baseAt(heights, gridW, width, height, x + 1, z + 2),
        baseAt(heights, gridW, width, height, x + 2, z + 2),
        tx
      ),
      tz
    );
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = 0; dz <= 1; dz += 1) {
      for (let dx = 0; dx <= 1; dx += 1) {
        const sample = baseAt(heights, gridW, width, height, x + dx, z + dz);
        if (sample < minH) minH = sample;
        if (sample > maxH) maxH = sample;
      }
    }
    const clamped = h < minH ? minH : h > maxH ? maxH : h;
    const dist = bilinear(sdf, wx, wz, worldSize);
    const land = dist <= 0 ? 0 : dist >= 0.7 ? 1 : smooth01(dist / 0.7);
    const y = clamped + hillNoise(wx, wz, seed) * land;
    return y < RIVERBED_Y ? RIVERBED_Y : y;
  };

  const field: VillageField = {
    worldSize,
    sampleHeight,
    sampleWaterDistance,
    sampleFlowVector,
    waterTexture,
    dispose() {
      this.waterTexture?.dispose();
      this.waterTexture = null;
    },
  };
  return field;
}

function baseAt(
  heights: Float32Array,
  gridW: number,
  width: number,
  height: number,
  gx: number,
  gz: number
): number {
  if (
    gx < -HEIGHT_PAD ||
    gz < -HEIGHT_PAD ||
    gx >= width + HEIGHT_PAD ||
    gz >= height + HEIGHT_PAD
  ) {
    return RIVERBED_Y;
  }
  return heights[(gz + HEIGHT_PAD) * gridW + (gx + HEIGHT_PAD)] ?? RIVERBED_Y;
}

function buildChannelFlow(
  water: Uint8Array,
  width: number,
  height: number,
  seed: number,
  features: DerivedVillageFeatures,
  flowX: Float32Array,
  flowZ: Float32Array
): void {
  const count = width * height;
  const seen = new Uint8Array(count);
  const parent = new Int32Array(count);
  parent.fill(-1);
  const queue = new Int32Array(count);
  const compass = (((seed % 360) + 360) % 360) * (Math.PI / 180);
  const downhillX = Math.cos(compass);
  const downhillZ = Math.sin(compass);
  const potential = (gx: number, gz: number) =>
    -(gx * downhillX + gz * downhillZ);

  for (let start = 0; start < count; start += 1) {
    if (water[start] === 0 || seen[start]) continue;
    const cells: number[] = [];
    const border: number[] = [];
    let minX = width;
    let maxX = 0;
    let minZ = height;
    let maxZ = 0;
    let head = 0;
    let tail = 0;
    queue[tail] = start;
    tail += 1;
    seen[start] = 1;
    while (head < tail) {
      const cur = queue[head] ?? 0;
      head += 1;
      cells.push(cur);
      const gx = cur % width;
      const gz = (cur / width) | 0;
      if (gx < minX) minX = gx;
      if (gx > maxX) maxX = gx;
      if (gz < minZ) minZ = gz;
      if (gz > maxZ) maxZ = gz;
      if (gx === 0 || gz === 0 || gx === width - 1 || gz === height - 1) {
        border.push(cur);
      }
      for (let d = 0; d < NEIGHBORS.length; d += 1) {
        const step = NEIGHBORS[d] ?? [0, 0];
        const nx = gx + step[0];
        const nz = gz + step[1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const next = nz * width + nx;
        if (water[next] === 0 || seen[next]) continue;
        seen[next] = 1;
        queue[tail] = next;
        tail += 1;
      }
    }

    const blob =
      border.length === 0 && maxX - minX <= 2 && maxZ - minZ <= 2;
    if (blob) {
      swirlPond(cells, width, seed, flowX, flowZ);
      continue;
    }

    const mouths = border.length > 0 ? border : cells;
    let sink = mouths[0] ?? start;
    let sinkPotential = Infinity;
    for (let i = 0; i < mouths.length; i += 1) {
      const idx = mouths[i] ?? sink;
      const score = potential(idx % width, (idx / width) | 0);
      if (score < sinkPotential) {
        sinkPotential = score;
        sink = idx;
      }
    }

    parent[sink] = -2;
    head = 0;
    tail = 0;
    queue[tail] = sink;
    tail += 1;
    while (head < tail) {
      const cur = queue[head] ?? 0;
      head += 1;
      const gx = cur % width;
      const gz = (cur / width) | 0;
      for (let d = 0; d < NEIGHBORS.length; d += 1) {
        const step = NEIGHBORS[d] ?? [0, 0];
        const nx = gx + step[0];
        const nz = gz + step[1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const next = nz * width + nx;
        if (water[next] === 0 || seen[next] === 0 || parent[next] !== -1) {
          continue;
        }
        parent[next] = cur;
        queue[tail] = next;
        tail += 1;
      }
    }

    const sinkX = sink % width;
    const sinkZ = (sink / width) | 0;
    let outX = 0;
    let outZ = 0;
    if (sinkX === 0) outX -= 1;
    if (sinkX === width - 1) outX += 1;
    if (sinkZ === 0) outZ -= 1;
    if (sinkZ === height - 1) outZ += 1;
    if (outX === 0 && outZ === 0) {
      outX = downhillX;
      outZ = downhillZ;
    }
    const outMag = Math.hypot(outX, outZ) || 1;
    flowX[sink] = outX / outMag;
    flowZ[sink] = outZ / outMag;

    for (let i = 0; i < cells.length; i += 1) {
      const idx = cells[i] ?? 0;
      if (idx === sink) continue;
      const downstream = parent[idx] ?? -1;
      if (downstream < 0) continue;
      const gx = idx % width;
      const gz = (idx / width) | 0;
      const dx = (downstream % width) - gx;
      const dz = ((downstream / width) | 0) - gz;
      const mag = Math.hypot(dx, dz) || 1;
      flowX[idx] = dx / mag;
      flowZ[idx] = dz / mag;
    }
  }

  for (let s = 0; s < features.shorelines.length; s += 1) {
    const shore = features.shorelines[s];
    if (!shore) continue;
    for (let d = 0; d < CARDINALS.length; d += 1) {
      const dir = CARDINALS[d];
      if (!dir || (shore.waterMask & dir.bit) === 0) continue;
      const nx = shore.gx + dir.dx;
      const nz = shore.gz + dir.dz;
      if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
      const index = nz * width + nx;
      if (water[index] === 0) continue;
      let tx: number = -dir.dz;
      let tz: number = dir.dx;
      if (tx * (flowX[index] ?? 0) + tz * (flowZ[index] ?? 0) < 0) {
        tx = -tx;
        tz = -tz;
      }
      const bx = (flowX[index] ?? 0) * 0.82 + tx * 0.18;
      const bz = (flowZ[index] ?? 0) * 0.82 + tz * 0.18;
      const mag = Math.hypot(bx, bz);
      if (mag < 1e-5) continue;
      flowX[index] = bx / mag;
      flowZ[index] = bz / mag;
    }
  }

  const smoothX = new Float32Array(flowX);
  const smoothZ = new Float32Array(flowZ);
  for (let gz = 0; gz < height; gz += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      const index = gz * width + gx;
      if (water[index] === 0) continue;
      let ax = flowX[index] ?? 0;
      let az = flowZ[index] ?? 0;
      let n = 1;
      for (let d = 0; d < 4; d += 1) {
        const step = NEIGHBORS[d] ?? [0, 0];
        const nx = gx + step[0];
        const nz = gz + step[1];
        if (nx < 0 || nz < 0 || nx >= width || nz >= height) continue;
        const next = nz * width + nx;
        if (water[next] === 0) continue;
        ax += flowX[next] ?? 0;
        az += flowZ[next] ?? 0;
        n += 1;
      }
      const mag = Math.hypot(ax, az);
      if (mag < 1e-5) continue;
      smoothX[index] = ax / mag;
      smoothZ[index] = az / mag;
    }
  }
  flowX.set(smoothX);
  flowZ.set(smoothZ);
}

function swirlPond(
  cells: readonly number[],
  width: number,
  seed: number,
  flowX: Float32Array,
  flowZ: Float32Array
): void {
  let cx = 0;
  let cz = 0;
  for (let i = 0; i < cells.length; i += 1) {
    const idx = cells[i] ?? 0;
    cx += idx % width;
    cz += (idx / width) | 0;
  }
  const inv = 1 / Math.max(1, cells.length);
  cx *= inv;
  cz *= inv;
  const spin = ((seed % 2) + 2) % 2 === 0 ? 1 : -1;
  for (let i = 0; i < cells.length; i += 1) {
    const idx = cells[i] ?? 0;
    const gx = idx % width;
    const gz = (idx / width) | 0;
    let fx = -(gz - cz) * spin;
    let fz = (gx - cx) * spin;
    let mag = Math.hypot(fx, fz);
    if (mag < 1e-4) {
      const angle = ((Math.abs(seed) % 360) * Math.PI) / 180;
      fx = Math.cos(angle);
      fz = Math.sin(angle);
      mag = 1;
    }
    flowX[idx] = fx / mag;
    flowZ[idx] = fz / mag;
  }
}

const CHAMFER_DIAG = 1.41421356237;
const CHAMFER_INF = 1e6;

function rasterSignedDistance(
  water: Uint8Array,
  width: number,
  height: number,
  originX: number,
  originZ: number,
  worldSize: number,
  resolution: number,
  sdf: Float32Array
): void {
  const distToLand = new Float32Array(resolution * resolution);
  const distToWater = new Float32Array(resolution * resolution);
  distToLand.fill(CHAMFER_INF);
  let landTexels = 0;
  let landTiles = 0;
  const half = worldSize * 0.5;
  const texelScale = resolution / worldSize;

  for (let gz = 0; gz < height; gz += 1) {
    for (let gx = 0; gx < width; gx += 1) {
      if (water[gz * width + gx] === 1) continue;
      landTiles += 1;
      const worldX0 = gx - originX - 0.5;
      const worldZ0 = gz - originZ - 0.5;
      const xStart = texelStart(worldX0, half, texelScale);
      const xEnd = texelStart(worldX0 + 1, half, texelScale);
      const zStart = texelStart(worldZ0, half, texelScale);
      const zEnd = texelStart(worldZ0 + 1, half, texelScale);
      const x0 = xStart < 0 ? 0 : xStart;
      const x1 = xEnd > resolution ? resolution : xEnd;
      const z0 = zStart < 0 ? 0 : zStart;
      const z1 = zEnd > resolution ? resolution : zEnd;
      for (let z = z0; z < z1; z += 1) {
        const row = z * resolution;
        for (let x = x0; x < x1; x += 1) {
          if (distToLand[row + x] !== 0) landTexels += 1;
          distToLand[row + x] = 0;
          distToWater[row + x] = CHAMFER_INF;
        }
      }
    }
  }

  if (landTiles === 0) {
    sdf.fill(-worldSize);
    return;
  }
  if (landTexels >= resolution * resolution) {
    sdf.fill(worldSize);
    return;
  }

  chamfer(distToLand, resolution);
  chamfer(distToWater, resolution);
  const scale = worldSize / resolution;
  for (let i = 0; i < sdf.length; i += 1) {
    const onLand = (distToLand[i] ?? CHAMFER_INF) === 0;
    const signed = onLand
      ? (distToWater[i] ?? 0) - 0.5
      : -((distToLand[i] ?? 0) - 0.5);
    const world = signed * scale;
    sdf[i] =
      world < -worldSize ? -worldSize : world > worldSize ? worldSize : world;
  }
}

function texelStart(world: number, half: number, texelScale: number): number {
  return Math.ceil((world + half) * texelScale - 0.5);
}

function chamfer(dist: Float32Array, size: number): void {
  for (let y = 0; y < size; y += 1) {
    const row = y * size;
    const up = row - size;
    for (let x = 0; x < size; x += 1) {
      const i = row + x;
      let d = dist[i] ?? CHAMFER_INF;
      if (x > 0) {
        const left = (dist[i - 1] ?? CHAMFER_INF) + 1;
        if (left < d) d = left;
      }
      if (y > 0) {
        const north = (dist[up + x] ?? CHAMFER_INF) + 1;
        if (north < d) d = north;
        if (x > 0) {
          const ul = (dist[up + x - 1] ?? CHAMFER_INF) + CHAMFER_DIAG;
          if (ul < d) d = ul;
        }
        if (x + 1 < size) {
          const ur = (dist[up + x + 1] ?? CHAMFER_INF) + CHAMFER_DIAG;
          if (ur < d) d = ur;
        }
      }
      dist[i] = d;
    }
  }
  for (let y = size - 1; y >= 0; y -= 1) {
    const row = y * size;
    const down = row + size;
    for (let x = size - 1; x >= 0; x -= 1) {
      const i = row + x;
      let d = dist[i] ?? CHAMFER_INF;
      if (x + 1 < size) {
        const right = (dist[i + 1] ?? CHAMFER_INF) + 1;
        if (right < d) d = right;
      }
      if (y + 1 < size) {
        const south = (dist[down + x] ?? CHAMFER_INF) + 1;
        if (south < d) d = south;
        if (x + 1 < size) {
          const dr = (dist[down + x + 1] ?? CHAMFER_INF) + CHAMFER_DIAG;
          if (dr < d) d = dr;
        }
        if (x > 0) {
          const dl = (dist[down + x - 1] ?? CHAMFER_INF) + CHAMFER_DIAG;
          if (dl < d) d = dl;
        }
      }
      dist[i] = d;
    }
  }
}

function writeFlow(
  wx: number,
  wz: number,
  originX: number,
  originZ: number,
  width: number,
  height: number,
  water: Uint8Array,
  tileFlowX: Float32Array,
  tileFlowZ: Float32Array,
  seed: number
): void {
  FLOW_ACCUM[0] = 0;
  FLOW_ACCUM[1] = 0;
  const fx = wx + originX;
  const fz = wz + originZ;
  const x0 = Math.floor(fx);
  const z0 = Math.floor(fz);
  const tx = fx - x0;
  const tz = fz - z0;
  let sx = 0;
  let sz = 0;
  let weight = 0;
  const w00 = (1 - tx) * (1 - tz);
  const w10 = tx * (1 - tz);
  const w01 = (1 - tx) * tz;
  const w11 = tx * tz;
  if (w00 > 0) weight += accumulateFlow(water, tileFlowX, tileFlowZ, width, height, x0, z0, w00);
  if (w10 > 0) weight += accumulateFlow(water, tileFlowX, tileFlowZ, width, height, x0 + 1, z0, w10);
  if (w01 > 0) weight += accumulateFlow(water, tileFlowX, tileFlowZ, width, height, x0, z0 + 1, w01);
  if (w11 > 0) weight += accumulateFlow(water, tileFlowX, tileFlowZ, width, height, x0 + 1, z0 + 1, w11);
  if (weight < 1e-5) {
    FLOW_SCRATCH[0] = 0;
    FLOW_SCRATCH[1] = 0;
    return;
  }
  sx = FLOW_ACCUM[0] / weight;
  sz = FLOW_ACCUM[1] / weight;
  const wobble = (valueNoise(wx * 1.7, wz * 1.55, seed + 7) * 2 - 1) * 0.42;
  const meanderX = sx - sz * wobble;
  const meanderZ = sz + sx * wobble;
  const mag = Math.hypot(meanderX, meanderZ);
  if (mag < 1e-5) {
    FLOW_SCRATCH[0] = 0;
    FLOW_SCRATCH[1] = 0;
    return;
  }
  FLOW_SCRATCH[0] = meanderX / mag;
  FLOW_SCRATCH[1] = meanderZ / mag;
}

function accumulateFlow(
  water: Uint8Array,
  tileFlowX: Float32Array,
  tileFlowZ: Float32Array,
  width: number,
  height: number,
  gx: number,
  gz: number,
  weight: number
): number {
  if (gx < 0 || gz < 0 || gx >= width || gz >= height) return 0;
  const index = gz * width + gx;
  if (water[index] !== 1) return 0;
  FLOW_ACCUM[0] += (tileFlowX[index] ?? 0) * weight;
  FLOW_ACCUM[1] += (tileFlowZ[index] ?? 0) * weight;
  return weight;
}

function sampleCoarse(grid: Float32Array, u: number, v: number): number {
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const tx = u - x0;
  const ty = v - y0;
  const cx0 = x0 < 0 ? 0 : x0 >= COARSE_SIZE ? COARSE_SIZE - 1 : x0;
  const cy0 = y0 < 0 ? 0 : y0 >= COARSE_SIZE ? COARSE_SIZE - 1 : y0;
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const cx1 = x1 < 0 ? 0 : x1 >= COARSE_SIZE ? COARSE_SIZE - 1 : x1;
  const cy1 = y1 < 0 ? 0 : y1 >= COARSE_SIZE ? COARSE_SIZE - 1 : y1;
  const i00 = grid[cy0 * COARSE_SIZE + cx0] ?? 0;
  const i10 = grid[cy0 * COARSE_SIZE + cx1] ?? 0;
  const i01 = grid[cy1 * COARSE_SIZE + cx0] ?? 0;
  const i11 = grid[cy1 * COARSE_SIZE + cx1] ?? 0;
  const a = i00 + (i10 - i00) * tx;
  const b = i01 + (i11 - i01) * tx;
  return a + (b - a) * ty;
}

function bilinear(
  grid: Float32Array,
  wx: number,
  wz: number,
  worldSize: number
): number {
  const half = worldSize * 0.5;
  const u = ((wx + half) / worldSize) * TEX_SIZE - 0.5;
  const v = ((wz + half) / worldSize) * TEX_SIZE - 0.5;
  const x0 = Math.floor(u);
  const y0 = Math.floor(v);
  const tx = u - x0;
  const ty = v - y0;
  const i00 = texel(grid, x0, y0);
  const i10 = texel(grid, x0 + 1, y0);
  const i01 = texel(grid, x0, y0 + 1);
  const i11 = texel(grid, x0 + 1, y0 + 1);
  const a = i00 + (i10 - i00) * tx;
  const b = i01 + (i11 - i01) * tx;
  return a + (b - a) * ty;
}

function texel(grid: Float32Array, x: number, y: number): number {
  const cx = x < 0 ? 0 : x >= TEX_SIZE ? TEX_SIZE - 1 : x;
  const cy = y < 0 ? 0 : y >= TEX_SIZE ? TEX_SIZE - 1 : y;
  return grid[cy * TEX_SIZE + cx] ?? 0;
}

function catmull(
  p0: number,
  p1: number,
  p2: number,
  p3: number,
  t: number
): number {
  const t2 = t * t;
  const t3 = t2 * t;
  return (
    0.5 *
    (2 * p1 +
      (-p0 + p2) * t +
      (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 +
      (-p0 + 3 * p1 - 3 * p2 + p3) * t3)
  );
}

function hillNoise(wx: number, wz: number, seed: number): number {
  const n1 = valueNoise(wx * 0.16, wz * 0.16, seed) * 2 - 1;
  const n2 = valueNoise(wx * 0.33 + 8.2, wz * 0.31, seed + 17) * 2 - 1;
  const n3 = valueNoise(wx * 0.67, wz * 0.63, seed + 43) * 2 - 1;
  return n1 * 0.026 + n2 * 0.013 + n3 * 0.006;
}

function valueNoise(x: number, z: number, seed: number): number {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = smooth01(x - x0);
  const tz = smooth01(z - z0);
  const v00 = hash2(x0, z0, seed);
  const v10 = hash2(x0 + 1, z0, seed);
  const v01 = hash2(x0, z0 + 1, seed);
  const v11 = hash2(x0 + 1, z0 + 1, seed);
  const a = v00 + (v10 - v00) * tx;
  const b = v01 + (v11 - v01) * tx;
  return a + (b - a) * tz;
}

function hash2(ix: number, iz: number, seed: number): number {
  let n =
    Math.imul(ix, 374761393) ^
    Math.imul(iz, 668265263) ^
    Math.imul(seed | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  n ^= n >>> 16;
  return (n >>> 0) / 4294967296;
}

function smooth01(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
}
