import {
  memo,
  useEffect,
  useLayoutEffect,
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
import { seeded } from "./crossing/paint";
import { collectBrookCenterline } from "./paintedMeadow";
import type { VillageField } from "./villageField";
import { getButterflyWingTextures } from "./watercolorFlora";

const ignore = () => null;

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

const windRibbonVertex = `
attribute float aProgress;
varying vec2 vUv;
varying float vProgress;
void main() {
  vUv = uv;
  vProgress = aProgress;
  gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
}`;

const windRibbonFragment = `
varying vec2 vUv;
varying float vProgress;
uniform float uDusk;
void main() {
  // Traveling brushstroke packet moving from vUv.x = 0 -> 1
  float head = vProgress;
  float tail = vProgress - 0.42;
  float along = smoothstep(tail, tail + 0.16, vUv.x) * smoothstep(head, head - 0.12, vUv.x);
  float across = sin(vUv.y * 3.14159265);
  float env = sin(clamp(vProgress, 0.0, 1.0) * 3.14159265);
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
  const ribbons = useMemo(
    () => [
      { key: "gust-0", x: -1.5, y: 1.55, z: -2.2, period: 7.4, offset: 0.0, yaw: 0.42 },
      { key: "gust-1", x: 1.2, y: 1.95, z: 1.6, period: 8.6, offset: 2.8, yaw: 0.34 },
      { key: "gust-2", x: -2.4, y: 1.35, z: 3.1, period: 9.8, offset: 5.1, yaw: 0.48 },
      { key: "gust-3", x: 2.6, y: 2.35, z: -1.4, period: 11.0, offset: 1.4, yaw: 0.38 },
    ],
    []
  );
  const progress = useMemo(
    () => new T.InstancedBufferAttribute(new Float32Array(ribbons.length), 1),
    [ribbons]
  );
  const geo = useMemo(() => {
    const g = createCurvedWindRibbonGeo(7.5, 0.14);
    g.setAttribute("aProgress", progress);
    return g;
  }, [progress]);
  const material = useMemo(
    () =>
      new T.ShaderMaterial({
        uniforms: { uDusk: { value: dusk ? 1 : 0 } },
        vertexShader: windRibbonVertex,
        fragmentShader: windRibbonFragment,
        transparent: true,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );
  const meshRef = useRef<T.InstancedMesh>(null);
  const dummy = useMemo(() => new T.Object3D(), []);

  useEffect(() => {
    material.uniforms.uDusk!.value = dusk ? 1 : 0;
  }, [dusk, material]);

  useEffect(() => {
    return () => {
      geo.dispose();
      material.dispose();
    };
  }, [geo, material]);

  useLayoutEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      dummy.position.set(r.x, r.y, r.z);
      dummy.rotation.set(0, r.yaw, 0);
      dummy.scale.setScalar(1);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }, [ribbons, dummy]);

  useFrame(() => {
    const t = simStateRef.current.elapsed;
    const values = progress.array as Float32Array;
    for (let i = 0; i < ribbons.length; i++) {
      const r = ribbons[i]!;
      // Active for ~3.2s of each period so gusts feel breezy and intermittent, never busy
      const cycle = ((t + r.offset) % r.period + r.period) % r.period;
      const activeDur = 3.2;
      values[i] = cycle < activeDur ? (cycle / activeDur) * 1.42 : -0.5;
    }
    progress.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[geo, material, ribbons.length]}
      raycast={ignore}
      renderOrder={3}
      frustumCulled={false}
    />
  );
});

/**
 * Ambient 3D watercolor meadow insects:
 * fluttering pastel butterflies over flower patches and sunlit meadow grass.
 */
export const MeadowWildlife3D = memo(function MeadowWildlife3D({
  world,
  field,
  dusk,
  simStateRef,
}: {
  world: VillageWorld;
  field: VillageField;
  dusk: boolean;
  simStateRef: MutableRefObject<VillageSimState>;
}) {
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
      butterflyWingGeoR.dispose();
      butterflyWingGeoL.dispose();
      butterflyBodyGeo.dispose();
      butterflyBodyMat.dispose();
      butterflyMats.forEach((m) => m.dispose());
    };
  }, [
    butterflyWingGeoR,
    butterflyWingGeoL,
    butterflyBodyGeo,
    butterflyBodyMat,
    butterflyMats,
  ]);

  const butterflies = useMemo(() => {
    const r = seeded(world.seed + 5519);
    const occupied = new Set(
      Object.values(world.buildings).map((b) => tileKey(b.gx, b.gz))
    );

    const openMeadow: Array<[number, number]> = [];
    const flowerSpots: Array<[number, number]> = [];

    for (let gz = 0; gz < world.height; gz++) {
      for (let gx = 0; gx < world.width; gx++) {
        const tile = getTileAt(world, gx, gz);
        if (tile.terrain === "water") continue;
        const [wx, wz] = gridToWorldXZ(gx, gz, world.width, world.height);
        if (Math.hypot(wx, wz) > 7.6) continue;
        const key = tileKey(gx, gz);

        if (tile.foliage === "flowers") {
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

    // Build 5 fluttering butterflies around flower patches or sunny meadow spots
    const bSpots = flowerSpots.length >= 3 ? flowerSpots : openMeadow;
    return Array.from({ length: 5 }, (_, i) => {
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
  }, [world, field]);

  const groups = useMemo(
    () =>
      butterflyMats.map((_, matIndex) =>
        butterflies
          .map((bf, index) => ({ bf, index }))
          .filter(({ bf }) => bf.matIndex % butterflyMats.length === matIndex)
      ),
    [butterflies, butterflyMats]
  );
  const bodyRef = useRef<T.InstancedMesh>(null);
  const wingLRefs = useRef<(T.InstancedMesh | null)[]>([]);
  const wingRRefs = useRef<(T.InstancedMesh | null)[]>([]);
  const scratch = useMemo(
    () => ({
      base: new T.Matrix4(),
      local: new T.Matrix4(),
      out: new T.Matrix4(),
      position: new T.Vector3(),
      quaternion: new T.Quaternion(),
      one: new T.Vector3(1, 1, 1),
      up: new T.Vector3(0, 1, 0),
    }),
    []
  );

  useFrame(() => {
    if (dusk) return;
    const t = simStateRef.current.elapsed;
    const { base, local, out, position, quaternion, one, up } = scratch;

    for (let m = 0; m < groups.length; m++) {
      const list = groups[m]!;
      const wl = wingLRefs.current[m];
      const wr = wingRRefs.current[m];
      const body = bodyRef.current;
      for (let j = 0; j < list.length; j++) {
        const { bf, index: i } = list[j]!;
        const a = t * bf.speed + bf.phase;
        const x = bf.cx + Math.cos(a) * bf.radius + Math.sin(a * 2.3) * 0.22;
        const z = bf.cz + Math.sin(a * 0.85) * bf.radius;
        const y = bf.yBase + Math.sin(t * 3.1 + bf.phase) * 0.18;
        const dx = -Math.sin(a) * bf.radius + Math.cos(a * 2.3) * 0.5;
        const dz = Math.cos(a * 0.85) * bf.radius * 0.85;
        position.set(x, y, z);
        quaternion.setFromAxisAngle(up, Math.atan2(dx, dz));
        base.compose(position, quaternion, one);
        if (body) body.setMatrixAt(i, base);
        const flap = Math.sin(t * 14.5 + bf.phase) * 0.88;
        if (wl) {
          local.makeRotationZ(flap);
          out.multiplyMatrices(base, local);
          wl.setMatrixAt(j, out);
        }
        if (wr) {
          local.makeRotationZ(-flap);
          out.multiplyMatrices(base, local);
          wr.setMatrixAt(j, out);
        }
      }
      if (wl) wl.instanceMatrix.needsUpdate = true;
      if (wr) wr.instanceMatrix.needsUpdate = true;
    }
    if (bodyRef.current) bodyRef.current.instanceMatrix.needsUpdate = true;
  });

  if (dusk) return null;

  return (
    <group>
      {/* Fluttering Hand-Painted Watercolor Meadow Butterflies (daytime) */}
      <instancedMesh
        ref={bodyRef}
        args={[butterflyBodyGeo, butterflyBodyMat, butterflies.length]}
        raycast={ignore}
        frustumCulled={false}
      />
      {groups.map((list, m) =>
        list.length > 0 ? (
          <group key={m}>
            <instancedMesh
              ref={(el) => {
                wingLRefs.current[m] = el;
              }}
              args={[butterflyWingGeoL, butterflyMats[m]!, list.length]}
              raycast={ignore}
              frustumCulled={false}
            />
            <instancedMesh
              ref={(el) => {
                wingRRefs.current[m] = el;
              }}
              args={[butterflyWingGeoR, butterflyMats[m]!, list.length]}
              raycast={ignore}
              frustumCulled={false}
            />
          </group>
        ) : null
      )}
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
      speed: 0.31 + r() * 0.09,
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
      speed: 0.26 + r() * 0.06,
      lateral: (r() - 0.5) * 0.44,
      spin: (r() - 0.5) * 1.4,
    }));
  }, [world.seed]);

  const whiteStreaks = useMemo(
    () => streaks.filter((s) => !s.isInk),
    [streaks]
  );
  const inkStreaks = useMemo(
    () => streaks.filter((s) => s.isInk),
    [streaks]
  );
  const whiteRef = useRef<T.InstancedMesh>(null);
  const inkRef = useRef<T.InstancedMesh>(null);
  const leafRef = useRef<T.InstancedMesh>(null);
  const dummy = useMemo(() => new T.Object3D(), []);
  const ptScratch = useMemo(() => new T.Vector3(), []);
  const tanScratch = useMemo(() => new T.Vector3(), []);

  useFrame(() => {
    if (!curve) return;
    const t = simStateRef.current.elapsed;

    // Linear world units per second, independent of channel length.
    const travel = t / Math.max(.01, curve.getLength());
    for (let pass = 0; pass < 2; pass++) {
      const mesh = pass === 0 ? whiteRef.current : inkRef.current;
      if (!mesh) continue;
      const list = pass === 0 ? whiteStreaks : inkStreaks;
      for (let j = 0; j < list.length; j++) {
        const s = list[j]!;
        const u = ((travel * s.speed + s.offset) % 1 + 1) % 1;
        curve.getPointAt(u, ptScratch);
        curve.getTangentAt(u, tanScratch);
        const perpX = -tanScratch.z;
        const perpZ = tanScratch.x;
        const yaw = Math.atan2(tanScratch.x, tanScratch.z);
        // Taper gently at the upstream spring and accelerate smoothly into the waterfall lip
        const edgeScale = Math.min(1, u * 10) * Math.min(1, (1 - u) * 14);
        dummy.position.set(
          ptScratch.x + perpX * s.lateral,
          ptScratch.y + (s.isInk ? 0.002 : 0.005),
          ptScratch.z + perpZ * s.lateral
        );
        dummy.rotation.set(0, yaw, 0);
        dummy.scale.set(edgeScale, 1, s.lengthScale * (0.8 + edgeScale * 0.45));
        dummy.updateMatrix();
        mesh.setMatrixAt(j, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }

    const leafMesh = leafRef.current;
    if (leafMesh) {
      for (let i = 0; i < leaves.length; i++) {
        const lf = leaves[i]!;
        const u = ((travel * lf.speed + lf.offset) % 1 + 1) % 1;
        curve.getPointAt(u, ptScratch);
        curve.getTangentAt(u, tanScratch);
        const perpX = -tanScratch.z;
        const perpZ = tanScratch.x;
        const sway = Math.sin(t * 1.1 + i * 2.4) * 0.055;
        const edgeScale = Math.min(1, u * 12) * Math.min(1, (1 - u) * 14);
        dummy.position.set(
          ptScratch.x + perpX * (lf.lateral + sway),
          ptScratch.y + 0.01,
          ptScratch.z + perpZ * (lf.lateral + sway)
        );
        dummy.rotation.set(0, t * lf.spin + i * 1.7, 0);
        dummy.scale.setScalar(edgeScale);
        dummy.updateMatrix();
        leafMesh.setMatrixAt(i, dummy.matrix);
      }
      leafMesh.instanceMatrix.needsUpdate = true;
    }
  });

  if (!curve) return null;

  return (
    <group>
      {whiteStreaks.length > 0 ? (
        <instancedMesh
          ref={whiteRef}
          args={[streakGeo, streakMatWhite, whiteStreaks.length]}
          raycast={ignore}
          renderOrder={1}
          frustumCulled={false}
        />
      ) : null}
      {inkStreaks.length > 0 ? (
        <instancedMesh
          ref={inkRef}
          args={[streakGeo, streakMatInk, inkStreaks.length]}
          raycast={ignore}
          renderOrder={1}
          frustumCulled={false}
        />
      ) : null}
      {leaves.length > 0 ? (
        <instancedMesh
          ref={leafRef}
          args={[leafGeo, leafMat, leaves.length]}
          raycast={ignore}
          renderOrder={1}
          frustumCulled={false}
        />
      ) : null}
    </group>
  );
});
