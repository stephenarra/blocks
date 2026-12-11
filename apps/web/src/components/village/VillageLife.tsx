import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  type MutableRefObject,
} from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  VILLAGE_COLOR_SPECS,
  VILLAGE_COLORS,
  deriveVillageFeatures,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  isInVillageBounds,
  parseTileKey,
  tileKey,
  type VillageBuilding,
  type VillageColorId,
  type VillageSimState,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";
import { villageBuildingRoofPeak } from "@/components/village/VillageBuildings";

const FLOWER_COLORS = ["#f2d16b", "#e88c8c", "#9bbce0", "#f7f3e8"] as const;
const CREAM = "#f6f0e4";
const HEAD = "#f4e2cc";

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const hash32 = (input: string): number => {
  let hash = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
};

const unit = (value: number): number => (value >>> 0) / 4294967296;

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

const linearToOklab = (
  r: number,
  g: number,
  b: number
): [number, number, number] => {
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

const oklabToLinear = (
  L: number,
  a: number,
  b: number
): [number, number, number] => {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;
  const l = l_ * l_ * l_;
  const m = m_ * m_ * m_;
  const s = s_ * s_ * s_;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
};

/** Oklab mix between the two forest greens, plus a little lightness wobble. */
const forestGreen = (seed: string): THREE.Color => {
  const dark = new THREE.Color("#4e7848");
  const light = new THREE.Color("#6c9457");
  const from = linearToOklab(dark.r, dark.g, dark.b);
  const to = linearToOklab(light.r, light.g, light.b);
  const mix = unit(hash32(`${seed}:mix`));
  const jitter = (unit(hash32(`${seed}:j`)) * 2 - 1) * 0.018;
  const [r, g, b] = oklabToLinear(
    clamp01(from[0] + (to[0] - from[0]) * mix + jitter),
    from[1] + (to[1] - from[1]) * mix,
    from[2] + (to[2] - from[2]) * mix
  );
  return new THREE.Color().setRGB(clamp01(r), clamp01(g), clamp01(b));
};

interface LifeKit {
  trunk: THREE.CylinderGeometry;
  cone: THREE.ConeGeometry;
  sphere: THREE.SphereGeometry;
  stem: THREE.CylinderGeometry;
  blossom: THREE.SphereGeometry;
  shadow: THREE.CircleGeometry;
  leg: THREE.CylinderGeometry;
  cloak: THREE.CapsuleGeometry;
  head: THREE.SphereGeometry;
  eye: THREE.SphereGeometry;
  pip: THREE.SphereGeometry;
  pipRing: THREE.TorusGeometry;
  halo: THREE.RingGeometry;
  lantern: THREE.SphereGeometry;
}

const createLifeKit = (): LifeKit => {
  const trunk = new THREE.CylinderGeometry(0.04, 0.055, 1, 6);
  trunk.translate(0, 0.5, 0);
  const cone = new THREE.ConeGeometry(1, 1, 8);
  cone.translate(0, 0.5, 0);
  const stem = new THREE.CylinderGeometry(0.006, 0.008, 1, 5);
  stem.translate(0, 0.5, 0);
  return {
    trunk,
    cone,
    sphere: new THREE.SphereGeometry(1, 12, 10),
    stem,
    blossom: new THREE.SphereGeometry(0.02, 8, 6),
    shadow: new THREE.CircleGeometry(1, 16),
    leg: new THREE.CylinderGeometry(0.015, 0.018, 0.1, 6),
    cloak: new THREE.CapsuleGeometry(0.056, 0.08, 3, 8),
    head: new THREE.SphereGeometry(0.042, 12, 10),
    eye: new THREE.SphereGeometry(0.007, 6, 6),
    pip: new THREE.SphereGeometry(0.036, 12, 10),
    pipRing: new THREE.TorusGeometry(0.052, 0.011, 8, 18),
    halo: new THREE.RingGeometry(0.26, 0.42, 28),
    lantern: new THREE.SphereGeometry(0.02, 8, 8),
  };
};

const useLifeKit = (): LifeKit => {
  const kit = useMemo(createLifeKit, []);
  useEffect(() => {
    const geometries = Object.values(kit);
    return () => {
      for (const geometry of geometries) geometry.dispose();
    };
  }, [kit]);
  return kit;
};

const useStandardMaterial = (
  color: string,
  roughness: number,
  options?: {
    map?: THREE.Texture | null;
    emissive?: string;
    emissiveIntensity?: number;
  }
): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color,
        roughness,
        metalness: 0.02,
        map: options?.map ?? undefined,
        emissive: options?.emissive ?? "#000000",
        emissiveIntensity: options?.emissiveIntensity ?? 0,
      }),
    [
      color,
      roughness,
      options?.map,
      options?.emissive,
      options?.emissiveIntensity,
    ]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

