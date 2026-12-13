import {duckTrack,type FishingSpot} from "./waterfront";
import {
  memo,
  useEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from "react";
import { useFrame } from "@react-three/fiber";
import * as T from "three";
import {
  getTileAt,
  gridToWorldXZ,
  tileKey,
  type VillageSimState,
  type VillageWorld,
} from "@blocks/core";
import { Paint, seeded } from "./crossing/paint";
import { collectBrookCenterline } from "./paintedMeadow";
import type { VillageField } from "./villageField";
import {
  getButterflyWingTextures,
  getContactShadowTexture,
  getWaterRippleTexture,
} from "./watercolorFlora";
import { useHeroGLB, useVillageGeometry } from "./VillageModelKit";

const ignore = () => null;

function lerpAngle(current: number, target: number, alpha: number): number {
  let diff = ((target - current + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * alpha;
}

/**
 * Shared traveling wind gust across the floating island.
 * Returns a smooth `[0..1]` gust strength that sweeps diagonally across the
 * meadow every ~7.5 seconds so trees, reeds, petals, and wind ribbons move in sync.
 */
export function sampleWindGust(x: number, z: number, elapsed: number): number {
  const waveCoord = x * 0.14 - z * 0.08 - elapsed * 0.62;
  const gustBand = Math.sin(waveCoord * 1.15) * 0.5 + 0.5;
  const sharpGust = Math.pow(gustBand, 3.2);
  const breath = Math.sin(elapsed * 0.42 + x * 0.09) * 0.5 + 0.5;
  return sharpGust * (0.45 + 0.55 * breath);
}

/** Sculpted 3D Beatrix Potter meadow rabbit (Peter Rabbit chestnut, cream ruff & cupped ears) */
function createRabbitGeometry(): T.BufferGeometry {
  const p = new Paint();
  const furMain = "#b88e6b";
  const furWarm = "#c79e7a";
  const furDeep = "#9a7152";
  const cream = "#f3ead8";
  const tailWhite = "#fbf7ee";
  const earInner = "#dfbab0";
  const eye = "#271d18";

  // Plump pear-shaped crouching torso + rounded haunches
  p.oval(furMain, [0, 0.115, -0.025], [0.098, 0.088, 0.138], [0.1, 0, 0], 16);
  p.oval(furDeep, [0, 0.105, -0.085], [0.092, 0.082, 0.092], [0.16, 0, 0], 14);
  // Soft cream chest ruff & warm belly
  p.oval(cream, [0, 0.085, 0.035], [0.074, 0.062, 0.088], [-0.15, 0, 0], 12);
  p.oval(cream, [0, 0.135, 0.085], [0.056, 0.048, 0.052], [0.12, 0, 0], 10);

  // Fluffy multi-tuft cottontail
  p.oval(tailWhite, [0, 0.118, -0.168], [0.046, 0.048, 0.046], undefined, 12);
  p.oval(cream, [0.016, 0.105, -0.156], [0.028, 0.028, 0.028], undefined, 8);
  p.oval(cream, [-0.016, 0.105, -0.156], [0.028, 0.028, 0.028], undefined, 8);

  // Sculpted head with rounded cheek puffs & gentle muzzle
  p.oval(furWarm, [0, 0.205, 0.108], [0.072, 0.066, 0.082], [0.08, 0, 0], 14);
  p.oval(cream, [0, 0.188, 0.168], [0.038, 0.032, 0.036], undefined, 10);
  for (const side of [-1, 1]) {
    p.oval(furMain, [side * 0.046, 0.192, 0.135], [0.036, 0.032, 0.038], undefined, 10);
  }
  // Soft pink-brown nose + dark glossy eyes with tiny cream catchlights
  p.oval("#d29a8f", [0, 0.196, 0.198], [0.016, 0.013, 0.014], undefined, 8);
  for (const side of [-1, 1]) {
    p.oval(eye, [side * 0.052, 0.222, 0.152], [0.014, 0.015, 0.013], undefined, 8);
    p.oval(tailWhite, [side * 0.058, 0.228, 0.161], [0.005, 0.005, 0.005], undefined, 6);
  }

  // Expressive slightly cupped upright ears (two segments for graceful natural curve)
  for (const side of [-1, 1]) {
    p.oval(
      furMain,
      [side * 0.034, 0.295, 0.09],
      [0.022, 0.058, 0.024],
      [-0.22, side * 0.12, side * -0.16],
      10
    );
    p.oval(
      furDeep,
      [side * 0.046, 0.365, 0.068],
      [0.017, 0.046, 0.018],
      [-0.38, side * 0.16, side * -0.22],
      10
    );
    p.oval(
      earInner,
      [side * 0.035, 0.312, 0.096],
      [0.011, 0.062, 0.011],
      [-0.26, side * 0.12, side * -0.18],
      8
    );
    // Tucked forepaws & rounded hind feet
    p.oval(furWarm, [side * 0.046, 0.036, 0.088], [0.024, 0.026, 0.038], undefined, 8);
    p.oval(furDeep, [side * 0.064, 0.034, -0.055], [0.032, 0.028, 0.058], [0, side * 0.14, 0], 9);
  }
  return p.finish();
}

/** Sculpted 3D Beatrix Potter mallard brook duck (emerald head, white collar, russet breast & layered wings) */
function createDuckGeometry(): T.BufferGeometry {
  const p = new Paint();
  const bodyCream = "#eee5d2";
  const bodyWarm = "#dfd4be";
  const breast = "#9e684b";
  const wingMid = "#c5b9a2";
  const wingTip = "#7b6e5e";
  const speculum = "#5d7792";
  const collar = "#faf6ec";
  const headGreen = "#4d7057";
  const billGold = "#dfa44a";
  const billTip = "#8b6434";
  const tailDark = "#53483e";
  const eye = "#231c18";

  // Smooth boat-shaped floating body + warm russet-chestnut breast
  p.oval(bodyCream, [0, 0.068, -0.01], [0.102, 0.072, 0.158], [0.04, 0, 0], 16);
  p.oval(breast, [0, 0.078, 0.088], [0.086, 0.064, 0.084], [-0.12, 0, 0], 14);
  p.oval(bodyWarm, [0, 0.092, -0.035], [0.082, 0.052, 0.122], undefined, 12);

  // Layered folded wings with slate-blue speculum & dark primary feather tips
  for (const side of [-1, 1]) {
    p.oval(
      wingMid,
      [side * 0.082, 0.086, -0.015],
      [0.034, 0.048, 0.112],
      [0.06, side * -0.1, side * -0.18],
      12
    );
    p.oval(
      speculum,
      [side * 0.092, 0.082, -0.055],
      [0.018, 0.024, 0.052],
      [0.08, side * -0.14, side * -0.15],
      8
    );
    p.oval(
      wingTip,
      [side * 0.066, 0.098, -0.112],
      [0.024, 0.022, 0.068],
      [0.24, side * -0.22, side * -0.12],
      10
    );
  }

  // Upturned duck tail + characteristic mallard curl
  p.oval(bodyCream, [0, 0.105, -0.158], [0.048, 0.032, 0.072], [0.48, 0, 0], 10);
  p.oval(tailDark, [0, 0.126, -0.172], [0.026, 0.024, 0.042], [0.72, 0, 0], 8);

  // Graceful curved neck transitioning smoothly into white collar & emerald head
  p.rod(breast, [0, 0.092, 0.095], [0, 0.132, 0.108], 0.056, 0.044, 12);
  p.oval(collar, [0, 0.134, 0.108], [0.046, 0.016, 0.048], undefined, 12);
  p.rod(headGreen, [0, 0.136, 0.108], [0, 0.172, 0.114], 0.042, 0.044, 12);
  p.oval(headGreen, [0, 0.182, 0.118], [0.054, 0.052, 0.062], undefined, 14);

  // Sculpted golden duck bill with subtle dark nail tip
  p.oval(billGold, [0, 0.172, 0.188], [0.036, 0.017, 0.054], [0.08, 0, 0], 12);
  p.oval(billTip, [0, 0.168, 0.236], [0.014, 0.01, 0.012], undefined, 8);

  // Glossy dark eyes with cream catchlights
  for (const side of [-1, 1]) {
    p.oval(eye, [side * 0.044, 0.194, 0.142], [0.011, 0.011, 0.011], undefined, 8);
    p.oval(collar, [side * 0.049, 0.198, 0.149], [0.004, 0.004, 0.004], undefined, 6);
  }
  return p.finish();
}

/** Sculpted 3D English robin songbird body (wings are articulated separately for flapping flight) */
function createSongbirdGeometry(): T.BufferGeometry {
  const p = new Paint();
  const back = "#8c7058";
  const wingDeep = "#685240";
  const breast = "#d87750";
  const belly = "#f0e6d2";
  const eye = "#231c18";

  // Plump robin body, terracotta breast & cream lower belly
  p.oval(back, [0, 0.078, -0.012], [0.056, 0.054, 0.082], [0.18, 0, 0], 14);
  p.oval(breast, [0, 0.078, 0.036], [0.048, 0.048, 0.048], undefined, 12);
  p.oval(belly, [0, 0.046, -0.015], [0.042, 0.032, 0.055], undefined, 10);

  // Head & expressive eyes
  p.oval(back, [0, 0.132, 0.046], [0.042, 0.04, 0.044], undefined, 12);
  for (const side of [-1, 1]) {
    p.oval(eye, [side * 0.034, 0.142, 0.064], [0.009, 0.009, 0.009], undefined, 8);
    p.oval("#faf6ec", [side * 0.038, 0.146, 0.07], [0.0035, 0.0035, 0.0035], undefined, 6);
  }
  // Slender beak
  p.rod("#d49e48", [0, 0.13, 0.082], [0, 0.125, 0.126], 0.012, 0.003, 8);

  // Fanned tail feathers
  p.oval(wingDeep, [0, 0.095, -0.105], [0.028, 0.011, 0.064], [0.32, 0, 0], 10);
  p.oval(wingDeep, [-0.018, 0.094, -0.102], [0.016, 0.009, 0.056], [0.32, -0.16, 0], 8);
  p.oval(wingDeep, [0.018, 0.094, -0.102], [0.016, 0.009, 0.056], [0.32, 0.16, 0], 8);

  return p.finish();
}

/** Articulated robin wing extending along +X (mirrored for left wing) */
function createBirdWingGeometry(): T.BufferGeometry {
  const p = new Paint();
  p.oval("#7a604b", [0.045, 0, -0.01], [0.052, 0.012, 0.038], [0, -0.15, 0], 10);
  p.oval("#5e4838", [0.082, 0, -0.022], [0.036, 0.009, 0.026], [0, -0.25, 0], 8);
  return p.finish();
}

const windRibbonVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const windRibbonFragment = `
varying vec2 vUv;
uniform float uProgress;
uniform float uDusk;
void main() {
  // Traveling brushstroke packet moving from vUv.x = 0 -> 1
  float head = uProgress;
  float tail = uProgress - 0.42;
  float along = smoothstep(tail, tail + 0.16, vUv.x) * smoothstep(head, head - 0.12, vUv.x);
  float across = sin(vUv.y * 3.14159265);
  float env = sin(clamp(uProgress, 0.0, 1.0) * 3.14159265);
  float alpha = along * across * env * mix(0.46, 0.24, uDusk);
  if (alpha < 0.01) discard;
  vec3 col = mix(vec3(0.99, 0.98, 0.94), vec3(0.80, 0.85, 0.98), uDusk);
  gl_FragColor = vec4(col, alpha);
}`;

function createCurvedWindRibbonGeo(length: number, width: number): T.BufferGeometry {
  const segX = 28;
  const geo = new T.PlaneGeometry(length, width, segX, 1);
  const pos = geo.getAttribute("position");
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const u = x / length + 0.5;
    // Gentle painterly S-curl floating horizontally across the meadow
    const zCurve = Math.sin(u * Math.PI * 2.2) * 0.55;
    const yLift = Math.sin(u * Math.PI * 1.5) * 0.32;
    pos.setXYZ(i, x, yLift + y * 0.25, zCurve + y);
  }
  geo.computeVertexNormals();
  return geo;
}

/** Delicate translucent watercolor wind ribbons gliding across the meadow during gusts */
export const WindGustRibbons3D = memo(function WindGustRibbons3D({
  dusk,
  simStateRef,
}: {
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const geo = useMemo(() => createCurvedWindRibbonGeo(7.5, 0.14), []);
  const ribbons = useMemo(
    () => [
      { key: "gust-0", x: -1.5, y: 1.55, z: -2.2, period: 7.4, offset: 0.0, yaw: 0.42 },
      { key: "gust-1", x: 1.2, y: 1.95, z: 1.6, period: 8.6, offset: 2.8, yaw: 0.34 },
      { key: "gust-2", x: -2.4, y: 1.35, z: 3.1, period: 9.8, offset: 5.1, yaw: 0.48 },
      { key: "gust-3", x: 2.6, y: 2.35, z: -1.4, period: 11.0, offset: 1.4, yaw: 0.38 },
    ],
    []
  );

  const materials = useMemo(
    () =>
      ribbons.map(
        () =>
          new T.ShaderMaterial({
            uniforms: {
              uProgress: { value: 0 },
              uDusk: { value: dusk ? 1 : 0 },
            },
            vertexShader: windRibbonVertex,
            fragmentShader: windRibbonFragment,
            transparent: true,
            depthWrite: false,
            side: T.DoubleSide,
          })
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ribbons]
  );

  useEffect(() => {
    materials.forEach((m) => {
      m.uniforms.uDusk!.value = dusk ? 1 : 0;
    });
  }, [dusk, materials]);

  useEffect(() => {
    return () => {
      geo.dispose();
      materials.forEach((m) => m.dispose());
    };
  }, [geo, materials]);

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      const mat = materials[i]!;
      // Active for ~3.2s of each period so gusts feel breezy and intermittent, never busy
      const cycle = ((t + r.offset) % r.period + r.period) % r.period;
      const activeDur = 3.2;
      mat.uniforms.uProgress!.value =
        cycle < activeDur ? (cycle / activeDur) * 1.42 : -0.5;
    }
  });

  return (
    <group>
      {ribbons.map((r, i) => (
        <mesh
          key={r.key}
          geometry={geo}
          material={materials[i]!}
          position={[r.x, r.y, r.z]}
          rotation={[0, r.yaw, 0]}
          raycast={ignore}
          renderOrder={3}
        />
      ))}
    </group>
  );
});

