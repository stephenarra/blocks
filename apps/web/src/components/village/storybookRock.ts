import * as T from "three";

export interface SculptedRockOptions {
  /** Subdivide detail (1 = chunky cliff crag, 2 = crisp close-up boulder). Default: 2 */
  detail?: number;
  /** Add soft olive-sage moss tinting on upper flat ledges. Default: false */
  mossTop?: boolean;
  /** Flatten the bottom so the rock seats cleanly on grass/water. Default: true */
  flatBottom?: boolean;
  /** Optional custom palette override for cliff depth tiers */
  palette?: {
    top: string;
    mid: string;
    side: string;
    shade: string;
    moss?: string;
  };
}

const DEFAULT_ROCK_PALETTE = {
  top: "#eadbb9", // sunlit warm limestone cream-ochre
  mid: "#d6bd92", // warm honey-ochre sunlit face
  side: "#b0845d", // burnt-sienna crevice & damp base stain
  shade: "#898783", // cool slate-grey shadowed limestone face
  moss: "#aec070", // luminous chartreuse-sage Beatrix Potter moss
};

function hash3(x: number, y: number, z: number, seed: number): number {
  const n =
    Math.sin(x * 127.1 + y * 311.7 + z * 74.7 + seed * 19.19) * 43758.5453;
  return n - Math.floor(n);
}

/**
 * Builds a craggy, stratified Beatrix Potter limestone rock geometry.
 * Converted to non-indexed flat-faceted triangles so crisp rock ledges and
 * sedimentary strata naturally catch dip-pen crease ink & cross-hatching in `watercolor3D.ts`.
 */
export function buildSculptedRockGeometry(
  rx: number,
  ry: number,
  rz: number,
  seed: number,
  options?: SculptedRockOptions
): T.BufferGeometry {
  const detail = options?.detail ?? 2;
  const mossTop = options?.mossTop ?? false;
  const flatBottom = options?.flatBottom ?? true;
  const pal = options?.palette ?? DEFAULT_ROCK_PALETTE;

  const geo = new T.IcosahedronGeometry(1, detail);
  const pos = geo.getAttribute("position");

  for (let i = 0; i < pos.count; i++) {
    const nx = pos.getX(i);
    const ny = pos.getY(i);
    const nz = pos.getZ(i);

    // Broad crag planes + horizontal sedimentary limestone strata + subtle fracture jitter
    const ridgeA =
      Math.sin(nx * 3.1 + seed) * Math.cos(nz * 2.7 - seed * 0.7) * 0.145;
    const ridgeB = Math.cos(ny * 4.6 + nx * 2.1 + seed * 1.3) * 0.095;
    const strata = Math.sin(ny * 7.8 + nx * 1.3 + seed * 0.4) * 0.048;
    const micro =
      (hash3(
        Math.round(nx * 6),
        Math.round(ny * 6),
        Math.round(nz * 6),
        seed
      ) -
        0.5) *
      0.095;
    const disp = 1 + ridgeA + ridgeB + strata + micro;

    let x = nx * rx * disp;
    let y = ny * ry * disp;
    let z = nz * rz * disp;

    // Seat firmly into the earth or cliff core
    if (flatBottom && y < -ry * 0.34) {
      y = -ry * 0.34 + (y + ry * 0.34) * 0.28;
    }
    // Weathered limestone top shelf
    if (y > ry * 0.56) {
      y = ry * 0.56 + (y - ry * 0.56) * 0.52;
    }

    pos.setXYZ(i, x, y, z);
  }

  geo.deleteAttribute("uv");
  geo.computeVertexNormals();

  // Paint per-face warm cream-ochre -> burnt-sienna -> slate-umber limestone washes
  const gPos = geo.getAttribute("position");
  const gNorm = geo.getAttribute("normal");
  const colors = new Float32Array(gPos.count * 3);

  const warmTop = new T.Color(pal.top);
  const warmMid = new T.Color(pal.mid);
  const siennaSide = new T.Color(pal.side);
  const coolShade = new T.Color(pal.shade);
  const mossCol = new T.Color(pal.moss ?? DEFAULT_ROCK_PALETTE.moss);
  const tmp = new T.Color();

  for (let i = 0; i < gPos.count; i += 3) {
    const ny = (gNorm.getY(i) + gNorm.getY(i + 1) + gNorm.getY(i + 2)) / 3;
    const nx = (gNorm.getX(i) + gNorm.getX(i + 1) + gNorm.getX(i + 2)) / 3;
    const cy = (gPos.getY(i) + gPos.getY(i + 1) + gPos.getY(i + 2)) / 3;

    if (ny > 0.5) {
      tmp.copy(warmTop);
      if (mossTop && cy > ry * 0.22 && ny > 0.7) {
        tmp.lerp(mossCol, 0.56);
      }
    } else if (ny > 0.04) {
      tmp.copy(nx > -0.1 ? warmMid : siennaSide);
    } else {
      tmp.copy(coolShade);
    }

    const jitter = (hash3(i * 0.13, ny * 3.1, nx * 2.7, seed) - 0.5) * 0.075;
    tmp.offsetHSL(0, 0, jitter);

    for (let k = 0; k < 3; k++) {
      colors[(i + k) * 3] = tmp.r;
      colors[(i + k) * 3 + 1] = tmp.g;
      colors[(i + k) * 3 + 2] = tmp.b;
    }
  }

  geo.setAttribute("color", new T.BufferAttribute(colors, 3));
  return geo;
}