interface TreePlacement {
  id: string;
  x: number;
  y: number;
  z: number;
  kind: "pine" | "broadleaf";
  scale: number;
  phase: number;
  yaw: number;
}

interface FlowerPlacement {
  id: string;
  x: number;
  y: number;
  z: number;
  height: number;
  colorIndex: number;
  phase: number;
}

const collectNature = (
  world: VillageWorld
): { trees: TreePlacement[]; flowers: FlowerPlacement[] } => {
  const trees: TreePlacement[] = [];
  const flowers: FlowerPlacement[] = [];
  for (const [key, tile] of Object.entries(world.tiles)) {
    if (tile.foliage === "none" || tile.terrain === "water") continue;
    const coord = parseTileKey(key);
    if (!coord) continue;
    if (!isInVillageBounds(coord.gx, coord.gz, world.width, world.height)) {
      continue;
    }
    const [wx, wz] = gridToWorldXZ(
      coord.gx,
      coord.gz,
      world.width,
      world.height
    );
    const y = elevationToWorldY(tile.elevation);
    if (tile.foliage === "trees") {
      const grove = hash32(`grove:${coord.gx}:${coord.gz}`);
      const count = 2 + (grove % 2);
      const base = unit(grove) * Math.PI * 2;
      for (let i = 0; i < count; i += 1) {
        const h = hash32(`tree:${coord.gx}:${coord.gz}:${i}`);
        const angle = base + (i / count) * Math.PI * 2 + (unit(h) - 0.5) * 0.55;
        const radius =
          0.12 + unit(hash32(`tree-r:${coord.gx}:${coord.gz}:${i}`)) * 0.2;
        trees.push({
          id: `tree:${coord.gx},${coord.gz}:${i}`,
          x: wx + Math.cos(angle) * radius,
          y,
          z: wz + Math.sin(angle) * radius,
          kind: unit(h) > 0.48 ? "pine" : "broadleaf",
          scale:
            0.86 + unit(hash32(`tree-s:${coord.gx}:${coord.gz}:${i}`)) * 0.38,
          phase: unit(h) * Math.PI * 2,
          yaw:
            unit(hash32(`tree-y:${coord.gx}:${coord.gz}:${i}`)) * Math.PI * 2,
        });
      }
    } else {
      for (let i = 0; i < 6; i += 1) {
        const h = hash32(`flower:${coord.gx}:${coord.gz}:${i}`);
        const angle = (i / 6) * Math.PI * 2 + (unit(h) - 0.5) * 0.4;
        const radius = i === 0 ? 0.03 : 0.08 + unit(h) * 0.16;
        flowers.push({
          id: `flower:${coord.gx},${coord.gz}:${i}`,
          x: wx + Math.cos(angle) * radius,
          y,
          z: wz + Math.sin(angle) * radius,
          height:
            0.055 +
            unit(hash32(`flower-h:${coord.gx}:${coord.gz}:${i}`)) * 0.06,
          colorIndex:
            (hash32(`flower-c:${coord.gx}:${coord.gz}:${i}`) + i) %
            FLOWER_COLORS.length,
          phase: unit(h) * Math.PI * 2,
        });
      }
    }
  }
  trees.sort((a, b) => a.id.localeCompare(b.id));
  flowers.sort((a, b) => a.id.localeCompare(b.id));
  return { trees, flowers };
};

const useCanopyMaterial = (seed: string): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: forestGreen(seed),
        roughness: 0.92,
        metalness: 0,
      }),
    [seed]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const Tree = memo(function Tree({
  tree,
  kit,
  trunk,
  register,
}: {
  tree: TreePlacement;
  kit: LifeKit;
  trunk: THREE.Material;
  register: (id: string, node: THREE.Group | null) => void;
}) {
  const leafA = useCanopyMaterial(`${tree.id}:a`);
  const leafB = useCanopyMaterial(`${tree.id}:b`);
  return (
    <group
      position={[tree.x, tree.y, tree.z]}
      rotation={[0, tree.yaw, 0]}
      scale={tree.scale}
    >
      <group
        ref={(node) => {
          register(tree.id, node);
        }}
      >
        <mesh
          geometry={kit.trunk}
          material={trunk}
          scale={[1, tree.kind === "pine" ? 0.3 : 0.22, 1]}
          castShadow
        />
        {tree.kind === "pine" ? (
          <>
            <mesh
              geometry={kit.cone}
              material={leafA}
              position={[0, 0.22, 0]}
              scale={[0.22, 0.28, 0.22]}
              castShadow
            />
            <mesh
              geometry={kit.cone}
              material={leafB}
              position={[0, 0.38, 0]}
              scale={[0.17, 0.24, 0.17]}
              castShadow
            />
            <mesh
              geometry={kit.cone}
              material={leafA}
              position={[0, 0.52, 0]}
              scale={[0.11, 0.2, 0.11]}
              castShadow
            />
          </>
        ) : (
          <>
            <mesh
              geometry={kit.sphere}
              material={leafA}
              position={[0, 0.34, 0]}
              scale={0.16}
              castShadow
            />
            <mesh
              geometry={kit.sphere}
              material={leafB}
              position={[0.09, 0.4, 0.02]}
              scale={0.12}
              castShadow
            />
            <mesh
              geometry={kit.sphere}
              material={leafA}
              position={[-0.02, 0.38, -0.08]}
              scale={0.13}
              castShadow
            />
          </>
        )}
      </group>
    </group>
  );
});