interface RabbitPlan {
  key: string;
  waypoints: Array<[number, number]>;
  phase: number;
  scale: number;
}

interface DuckPlan {
  key: string;
  waypoints: Array<[number, number]>;
  phase: number;
  speed: number;
}

interface BirdPlan {
  key: string;
  perches: Array<[number, number, number]>;
  phase: number;
}

/**
 * Ambient 3D watercolor meadow wildlife:
 * hopping bunnies on open meadow grass, paddling ducks on the brook with wake ripples,
 * fluttering pastel butterflies over flower patches, and occasional arcing songbirds.
 */
export const MeadowWildlife3D = memo(function MeadowWildlife3D({
  world,
  spots,
  terrain,
  field,
  dusk,
  sharedMat,
  inkMaterial,
  simStateRef,
}: {
  world: VillageWorld;
  spots: FishingSpot[];
  terrain: T.PlaneGeometry;
  field: VillageField;
  dusk: boolean;
  sharedMat: T.Material;
  inkMaterial: T.Material;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const fallbackRabbitGeo = useMemo(() => createRabbitGeometry(), []);
  const fallbackDuckGeo = useMemo(() => createDuckGeometry(), []);
  const rabbitGeo = useVillageGeometry("rabbitHero", fallbackRabbitGeo);
  const duckGeo = useVillageGeometry("duckHero", fallbackDuckGeo);
  const heroRabbitBase = useHeroGLB("rabbit", { dusk, inkMaterial });
  const heroDuckBase = useHeroGLB("duck", { dusk, inkMaterial });
  const heroRabbitClones = useMemo(
    () => (heroRabbitBase ? [0, 1, 2].map(() => heroRabbitBase.clone(true)) : null),
    [heroRabbitBase]
  );
  const heroDuckClones = useMemo(
    () => (heroDuckBase ? [0, 1].map(() => heroDuckBase.clone(true)) : null),
    [heroDuckBase]
  );
  const birdGeo = useMemo(() => createSongbirdGeometry(), []);
  const birdWingGeo = useMemo(() => createBirdWingGeometry(), []);

  // Soft watercolor ground/water contact shadow & painted concentric ripple wake
  const flatPlaneGeo = useMemo(() => {
    const g = new T.PlaneGeometry(1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const shadowMat = useMemo(
    () =>
      new T.MeshBasicMaterial({
        map: getContactShadowTexture(),
        transparent: true,
        opacity: dusk ? 0.34 : 0.48,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
      }),
    [dusk]
  );
  const wakeMat = useMemo(
    () =>
      new T.MeshBasicMaterial({
        map: getWaterRippleTexture(),
        color: dusk ? "#9ab0cc" : "#ffffff",
        transparent: true,
        opacity: dusk ? 0.34 : 0.62,
        side: T.DoubleSide,
        depthWrite: false,
      }),
    [dusk]
  );

  // Hand-painted Beatrix Potter butterfly wing cards (hinged along inner edge)
  const butterflyWingGeoR = useMemo(() => {
    const g = new T.PlaneGeometry(0.105, 0.105);
    g.translate(0.0525, 0, 0);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const butterflyWingGeoL = useMemo(() => {
    const g = new T.PlaneGeometry(0.105, 0.105);
    g.translate(0.0525, 0, 0);
    g.scale(-1, 1, 1);
    g.rotateX(-Math.PI / 2);
    return g;
  }, []);
  const butterflyBodyGeo = useMemo(() => {
    const g = new T.CapsuleGeometry(0.007, 0.042, 4, 6);
    g.rotateX(Math.PI / 2);
    return g;
  }, []);
  const butterflyBodyMat = useMemo(
    () => new T.MeshBasicMaterial({ color: "#3d2c20" }),
    []
  );
  const butterflyMats = useMemo(
    () =>
      getButterflyWingTextures().map(
        (tex) =>
          new T.MeshBasicMaterial({
            map: tex,
            color: dusk ? "#a8b4d2" : "#ffffff",
            side: T.DoubleSide,
            transparent: true,
            alphaTest: 0.25,
            depthWrite: false,
          })
      ),
    [dusk]
  );

  useEffect(() => {
    return () => {
      fallbackRabbitGeo.dispose();
      fallbackDuckGeo.dispose();
      birdGeo.dispose();
      birdWingGeo.dispose();
      flatPlaneGeo.dispose();
      shadowMat.dispose();
      wakeMat.dispose();
      butterflyWingGeoR.dispose();
      butterflyWingGeoL.dispose();
      butterflyBodyGeo.dispose();
      butterflyBodyMat.dispose();
      butterflyMats.forEach((m) => m.dispose());
    };
  }, [
    fallbackRabbitGeo,
    fallbackDuckGeo,
    birdGeo,
    birdWingGeo,
    flatPlaneGeo,
    shadowMat,
    wakeMat,
    butterflyWingGeoR,
    butterflyWingGeoL,
    butterflyBodyGeo,
    butterflyBodyMat,
    butterflyMats,
  ]);

  const { rabbits, ducks, butterflies, birds } = useMemo(() => {
    const r = seeded(world.seed + 5519);
    const occupied = new Set(
      Object.values(world.buildings).map((b) => tileKey(b.gx, b.gz))
    );

    const openMeadow: Array<[number, number]> = [];
    const flowerSpots: Array<[number, number]> = [];
    const treePerches: Array<[number, number, number]> = [];
    const brookTiles: Array<{ x: number; z: number }> = [];

    for (let gz = 0; gz < world.height; gz++) {
      for (let gx = 0; gx < world.width; gx++) {
        const tile = getTileAt(world, gx, gz);
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        const dist = Math.hypot(wx, wz);
        if (dist > 7.6) continue;
        const key = tileKey(gx, gz);

        if (tile.terrain === "water" && !tile.hasPath && dist < 7.2) {
          // Only interior brook cells bordering land
          const hasBank =
            (gx > 0 && getTileAt(world, gx - 1, gz).terrain !== "water") ||
            (gx < world.width - 1 &&
              getTileAt(world, gx + 1, gz).terrain !== "water") ||
            (gz > 0 && getTileAt(world, gx, gz - 1).terrain !== "water") ||
            (gz < world.height - 1 &&
              getTileAt(world, gx, gz + 1).terrain !== "water");
          if (hasBank) brookTiles.push({ x: wx, z: wz });
          continue;
        }

        if (tile.terrain === "water") continue;

        if (tile.foliage === "trees") {
          treePerches.push([wx, field.sampleHeight(wx, wz) + 1.48, wz]);
        } else if (tile.foliage === "flowers") {
          flowerSpots.push([wx, wz]);
        }

        if (
          !tile.hasPath &&
          !tile.hasWall &&
          tile.foliage !== "trees" &&
          !occupied.has(key)
        ) {
          openMeadow.push([wx, wz]);
        }
      }
    }

    // 1. Build 3 miniature meadow rabbits with short local hop loops
    const rabbitList: RabbitPlan[] = [];
    if (openMeadow.length >= 6) {
      for (let i = 0; i < 3; i++) {
        const start =
          openMeadow[Math.floor((i * 0.31 + r() * 0.25) * openMeadow.length) % openMeadow.length]!;
        // Pick 3 nearby meadow spots within ~3.8 tiles so each bunny has a cozy home patch
        const nearby = openMeadow.filter(
          ([x, z]) =>
            Math.hypot(x - start[0], z - start[1]) > 1.2 &&
            Math.hypot(x - start[0], z - start[1]) < 4.2
        );
        const pts: Array<[number, number]> = [start];
        for (let k = 0; k < 3 && nearby.length > 0; k++) {
          pts.push(nearby[Math.floor(r() * nearby.length)]!);
        }
        if (pts.length >= 2) {
          rabbitList.push({
            key: `rabbit-${i}`,
            waypoints: pts,
            phase: i * 3.7 + r() * 2,
            scale: 0.78 + r() * 0.18,
          });
        }
      }
    }

    // 2. Build 2 brook ducks paddling gently back and forth along sorted brook cells
    const duckList: DuckPlan[] = [];
    if (brookTiles.length >= 3) {
      brookTiles.sort((a, b) => a.z - b.z || a.x - b.x);
      const track = duckTrack(brookTiles, spots, terrain);
      if (track.length >= 2) {
        const loop = [...track, ...track.slice(1, -1).reverse()];
        duckList.push({
          key: "duck-0",
          waypoints: loop,
          phase: 0.15,
          speed: 0.22,
        });
        if (track.length >= 4) {
          duckList.push({
            key: "duck-1",
            waypoints: loop,
            phase: 0.62,
            speed: 0.19,
          });
        }
      }
    }

    // 3. Build 5 fluttering butterflies around flower patches or sunny meadow spots
    const bSpots = flowerSpots.length >= 3 ? flowerSpots : openMeadow;
    const butterflyList = Array.from({ length: 5 }, (_, i) => {
      const anchor =
        bSpots.length > 0
          ? bSpots[Math.floor(((i + 0.5) / 5) * bSpots.length) % bSpots.length]!
          : ([0, 0] as [number, number]);
      return {
        key: `butterfly-${i}`,
        cx: anchor[0],
        cz: anchor[1],
        radius: 0.65 + r() * 0.85,
        yBase: field.sampleHeight(anchor[0], anchor[1]) + 0.52 + r() * 0.45,
        speed: 0.75 + r() * 0.55,
        phase: r() * Math.PI * 2,
        matIndex: i % 4,
      };
    });

    // 4. Build 2 perched/arcing songbirds between blossom trees
    const birdList: BirdPlan[] = [];
    if (treePerches.length >= 2) {
      for (let i = 0; i < Math.min(2, treePerches.length); i++) {
        const perches = treePerches.filter((_, idx) => (idx + i) % 2 === 0);
        if (perches.length >= 2) {
          birdList.push({
            key: `bird-${i}`,
            perches,
            phase: i * 5.2 + 1.3,
          });
        }
      }
    }

    return {
      rabbits: rabbitList,
      ducks: duckList,
      butterflies: butterflyList,
      birds: birdList,
    };
  }, [world, field, spots, terrain]);

  const rabbitRefs = useRef<(T.Group | null)[]>([]);
  const rabbitShadowRefs = useRef<(T.Mesh | null)[]>([]);
  const rabbitYawRef = useRef<number[]>([]);
  const duckRefs = useRef<(T.Group | null)[]>([]);
  const duckShadowRefs = useRef<(T.Mesh | null)[]>([]);
  const duckYawRef = useRef<number[]>([]);
  const wakeRefs = useRef<(T.Mesh | null)[]>([]);
  const butterflyRefs = useRef<(T.Group | null)[]>([]);
  const wingLRefs = useRef<(T.Mesh | null)[]>([]);
  const wingRRefs = useRef<(T.Mesh | null)[]>([]);
  const birdRefs = useRef<(T.Group | null)[]>([]);
  const birdWingLRefs = useRef<(T.Group | null)[]>([]);
  const birdWingRRefs = useRef<(T.Group | null)[]>([]);

  useFrame((_, delta) => {
    const t = simStateRef.current.elapsed;
    const turnAlpha = Math.min(1, delta * 5.5);

    // Animate hopping meadow rabbits (hop between waypoints, then pause & nibble)
    for (let i = 0; i < rabbits.length; i++) {
      const g = rabbitRefs.current[i];
      const sh = rabbitShadowRefs.current[i];
      const plan = rabbits[i]!;
      if (!g || plan.waypoints.length < 2) continue;

      const cycleDur = 6.4; // 2.4s hopping + 4.0s nibbling/resting
      const total = t + plan.phase;
      const leg = Math.floor(total / cycleDur);
      const localT = (total % cycleDur + cycleDur) % cycleDur;
      const from = plan.waypoints[leg % plan.waypoints.length]!;
      const to = plan.waypoints[(leg + 1) % plan.waypoints.length]!;

      const moveDur = 2.4;
      const moveFrac = Math.min(1, localT / moveDur);
      const x = from[0] + (to[0] - from[0]) * moveFrac;
      const z = from[1] + (to[1] - from[1]) * moveFrac;
      const groundY = Math.max(0.22, field.sampleHeight(x, z));

      let hopY = 0;
      let pitch = 0;
      if (localT < moveDur) {
        // 4 distinct little bunny hops per leg
        const hopPhase = (moveFrac * 4) % 1;
        hopY = Math.sin(hopPhase * Math.PI) * 0.14;
        pitch = -Math.cos(hopPhase * Math.PI) * 0.18;
      } else {
        // Cozy clover nibble bob while paused
        pitch = Math.max(0, Math.sin((localT - moveDur) * 3.8)) * 0.22;
      }

      const targetYaw = Math.atan2(to[0] - from[0], to[1] - from[1]);
      const prevYaw = rabbitYawRef.current[i] ?? targetYaw;
      const yaw = lerpAngle(prevYaw, targetYaw, turnAlpha);
      rabbitYawRef.current[i] = yaw;

      g.position.set(x, groundY + hopY, z);
      g.rotation.set(pitch, yaw, 0);

      if (sh) {
        const s = plan.scale * (0.34 - hopY * 0.55);
        sh.position.set(x, groundY + 0.015, z);
        sh.scale.set(s, 1, s * 1.18);
      }
    }

    // Animate paddling brook ducks, soft water reflections & painted wake ripples
    for (let i = 0; i < ducks.length; i++) {
      const g = duckRefs.current[i];
      const sh = duckShadowRefs.current[i];
      const wake = wakeRefs.current[i];
      const plan = ducks[i]!;
      if (!g || plan.waypoints.length < 2) continue;

      const n = plan.waypoints.length;
      const u = ((t * plan.speed + plan.phase * n) % n + n) % n;
      const idx = Math.floor(u);
      const frac = u - idx;
      const a = plan.waypoints[idx % n]!;
      const b = plan.waypoints[(idx + 1) % n]!;
      const x = a[0] + (b[0] - a[0]) * frac;
      const z = a[1] + (b[1] - a[1]) * frac;
      const targetYaw = Math.atan2(b[0] - a[0], b[1] - a[1]);
      const prevYaw = duckYawRef.current[i] ?? targetYaw;
      const yaw = lerpAngle(prevYaw, targetYaw, turnAlpha);
      duckYawRef.current[i] = yaw;

      const bob = Math.sin(t * 2.8 + i * 2.1) * 0.015;
      g.position.set(x, -0.02 + bob, z);
      g.rotation.set(Math.sin(t * 2.2 + i) * 0.045, yaw, Math.cos(t * 2.4 + i) * 0.055);

      if (sh) {
        sh.position.set(x, 0.003, z);
        sh.rotation.y = yaw;
        sh.scale.set(0.28, 1, 0.36);
      }

      if (wake) {
        const pulse = ((t * 0.72 + i * 0.5) % 1 + 1) % 1;
        wake.position.set(
          x - Math.sin(yaw) * (0.08 + pulse * 0.16),
          0.006,
          z - Math.cos(yaw) * (0.08 + pulse * 0.16)
        );
        const s = 0.28 + pulse * 0.34;
        wake.scale.set(s, 1, s);
      }
    }

    // Animate daytime butterflies (tuck away at dusk so fireflies shine)
    if (!dusk) {
      for (let i = 0; i < butterflies.length; i++) {
        const g = butterflyRefs.current[i];
        const wl = wingLRefs.current[i];
        const wr = wingRRefs.current[i];
        const bf = butterflies[i]!;
        if (!g) continue;
        const a = t * bf.speed + bf.phase;
        const x = bf.cx + Math.cos(a) * bf.radius + Math.sin(a * 2.3) * 0.22;
        const z = bf.cz + Math.sin(a * 0.85) * bf.radius;
        const y = bf.yBase + Math.sin(t * 3.1 + bf.phase) * 0.18;
        const dx = -Math.sin(a) * bf.radius + Math.cos(a * 2.3) * 0.5;
        const dz = Math.cos(a * 0.85) * bf.radius * 0.85;
        g.position.set(x, y, z);
        g.rotation.y = Math.atan2(dx, dz);
        const flap = Math.sin(t * 14.5 + bf.phase) * 0.88;
        if (wl) wl.rotation.z = flap;
        if (wr) wr.rotation.z = -flap;
      }
    }

    // Animate songbirds perching on blossom trees and gliding with flapping wings between them
    for (let i = 0; i < birds.length; i++) {
      const g = birdRefs.current[i];
      const wl = birdWingLRefs.current[i];
      const wr = birdWingRRefs.current[i];
      const plan = birds[i]!;
      if (!g || plan.perches.length < 2) continue;

      const cycleDur = 11.5; // 8.8s perched + 2.7s arcing flight
      const total = t + plan.phase;
      const leg = Math.floor(total / cycleDur);
      const localT = (total % cycleDur + cycleDur) % cycleDur;
      const from = plan.perches[leg % plan.perches.length]!;
      const to = plan.perches[(leg + 1) % plan.perches.length]!;

      const flyDur = 2.7;
      if (localT < flyDur) {
        const f = localT / flyDur;
        const ease = f * f * (3 - 2 * f);
        const x = from[0] + (to[0] - from[0]) * ease;
        const z = from[2] + (to[2] - from[2]) * ease;
        const arcY = Math.sin(f * Math.PI) * 1.65;
        const y = from[1] + (to[1] - from[1]) * ease + arcY;
        const yaw = Math.atan2(to[0] - from[0], to[2] - from[2]);
        g.position.set(x, y, z);
        g.rotation.set(-Math.cos(f * Math.PI) * 0.25, yaw, Math.sin(t * 12) * 0.12);
        const flap = Math.sin(t * 18 + i * 2.1) * 0.72;
        if (wl) wl.rotation.set(0, 0, -flap);
        if (wr) wr.rotation.set(0, 0, flap);
      } else {
        // Gently hopping & looking around on the branch with wings neatly tucked
        const hop = Math.max(0, Math.sin((localT - flyDur) * 2.4)) * 0.04;
        const look = Math.sin((localT - flyDur) * 1.3 + i) * 0.65;
        g.position.set(to[0], to[1] + hop, to[2]);
        g.rotation.set(0, look, 0);
        if (wl) wl.rotation.set(0.2, 0.35, 0.95);
        if (wr) wr.rotation.set(0.2, -0.35, -0.95);
      }
    }
  });

  return (
    <group>
      {/* Hopping 3D Meadow Rabbits + Grounded Contact Shadows */}
      {rabbits.map((plan, i) => (
        <group key={plan.key}>
          <mesh
            ref={(el) => {
              rabbitShadowRefs.current[i] = el;
            }}
            geometry={flatPlaneGeo}
            material={shadowMat}
            raycast={ignore}
          />
          <group
            ref={(el) => {
              rabbitRefs.current[i] = el;
            }}
            scale={plan.scale}
          >
            {heroRabbitClones ? (
              <primitive object={heroRabbitClones[i % heroRabbitClones.length]!} />
            ) : (
              <>
                <mesh geometry={rabbitGeo} material={sharedMat} castShadow raycast={ignore} />
                <mesh geometry={rabbitGeo} material={inkMaterial} raycast={ignore} />
              </>
            )}
          </group>
        </group>
      ))}

      {/* Paddling 3D Brook Ducks + Soft Water Reflection + Painted Wake Ripples */}
      {ducks.map((plan, i) => (
        <group key={plan.key}>
          <mesh
            ref={(el) => {
              duckShadowRefs.current[i] = el;
            }}
            geometry={flatPlaneGeo}
            material={shadowMat}
            raycast={ignore}
          />
          <group
            ref={(el) => {
              duckRefs.current[i] = el;
            }}
            scale={0.88}
          >
            {heroDuckClones ? (
              <primitive object={heroDuckClones[i % heroDuckClones.length]!} />
            ) : (
              <>
                <mesh geometry={duckGeo} material={sharedMat} castShadow raycast={ignore} />
                <mesh geometry={duckGeo} material={inkMaterial} raycast={ignore} />
              </>
            )}
          </group>
          <mesh
            ref={(el) => {
              wakeRefs.current[i] = el;
            }}
            geometry={flatPlaneGeo}
            material={wakeMat}
            raycast={ignore}
          />
        </group>
      ))}

      {/* Fluttering Hand-Painted Watercolor Meadow Butterflies (daytime) */}
      {!dusk &&
        butterflies.map((bf, i) => (
          <group
            key={bf.key}
            ref={(el) => {
              butterflyRefs.current[i] = el;
            }}
            position={[bf.cx, bf.yBase, bf.cz]}
          >
            <mesh
              geometry={butterflyBodyGeo}
              material={butterflyBodyMat}
              raycast={ignore}
            />
            <mesh
              ref={(el) => {
                wingLRefs.current[i] = el;
              }}
              geometry={butterflyWingGeoL}
              material={butterflyMats[bf.matIndex % butterflyMats.length]!}
              raycast={ignore}
            />
            <mesh
              ref={(el) => {
                wingRRefs.current[i] = el;
              }}
              geometry={butterflyWingGeoR}
              material={butterflyMats[bf.matIndex % butterflyMats.length]!}
              raycast={ignore}
            />
          </group>
        ))}

      {/* Perched & Arcing 3D English Robins with Articulated Flapping Wings */}
      {birds.map((plan, i) => (
        <group
          key={plan.key}
          ref={(el) => {
            birdRefs.current[i] = el;
          }}
          scale={0.94}
        >
          <mesh geometry={birdGeo} material={sharedMat} castShadow raycast={ignore} />
          <mesh geometry={birdGeo} material={inkMaterial} raycast={ignore} />
          <group
            ref={(el) => {
              birdWingRRefs.current[i] = el;
            }}
            position={[0.042, 0.088, 0.005]}
          >
            <mesh geometry={birdWingGeo} material={sharedMat} raycast={ignore} />
            <mesh geometry={birdWingGeo} material={inkMaterial} raycast={ignore} />
          </group>
          <group
            ref={(el) => {
              birdWingLRefs.current[i] = el;
            }}
            position={[-0.042, 0.088, 0.005]}
            scale={[-1, 1, 1]}
          >
            <mesh geometry={birdWingGeo} material={sharedMat} raycast={ignore} />
            <mesh geometry={birdWingGeo} material={inkMaterial} raycast={ignore} />
          </group>
        </group>
      ))}
    </group>
  );
});

/**
 * True-curve 3D flowing watercolor streamlines and drifting fallen willow leaves
 * gliding continuously downstream along the winding brook centerline into the waterfall.
 */
export const BrookCurrent3D = memo(function BrookCurrent3D({
  world,
  dusk,
  simStateRef,
}: {
  world: VillageWorld;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
  const curve = useMemo(() => {
    const pts = collectBrookCenterline(world);
    if (pts.length < 2) return null;
    // Extend the downstream end gently to the waterfall lip
    const last = pts[pts.length - 1]!;
    const r = Math.max(0.001, Math.hypot(last[0], last[1]));
    const extended: T.Vector3[] = pts.map(([x, z]) => new T.Vector3(x, 0.014, z));
    extended.push(
      new T.Vector3((last[0] / r) * 8.76, 0.006, (last[1] / r) * 8.76)
    );
    return new T.CatmullRomCurve3(extended);
  }, [world]);

  const streakGeo = useMemo(() => {
    // Tapered slender oval brushstroke lying flat on the water surface (+Z forward)
    const g = new T.PlaneGeometry(0.085, 0.62, 1, 6);
    const pos = g.getAttribute("position");
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const u = y / 0.62 + 0.5;
      const taper = Math.sin(u * Math.PI);
      pos.setXYZ(i, x * taper, 0, y);
    }
    g.computeVertexNormals();
    return g;
  }, []);

  const leafGeo = useMemo(() => {
    const g = new T.CircleGeometry(0.055, 6);
    g.rotateX(-Math.PI / 2);
    g.scale(0.65, 1, 1.35);
    return g;
  }, []);

  const streakMatWhite = useMemo(
    () =>
      new T.MeshBasicMaterial({
        color: dusk ? "#b8c7e4" : "#fbfaf5",
        transparent: true,
        opacity: dusk ? 0.42 : 0.66,
        depthWrite: false,
      }),
    [dusk]
  );

  const streakMatInk = useMemo(
    () =>
      new T.MeshBasicMaterial({
        color: dusk ? "#404d73" : "#4a6486",
        transparent: true,
        opacity: dusk ? 0.28 : 0.34,
        depthWrite: false,
      }),
    [dusk]
  );

  const leafMat = useMemo(
    () =>
      new T.MeshBasicMaterial({
        color: dusk ? "#7c8d66" : "#b8c86e",
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
      }),
    [dusk]
  );

  useEffect(() => {
    return () => {
      streakGeo.dispose();
      leafGeo.dispose();
      streakMatWhite.dispose();
      streakMatInk.dispose();
      leafMat.dispose();
    };
  }, [streakGeo, leafGeo, streakMatWhite, streakMatInk, leafMat]);

  const streaks = useMemo(() => {
    const r = seeded(world.seed + 8821);
    return Array.from({ length: 16 }, (_, i) => ({
      key: `streamline-${i}`,
      offset: i / 16 + r() * 0.03,
      speed: 0.058 + r() * 0.022,
      lateral: (r() - 0.5) * 0.56,
      lengthScale: 0.72 + r() * 0.68,
      isInk: i % 3 === 0,
    }));
  }, [world.seed]);

  const leaves = useMemo(() => {
    const r = seeded(world.seed + 9103);
    return Array.from({ length: 3 }, (_, i) => ({
      key: `leaf-${i}`,
      offset: i / 3 + r() * 0.15,
      speed: 0.046 + r() * 0.012,
      lateral: (r() - 0.5) * 0.44,
      spin: (r() - 0.5) * 1.4,
    }));
  }, [world.seed]);

  const streakRefs = useRef<(T.Mesh | null)[]>([]);
  const leafRefs = useRef<(T.Mesh | null)[]>([]);
  const ptScratch = useMemo(() => new T.Vector3(), []);
  const tanScratch = useMemo(() => new T.Vector3(), []);

  useFrame(() => {
    if (!curve) return;
    const t = simStateRef.current.elapsed;

    for (let i = 0; i < streaks.length; i++) {
      const m = streakRefs.current[i];
      const s = streaks[i]!;
      if (!m) continue;
      const u = ((t * s.speed + s.offset) % 1 + 1) % 1;
      curve.getPointAt(u, ptScratch);
      curve.getTangentAt(u, tanScratch);
      const perpX = -tanScratch.z;
      const perpZ = tanScratch.x;
      const yaw = Math.atan2(tanScratch.x, tanScratch.z);
      // Taper gently at the upstream spring and accelerate smoothly into the waterfall lip
      const edgeScale =
        Math.min(1, u * 10) * Math.min(1, (1 - u) * 14);
      m.position.set(
        ptScratch.x + perpX * s.lateral,
        ptScratch.y + (s.isInk ? 0.002 : 0.005),
        ptScratch.z + perpZ * s.lateral
      );
      m.rotation.set(0, yaw, 0);
      m.scale.set(
        edgeScale,
        1,
        s.lengthScale * (0.8 + edgeScale * 0.45)
      );
    }

    for (let i = 0; i < leaves.length; i++) {
      const m = leafRefs.current[i];
      const lf = leaves[i]!;
      if (!m) continue;
      const u = ((t * lf.speed + lf.offset) % 1 + 1) % 1;
      curve.getPointAt(u, ptScratch);
      curve.getTangentAt(u, tanScratch);
      const perpX = -tanScratch.z;
      const perpZ = tanScratch.x;
      const sway = Math.sin(t * 2.1 + i * 2.4) * 0.08;
      const edgeScale = Math.min(1, u * 12) * Math.min(1, (1 - u) * 14);
      m.position.set(
        ptScratch.x + perpX * (lf.lateral + sway),
        ptScratch.y + 0.01,
        ptScratch.z + perpZ * (lf.lateral + sway)
      );
      m.rotation.set(0, t * lf.spin + i * 1.7, 0);
      m.scale.setScalar(edgeScale);
    }
  });

  if (!curve) return null;

  return (
    <group>
      {streaks.map((s, i) => (
        <mesh
          key={s.key}
          ref={(el) => {
            streakRefs.current[i] = el;
          }}
          geometry={streakGeo}
          material={s.isInk ? streakMatInk : streakMatWhite}
          raycast={ignore}
          renderOrder={1}
        />
      ))}
      {leaves.map((lf, i) => (
        <mesh
          key={lf.key}
          ref={(el) => {
            leafRefs.current[i] = el;
          }}
          geometry={leafGeo}
          material={leafMat}
          raycast={ignore}
          renderOrder={1}
        />
      ))}
    </group>
  );
});