const Flower = memo(function Flower({
  flower,
  kit,
  stem,
  blossom,
  register,
}: {
  flower: FlowerPlacement;
  kit: LifeKit;
  stem: THREE.Material;
  blossom: THREE.Material;
  register: (id: string, node: THREE.Group | null) => void;
}) {
  return (
    <group position={[flower.x, flower.y, flower.z]}>
      <group
        ref={(node) => {
          register(flower.id, node);
        }}
      >
        <mesh
          geometry={kit.stem}
          material={stem}
          scale={[1, flower.height, 1]}
        />
        <mesh
          geometry={kit.blossom}
          material={blossom}
          position={[0, flower.height, 0]}
        />
      </group>
    </group>
  );
});

interface VillagerPose {
  root: THREE.Group;
  body: THREE.Group;
}

function Villager({
  agent,
  kit,
  legs,
  head,
  eyes,
  shadow,
  lantern,
  showLantern,
  register,
}: {
  agent: VillageSimState["agents"][number];
  kit: LifeKit;
  legs: THREE.Material;
  head: THREE.Material;
  eyes: THREE.Material;
  shadow: THREE.Material;
  lantern: THREE.Material;
  showLantern: boolean;
  register: (id: string, pose: VillagerPose | null) => void;
}) {
  const rootRef = useRef<THREE.Group>(null);
  const bodyRef = useRef<THREE.Group>(null);
  const cloak = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: applyPartColorJitter(
          VILLAGE_COLOR_SPECS[agent.color].villagerHex,
          agent.id
        ),
        roughness: 0.8,
      }),
    [agent.color, agent.id]
  );
  useEffect(() => () => cloak.dispose(), [cloak]);
  useLayoutEffect(() => {
    const root = rootRef.current;
    const body = bodyRef.current;
    if (!root || !body) return;
    register(agent.id, { root, body });
    return () => register(agent.id, null);
  }, [agent.id, register]);
  const bob = Math.abs(Math.sin(agent.bobPhase)) * 0.07;

  return (
    <group
      ref={rootRef}
      position={[agent.worldX, agent.worldY, agent.worldZ]}
      rotation={[0, agent.heading, 0]}
    >
      <mesh
        geometry={kit.shadow}
        material={shadow}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.012, 0]}
        scale={0.1}
        raycast={ignoreRaycast}
      />
      <group ref={bodyRef} position={[0, bob, 0]}>
        <mesh geometry={kit.leg} material={legs} position={[-0.028, 0.05, 0]} />
        <mesh geometry={kit.leg} material={legs} position={[0.028, 0.05, 0]} />
        <mesh
          geometry={kit.cloak}
          material={cloak}
          position={[0, 0.15, 0]}
          castShadow
        />
        <mesh
          geometry={kit.head}
          material={cloak}
          position={[0, 0.275, -0.01]}
          scale={[1.05, 0.62, 0.92]}
        />
        <mesh geometry={kit.head} material={head} position={[0, 0.25, 0.012]} />
        <mesh
          geometry={kit.eye}
          material={eyes}
          position={[-0.016, 0.256, 0.048]}
        />
        <mesh
          geometry={kit.eye}
          material={eyes}
          position={[0.016, 0.256, 0.048]}
        />
        {showLantern ? (
          <mesh
            geometry={kit.lantern}
            material={lantern}
            position={[0.062, 0.12, 0.02]}
          />
        ) : null}
      </group>
    </group>
  );
}

function DemandPips({
  building,
  world,
  pins,
  color,
  kit,
  pipMaterial,
  ringMaterial,
}: {
  building: VillageBuilding;
  world: VillageWorld;
  pins: number;
  color: VillageColorId;
  kit: LifeKit;
  pipMaterial: THREE.Material;
  ringMaterial: THREE.Material;
}) {
  const count = Math.min(6, Math.max(1, Math.floor(pins)));
  const nodes = useRef<Array<THREE.Group | null>>([]);
  const [x, z] = gridToWorldXZ(
    building.gx,
    building.gz,
    world.width,
    world.height
  );
  const baseY =
    elevationToWorldY(getTileAt(world, building.gx, building.gz).elevation) +
    villageBuildingRoofPeak(building) +
    0.22;

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    for (let index = 0; index < count; index += 1) {
      const node = nodes.current[index];
      if (!node) continue;
      const t = count <= 1 ? 0 : index / (count - 1) - 0.5;
      node.position.y =
        baseY +
        Math.cos(t * 2.2) * 0.045 +
        Math.sin(time * 2.3 + index * 0.55) * 0.032;
    }
  });

  return (
    <group position={[x, 0, z]} raycast={ignoreRaycast}>
      {Array.from({ length: count }, (_, index) => {
        const t = count <= 1 ? 0 : index / (count - 1) - 0.5;
        const span = Math.min(0.78, 0.13 * count);
        return (
          <group
            key={`${color}:${index}`}
            ref={(node) => {
              nodes.current[index] = node;
            }}
            position={[t * span, baseY + Math.cos(t * 2.2) * 0.045, 0]}
          >
            <mesh geometry={kit.pip} material={pipMaterial} />
            <mesh
              geometry={kit.pipRing}
              material={ringMaterial}
              rotation={[Math.PI / 2, 0, 0]}
            />
          </group>
        );
      })}
    </group>
  );
}

function BottleneckHalo({
  gx,
  gz,
  y,
  geometry,
}: {
  gx: number;
  gz: number;
  y: number;
  geometry: THREE.BufferGeometry;
}) {
  const mesh = useRef<THREE.Mesh>(null);
  const material = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#ffbe5c",
        transparent: true,
        opacity: 0.45,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    []
  );
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ clock }) => {
    const pulse =
      0.5 + 0.5 * Math.sin(clock.elapsedTime * 2.8 + gx * 0.65 + gz * 0.4);
    if (mesh.current) mesh.current.scale.setScalar(0.9 + pulse * 0.22);
    material.opacity = 0.26 + pulse * 0.42;
  });

  return (
    <mesh
      ref={mesh}
      geometry={geometry}
      material={material}
      position={[0, y, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      raycast={ignoreRaycast}
    />
  );
}

export function VillageLife({
  world,
  simState,
  timeOfDay,
  simStateRef,
}: {
  world: VillageWorld;
  simState: VillageSimState;
  timeOfDay: VillageTimeOfDay;
  /** When set, villagers sample this every frame instead of waiting for React. */
  simStateRef?: MutableRefObject<VillageSimState>;
}) {
  const kit = useLifeKit();
  const swayNodes = useRef(new Map<string, THREE.Group>());
  const villagerNodes = useRef(new Map<string, VillagerPose>());
  const heldSim = useRef(simState);
  heldSim.current = simState;
  const register = useCallback((id: string, node: THREE.Group | null) => {
    if (node) swayNodes.current.set(id, node);
    else swayNodes.current.delete(id);
  }, []);
  const registerVillager = useCallback(
    (id: string, pose: VillagerPose | null) => {
      if (pose) villagerNodes.current.set(id, pose);
      else villagerNodes.current.delete(id);
    },
    []
  );

  const nature = useMemo(() => collectNature(world), [world]);

  const trunk = useStandardMaterial("#8d5e3c", 0.84, {
    map: getSurfaceTexture("wood"),
  });
  const stem = useStandardMaterial("#6d8b52", 0.8);
  const head = useStandardMaterial(HEAD, 0.7);
  const eyes = useStandardMaterial("#3b2c28", 0.6);
  const legs = useStandardMaterial("#8a5a3c", 0.8, {
    map: getSurfaceTexture("wood"),
  });
  const shadow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#2a241c",
        transparent: true,
        opacity: 0.22,
        depthWrite: false,
      }),
    []
  );
  useEffect(() => () => shadow.dispose(), [shadow]);
  const lantern = useStandardMaterial("#ffbe5c", 0.28, {
    emissive: "#ffbe5c",
    emissiveIntensity: timeOfDay === "dusk" ? 1.8 : 0.08,
  });
  const creamRing = useStandardMaterial(CREAM, 0.55);
  const pipMaterials = useMemo(() => {
    const materials = {} as Record<VillageColorId, THREE.MeshStandardMaterial>;
    for (const color of VILLAGE_COLORS) {
      const hex = VILLAGE_COLOR_SPECS[color].roofHex;
      materials[color] = new THREE.MeshStandardMaterial({
        color: hex,
        roughness: 0.42,
        metalness: 0.04,
        emissive: hex,
        emissiveIntensity: 0.2,
      });
    }
    return materials;
  }, []);
  useEffect(() => {
    const materials = Object.values(pipMaterials);
    return () => {
      for (const material of materials) material.dispose();
    };
  }, [pipMaterials]);

  const blossomMaterials = useMemo(
    () =>
      FLOWER_COLORS.map(
        (hex) =>
          new THREE.MeshStandardMaterial({
            color: hex,
            roughness: 0.62,
          })
      ),
    []
  );
  useEffect(() => {
    return () => {
      for (const material of blossomMaterials) material.dispose();
    };
  }, [blossomMaterials]);

  const bridges = useMemo(() => {
    const decks = new Map<string, number>();
    for (const bridge of deriveVillageFeatures(world).bridges) {
      decks.set(tileKey(bridge.gx, bridge.gz), bridge.deckY);
    }
    return decks;
  }, [world]);

  const destinations = useMemo(
    () =>
      Object.values(world.buildings)
        .filter(
          (building) => building.kind === "market" || building.kind === "mill"
        )
        .sort((a, b) => a.id.localeCompare(b.id)),
    [world.buildings]
  );

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    for (const tree of nature.trees) {
      const node = swayNodes.current.get(tree.id);
      if (!node) continue;
      node.rotation.z = Math.sin(time * 1.15 + tree.phase) * 0.05;
      node.rotation.x = Math.cos(time * 0.88 + tree.phase) * 0.032;
    }
    for (const flower of nature.flowers) {
      const node = swayNodes.current.get(flower.id);
      if (!node) continue;
      node.rotation.z = Math.sin(time * 1.45 + flower.phase) * 0.14;
    }
    const agents = (simStateRef ?? heldSim).current.agents;
    for (const agent of agents) {
      const pose = villagerNodes.current.get(agent.id);
      if (!pose) continue;
      pose.root.position.set(agent.worldX, agent.worldY, agent.worldZ);
      pose.root.rotation.y = agent.heading;
      pose.body.position.y = Math.abs(Math.sin(agent.bobPhase)) * 0.07;
    }
  });

  const showFlow = world.mode === "flow";

  return (
    <group name="village-life" raycast={ignoreRaycast}>
      {nature.trees.map((tree) => (
        <Tree
          key={tree.id}
          tree={tree}
          kit={kit}
          trunk={trunk}
          register={register}
        />
      ))}
      {nature.flowers.map((flower) => (
        <Flower
          key={flower.id}
          flower={flower}
          kit={kit}
          stem={stem}
          blossom={blossomMaterials[flower.colorIndex] ?? blossomMaterials[0]!}
          register={register}
        />
      ))}
      {simState.agents.map((agent) => (
        <Villager
          key={agent.id}
          agent={agent}
          kit={kit}
          legs={legs}
          head={head}
          eyes={eyes}
          shadow={shadow}
          lantern={lantern}
          showLantern={timeOfDay === "dusk"}
          register={registerVillager}
        />
      ))}
      {showFlow
        ? destinations.map((building) => {
            const demand = simState.demands[building.id];
            if (!demand || demand.pins <= 0) return null;
            return (
              <DemandPips
                key={building.id}
                building={building}
                world={world}
                pins={demand.pins}
                color={demand.color}
                kit={kit}
                pipMaterial={pipMaterials[demand.color]}
                ringMaterial={creamRing}
              />
            );
          })
        : null}
      {showFlow
        ? simState.bottlenecks.map((bottleneck) => {
            const [x, z] = gridToWorldXZ(
              bottleneck.gx,
              bottleneck.gz,
              world.width,
              world.height
            );
            const tile = getTileAt(world, bottleneck.gx, bottleneck.gz);
            const deck = bridges.get(tileKey(bottleneck.gx, bottleneck.gz));
            // Path pads top out 0.056 above the tile; bridge crowns peak at deckY + 0.14.
            const y =
              deck !== undefined
                ? deck + 0.16
                : elevationToWorldY(tile.elevation) + 0.072;
            return (
              <group
                key={`${bottleneck.gx},${bottleneck.gz}`}
                position={[x, 0, z]}
              >
                <BottleneckHalo
                  gx={bottleneck.gx}
                  gz={bottleneck.gz}
                  y={y}
                  geometry={kit.halo}
                />
              </group>
            );
          })
        : null}
    </group>
  );
}
