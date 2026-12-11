import { useCallback, useEffect, useMemo, useRef, type ReactNode } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  VILLAGE_COLOR_SPECS,
  elevationToWorldY,
  getTileAt,
  gridToWorldXZ,
  type SurfaceFinishId,
  type VillageBuilding,
  type VillageBuildingKind,
  type VillageTimeOfDay,
  type VillageWorld,
} from "@blocks/core";
import { applyPartColorJitter } from "@/components/editor/parts/colorJitter";
import { getSurfaceTexture } from "@/components/editor/parts/surfaceTextures";

const COTTAGE_PLINTH = 0.14;
const COTTAGE_FLOOR = 0.48;
const COTTAGE_GABLE_RISE = 0.32;
const COTTAGE_HIP_RISE = 0.3;
const COTTAGE_CONE_HEIGHT = 0.36;

const MARKET_BASE = 0.12;
const MARKET_FLOOR = 0.42;
const MARKET_HIP_RISE = 0.28;

const MILL_CAP = 0.38;

const TOWER_PARAPET = 0.08;
const TOWER_SPIRE = 0.44;
const TOWER_CUPOLA = 0.4;

const AWNING_Y = 0.46;
const AWNING_Z = 0.3;
const AWNING_DEPTH = 0.52;
const AWNING_TILT = 0.4;
const AWNING_WIDTH = 0.88;
const AWNING_STRIPES = 7;
const AWNING_FRONT_Y = AWNING_Y - Math.sin(AWNING_TILT) * AWNING_DEPTH;
const AWNING_FRONT_Z = AWNING_Z + Math.cos(AWNING_TILT) * AWNING_DEPTH;

const POP_STIFFNESS = 72;
const POP_DAMPING = 10;

const HIP_HALF = Math.SQRT1_2;

const STONE = "#d8ccb8";
const COBBLE = "#c9baa6";
const MILL_STONE = "#cfc4b3";
const TOWER_STONE = "#b7b1a6";
const WOOD = "#7a4f33";
const WOOD_PALE = "#e4d2b4";
const BRICK = "#a15a3e";
const CREAM = "#f6f0e4";

const SELECTION_RADIUS: Record<VillageBuildingKind, number> = {
  cottage: 0.5,
  market: 0.58,
  mill: 0.44,
  tower: 0.38,
};

const SHADOW_RADIUS: Record<VillageBuildingKind, number> = {
  cottage: 0.42,
  market: 0.5,
  mill: 0.36,
  tower: 0.3,
};

const ignoreRaycast: THREE.Object3D["raycast"] = () => undefined;

const millBodyHeight = (floors: number): number => 0.58 + 0.36 * floors;

const towerKeepHeight = (floors: number): number => 0.75 + 0.45 * floors;

/** Height of the roof tip above the tile surface. Flow pips sit just above this. */
export const villageBuildingRoofPeak = (building: VillageBuilding): number => {
  switch (building.kind) {
    case "cottage": {
      const roof =
        building.roofStyle === "hip"
          ? COTTAGE_HIP_RISE
          : building.roofStyle === "cone"
          ? COTTAGE_CONE_HEIGHT
          : COTTAGE_GABLE_RISE;
      return COTTAGE_PLINTH + COTTAGE_FLOOR * building.floors + roof;
    }
    case "market":
      return MARKET_BASE + MARKET_FLOOR * building.floors + MARKET_HIP_RISE;
    case "mill":
      return millBodyHeight(building.floors) + MILL_CAP;
    case "tower":
      return (
        towerKeepHeight(building.floors) +
        TOWER_PARAPET +
        (building.floors === 3 ? TOWER_CUPOLA : TOWER_SPIRE)
      );
  }
};

const hipScale = (
  halfX: number,
  rise: number,
  halfZ: number
): [number, number, number] => [halfX / HIP_HALF, rise, halfZ / HIP_HALF];

const createGableGeometry = (): THREE.ExtrudeGeometry => {
  const shape = new THREE.Shape();
  shape.moveTo(-0.42, 0);
  shape.lineTo(0.42, 0);
  shape.lineTo(0, COTTAGE_GABLE_RISE);
  shape.closePath();
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: 0.8,
    bevelEnabled: false,
    curveSegments: 1,
    steps: 1,
  });
  geometry.translate(0, 0, -0.4);
  geometry.computeVertexNormals();
  return geometry;
};

const createHipGeometry = (): THREE.CylinderGeometry => {
  const geometry = new THREE.CylinderGeometry(0.16, 1, 1, 4, 1);
  geometry.rotateY(Math.PI / 4);
  geometry.translate(0, 0.5, 0);
  return geometry;
};

const createArchGeometry = (): THREE.CylinderGeometry => {
  const geometry = new THREE.CylinderGeometry(
    0.085,
    0.085,
    0.05,
    14,
    1,
    false,
    -Math.PI / 2,
    Math.PI
  );
  geometry.rotateX(-Math.PI / 2);
  return geometry;
};

interface VillageKit {
  gable: THREE.ExtrudeGeometry;
  hip: THREE.CylinderGeometry;
  arch: THREE.CylinderGeometry;
  windowFrame: THREE.BoxGeometry;
  windowGlass: THREE.BoxGeometry;
  shutter: THREE.BoxGeometry;
  door: THREE.BoxGeometry;
  doorFrame: THREE.BoxGeometry;
  knob: THREE.SphereGeometry;
  smoke: THREE.SphereGeometry;
  chimney: THREE.BoxGeometry;
  chimneyCap: THREE.BoxGeometry;
  sailSpar: THREE.BoxGeometry;
  sailCloth: THREE.BoxGeometry;
  hub: THREE.SphereGeometry;
  awningStripe: THREE.BoxGeometry;
  post: THREE.CylinderGeometry;
  crate: THREE.BoxGeometry;
  basket: THREE.SphereGeometry;
  lantern: THREE.SphereGeometry;
  lanternCap: THREE.ConeGeometry;
  cord: THREE.CylinderGeometry;
  merlon: THREE.BoxGeometry;
  shadow: THREE.CircleGeometry;
}

const createVillageKit = (): VillageKit => ({
  gable: createGableGeometry(),
  hip: createHipGeometry(),
  arch: createArchGeometry(),
  windowFrame: new THREE.BoxGeometry(0.15, 0.17, 0.016),
  windowGlass: new THREE.BoxGeometry(0.1, 0.12, 0.014),
  shutter: new THREE.BoxGeometry(0.034, 0.16, 0.016),
  door: new THREE.BoxGeometry(0.15, 0.28, 0.04),
  doorFrame: new THREE.BoxGeometry(0.2, 0.32, 0.022),
  knob: new THREE.SphereGeometry(0.016, 8, 8),
  smoke: new THREE.SphereGeometry(0.05, 8, 8),
  chimney: new THREE.BoxGeometry(0.12, 0.32, 0.12),
  chimneyCap: new THREE.BoxGeometry(0.16, 0.05, 0.16),
  sailSpar: new THREE.BoxGeometry(0.032, 0.42, 0.02),
  sailCloth: new THREE.BoxGeometry(0.1, 0.28, 0.012),
  hub: new THREE.SphereGeometry(0.055, 12, 10),
  awningStripe: new THREE.BoxGeometry(1, 0.03, AWNING_DEPTH),
  post: new THREE.CylinderGeometry(0.03, 0.038, 1, 7),
  crate: new THREE.BoxGeometry(0.12, 0.1, 0.1),
  basket: new THREE.SphereGeometry(0.065, 10, 8),
  lantern: new THREE.SphereGeometry(0.045, 12, 10),
  lanternCap: new THREE.ConeGeometry(0.05, 0.055, 8),
  cord: new THREE.CylinderGeometry(0.006, 0.006, 1, 4),
  merlon: new THREE.BoxGeometry(0.12, 0.14, 0.12),
  shadow: new THREE.CircleGeometry(1, 20),
});

const useVillageKit = (): VillageKit => {
  const kit = useMemo(createVillageKit, []);
  useEffect(() => {
    const geometries = Object.values(kit);
    return () => {
      for (const geometry of geometries) geometry.dispose();
    };
  }, [kit]);
  return kit;
};

const useJitterMaterial = (
  hex: string,
  seed: string,
  finish: SurfaceFinishId | null,
  roughness: number
): THREE.MeshStandardMaterial => {
  const material = useMemo(() => {
    const color = applyPartColorJitter(hex, seed);
    const map = finish ? getSurfaceTexture(finish) ?? undefined : undefined;
    return new THREE.MeshStandardMaterial({
      color,
      map,
      roughness,
      metalness: 0.02,
    });
  }, [hex, seed, finish, roughness]);
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const useEmissiveMaterial = (intensity: number): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: "#ffbe5c",
        emissive: "#ffbe5c",
        emissiveIntensity: intensity,
        roughness: 0.28,
        metalness: 0.02,
      }),
    [intensity]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const usePlainMaterial = (
  hex: string,
  roughness: number
): THREE.MeshStandardMaterial => {
  const material = useMemo(
    () =>
      new THREE.MeshStandardMaterial({
        color: hex,
        roughness,
        metalness: 0.02,
      }),
    [hex, roughness]
  );
  useEffect(() => () => material.dispose(), [material]);
  return material;
};

const floorIndexes = (floors: VillageBuilding["floors"]): number[] =>
  [0, 1, 2].slice(0, floors);

function PopY({ children }: { children: ReactNode }) {
  const ref = useRef<THREE.Group>(null);
  const scale = useRef(0.2);
  const velocity = useRef(0);
  const bind = useCallback((node: THREE.Group | null) => {
    ref.current = node;
    if (node) node.scale.y = scale.current;
  }, []);

  useFrame((_, dt) => {
    const group = ref.current;
    if (!group) return;
    if (scale.current === 1 && velocity.current === 0) return;
    const step = Math.min(dt, 0.033);
    velocity.current += (1 - scale.current) * POP_STIFFNESS * step;
    velocity.current *= Math.exp(-POP_DAMPING * step);
    scale.current += velocity.current * step;
    if (
      Math.abs(1 - scale.current) < 0.0015 &&
      Math.abs(velocity.current) < 0.012
    ) {
      scale.current = 1;
      velocity.current = 0;
    }
    group.scale.y = Math.max(0.05, scale.current);
  });

  return <group ref={bind}>{children}</group>;
}

function Window({
  kit,
  position,
  rotation,
  glass,
  wood,
  accent,
  shutters = false,
}: {
  kit: VillageKit;
  position: [number, number, number];
  rotation?: [number, number, number];
  glass: THREE.Material;
  wood: THREE.Material;
  accent: THREE.Material;
  shutters?: boolean;
}) {
  return (
    <group position={position} rotation={rotation}>
      {shutters ? (
        <>
          <mesh
            geometry={kit.shutter}
            material={accent}
            position={[-0.092, 0, 0.006]}
          />
          <mesh
            geometry={kit.shutter}
            material={accent}
            position={[0.092, 0, 0.006]}
          />
        </>
      ) : null}
      <mesh
        geometry={kit.windowFrame}
        material={wood}
        position={[0, 0, -0.006]}
        castShadow
      />
      <mesh
        geometry={kit.windowGlass}
        material={glass}
        position={[0, 0, 0.016]}
      />
    </group>
  );
}

function SmokePuffs({
  kit,
  position,
}: {
  kit: VillageKit;
  position: [number, number, number];
}) {
  const meshes = useRef<Array<THREE.Mesh | null>>([null, null]);

  useFrame(({ clock }) => {
    const time = clock.elapsedTime;
    for (let index = 0; index < 2; index += 1) {
      const mesh = meshes.current[index];
      if (!mesh) continue;
      const cycle = (time * 0.33 + index * 0.5) % 1;
      mesh.position.set(
        position[0] + Math.sin(cycle * Math.PI * 2 + index * 1.7) * 0.045,
        position[1] + cycle * 0.58,
        position[2] + Math.cos(cycle * Math.PI * 2 + index) * 0.03
      );
      mesh.scale.setScalar(0.65 + cycle * 1.15);
      const material = mesh.material;
      if (material instanceof THREE.MeshStandardMaterial) {
        material.opacity = 0.4 * (1 - cycle);
      }
    }
  });

  return (
    <>
      {[0, 1].map((index) => (
        <mesh
          key={index}
          ref={(node) => {
            meshes.current[index] = node;
          }}
          geometry={kit.smoke}
          position={position}
          raycast={ignoreRaycast}
        >
          <meshStandardMaterial
            color="#f3efe6"
            transparent
            opacity={0.28}
            depthWrite={false}
            roughness={1}
          />
        </mesh>
      ))}
    </>
  );
}

function SelectionRing({ color, radius }: { color: string; radius: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const mesh = ref.current;
    if (!mesh) return;
    const pulse = 1 + Math.sin(clock.elapsedTime * 3) * 0.04;
    mesh.scale.setScalar(pulse);
  });
  return (
    <mesh
      ref={ref}
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.03, 0]}
      raycast={ignoreRaycast}
    >
      <torusGeometry args={[radius, 0.016, 8, 32]} />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.65}
        roughness={0.42}
      />
    </mesh>
  );
}

interface CraftProps {
  building: VillageBuilding;
  kit: VillageKit;
  glass: THREE.Material;
  beacon: THREE.Material;
  cream: THREE.Material;
}

function Cottage({ building, kit, glass }: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const wall = useJitterMaterial(spec.wallHex, `${id}:wall`, "plaster", 0.93);
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.78
  );
  const stone = useJitterMaterial(STONE, `${id}:stone`, "stone", 0.9);
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.76);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.68);
  const brick = useJitterMaterial(BRICK, `${id}:brick`, "terracotta", 0.84);
  const wallH = COTTAGE_FLOOR * building.floors;
  const wallTop = COTTAGE_PLINTH + wallH;
  const chimneyY = wallTop - 0.04;

  return (
    <group>
      <mesh
        position={[0, COTTAGE_PLINTH / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.72, COTTAGE_PLINTH, 0.72]} />
      </mesh>
      <mesh
        position={[0, COTTAGE_PLINTH + wallH / 2, 0]}
        material={wall}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.66, wallH, 0.62]} />
      </mesh>
      <mesh position={[0, 0.02, 0.42]} material={stone} receiveShadow>
        <boxGeometry args={[0.24, 0.04, 0.12]} />
      </mesh>
      <group position={[0, COTTAGE_PLINTH + 0.14, 0.33]}>
        <mesh geometry={kit.doorFrame} material={accent} />
        <mesh
          geometry={kit.door}
          material={wood}
          position={[0, -0.01, 0.012]}
          castShadow
        />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.045, -0.02, 0.04]}
        />
        <mesh
          geometry={kit.windowGlass}
          material={glass}
          position={[0, 0.06, 0.034]}
          scale={[0.42, 0.42, 0.5]}
        />
      </group>
      {floorIndexes(building.floors).map((floor) => {
        const y = COTTAGE_PLINTH + floor * COTTAGE_FLOOR + 0.3;
        const frontX = floor === 0 ? [-0.2, 0.2] : [-0.16, 0.16];
        return (
          <group key={floor}>
            {frontX.map((x) => (
              <Window
                key={`front-${x}`}
                kit={kit}
                position={[x, y, 0.31]}
                glass={glass}
                wood={wood}
                accent={accent}
                shutters
              />
            ))}
            <Window
              kit={kit}
              position={[0.33, y, 0.05]}
              rotation={[0, Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[-0.33, y, 0.14]}
              rotation={[0, -Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      {building.roofStyle !== "cone" ? (
        <mesh position={[0, wallTop + 0.012, 0]} material={wood} castShadow>
          <boxGeometry args={[0.76, 0.024, 0.72]} />
        </mesh>
      ) : null}
      {building.roofStyle === "hip" ? (
        <mesh
          geometry={kit.hip}
          material={roof}
          position={[0, wallTop, 0]}
          scale={hipScale(0.44, COTTAGE_HIP_RISE, 0.4)}
          castShadow
        />
      ) : null}
      {building.roofStyle === "cone" ? (
        <mesh
          position={[0, wallTop + COTTAGE_CONE_HEIGHT / 2, 0]}
          material={roof}
          castShadow
        >
          <coneGeometry args={[0.46, COTTAGE_CONE_HEIGHT, 12]} />
        </mesh>
      ) : null}
      {building.roofStyle === "gable" ? (
        <>
          <mesh
            geometry={kit.gable}
            material={roof}
            position={[0, wallTop, 0]}
            castShadow
          />
          <Window
            kit={kit}
            position={[0, wallTop + 0.15, 0.44]}
            glass={glass}
            wood={wood}
            accent={accent}
          />
        </>
      ) : null}
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[
          0,
          wallTop +
            (building.roofStyle === "hip"
              ? COTTAGE_HIP_RISE
              : building.roofStyle === "cone"
              ? COTTAGE_CONE_HEIGHT
              : COTTAGE_GABLE_RISE),
          building.roofStyle === "gable" ? 0.36 : 0,
        ]}
        scale={1.35}
      />
      <mesh
        geometry={kit.chimney}
        material={brick}
        position={[-0.24, chimneyY + 0.16, -0.08]}
        castShadow
      />
      <mesh
        geometry={kit.chimneyCap}
        material={brick}
        position={[-0.24, chimneyY + 0.345, -0.08]}
      />
      <SmokePuffs kit={kit} position={[-0.24, chimneyY + 0.4, -0.08]} />
    </group>
  );
}

function Market({ building, kit, glass, cream }: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const wall = useJitterMaterial(spec.wallHex, `${id}:wall`, "plaster", 0.93);
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.78
  );
  const stripe = useJitterMaterial(spec.roofHex, `${id}:stripe`, null, 0.6);
  const stone = useJitterMaterial(COBBLE, `${id}:stone`, "stone", 0.92);
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.76);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.66);
  const hallH = MARKET_FLOOR * building.floors;
  const wallTop = MARKET_BASE + hallH;
  const stripeW = AWNING_WIDTH / AWNING_STRIPES;

  return (
    <group>
      <mesh
        position={[0, MARKET_BASE / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.82, MARKET_BASE, 0.82]} />
      </mesh>
      <mesh
        position={[0, MARKET_BASE + hallH / 2, 0]}
        material={wall}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.7, hallH, 0.66]} />
      </mesh>
      <mesh position={[0, wallTop + 0.012, 0]} material={wood} castShadow>
        <boxGeometry args={[0.84, 0.024, 0.8]} />
      </mesh>
      <mesh
        geometry={kit.hip}
        material={roof}
        position={[0, wallTop, 0]}
        scale={hipScale(0.5, MARKET_HIP_RISE, 0.48)}
        castShadow
      />
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[0, wallTop + MARKET_HIP_RISE, 0]}
        scale={1.4}
      />
      <group position={[0, AWNING_Y, AWNING_Z]} rotation={[AWNING_TILT, 0, 0]}>
        {Array.from({ length: AWNING_STRIPES }, (_, index) => (
          <mesh
            key={index}
            geometry={kit.awningStripe}
            material={index % 2 === 0 ? stripe : cream}
            position={[
              (index - (AWNING_STRIPES - 1) / 2) * stripeW,
              0,
              AWNING_DEPTH / 2,
            ]}
            scale={[stripeW, 1, 1]}
            castShadow
          />
        ))}
        <mesh position={[0, -0.02, AWNING_DEPTH - 0.03]} material={accent}>
          <boxGeometry args={[AWNING_WIDTH, 0.022, 0.07]} />
        </mesh>
        <mesh
          geometry={kit.cord}
          material={wood}
          position={[0, -0.07, AWNING_DEPTH * 0.58]}
          scale={[1, 0.14, 1]}
        />
        <mesh
          geometry={kit.lantern}
          material={glass}
          position={[0, -0.16, AWNING_DEPTH * 0.58]}
        />
        <mesh
          geometry={kit.lanternCap}
          material={accent}
          position={[0, -0.115, AWNING_DEPTH * 0.58]}
        />
      </group>
      {[-0.36, 0.36].map((x) => (
        <group key={x}>
          <mesh
            geometry={kit.post}
            material={wood}
            position={[x, AWNING_FRONT_Y / 2, AWNING_FRONT_Z - 0.03]}
            scale={[1, AWNING_FRONT_Y, 1]}
            castShadow
          />
          <mesh
            geometry={kit.knob}
            material={accent}
            position={[x, AWNING_FRONT_Y + 0.01, AWNING_FRONT_Z - 0.03]}
            scale={1.15}
          />
        </group>
      ))}
      <mesh
        position={[0, AWNING_FRONT_Y - 0.02, AWNING_FRONT_Z - 0.03]}
        material={wood}
        castShadow
      >
        <boxGeometry args={[0.78, 0.035, 0.04]} />
      </mesh>
      <mesh position={[0, 0.2, 0.48]} material={wood} castShadow receiveShadow>
        <boxGeometry args={[0.62, 0.06, 0.16]} />
      </mesh>
      <mesh position={[0, 0.1, 0.48]} material={wood} castShadow>
        <boxGeometry args={[0.5, 0.14, 0.12]} />
      </mesh>
      <group position={[0, MARKET_BASE + 0.16, 0.35]}>
        <mesh geometry={kit.door} material={wood} scale={[0.9, 0.8, 0.8]} />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.05, -0.02, 0.03]}
        />
      </group>
      {floorIndexes(building.floors).map((floor) => {
        const y = MARKET_BASE + floor * MARKET_FLOOR + 0.26;
        return (
          <group key={floor}>
            {floor > 0
              ? [-0.2, 0.2].map((x) => (
                  <Window
                    key={x}
                    kit={kit}
                    position={[x, y, 0.33]}
                    glass={glass}
                    wood={wood}
                    accent={accent}
                    shutters
                  />
                ))
              : null}
            <Window
              kit={kit}
              position={[0.35, y, 0.04]}
              rotation={[0, Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[-0.35, y, -0.04]}
              rotation={[0, -Math.PI / 2, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      <mesh
        geometry={kit.crate}
        material={wood}
        position={[-0.24, 0.05, 0.58]}
        rotation={[0, 0.4, 0]}
        castShadow
      />
      <mesh
        geometry={kit.crate}
        material={wood}
        position={[-0.08, 0.04, 0.68]}
        rotation={[0, -0.25, 0]}
        scale={0.8}
        castShadow
      />
      <mesh
        geometry={kit.basket}
        material={wood}
        position={[0.28, 0.05, 0.58]}
        scale={[1, 0.72, 1]}
        castShadow
      />
    </group>
  );
}

function Mill({ building, kit, glass }: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const stone = useJitterMaterial(MILL_STONE, `${id}:stone`, "stone", 0.9);
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.76
  );
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.74);
  const sail = useJitterMaterial(WOOD_PALE, `${id}:sail`, "wood", 0.7);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.64);
  const sailsRef = useRef<THREE.Group>(null);
  const towerH = millBodyHeight(building.floors);
  const hubFrac = 0.57;
  const hubY = towerH * hubFrac;
  const sailZ = 0.34 - 0.1 * hubFrac + 0.045;

  useFrame((_, dt) => {
    const sails = sailsRef.current;
    if (!sails) return;
    sails.rotation.z += Math.min(dt, 0.05) * 0.5;
  });

  return (
    <group>
      <mesh
        position={[0, towerH / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <cylinderGeometry args={[0.24, 0.34, towerH, 12]} />
      </mesh>
      <mesh position={[0, towerH + MILL_CAP / 2, 0]} material={roof} castShadow>
        <coneGeometry args={[0.32, MILL_CAP, 12]} />
      </mesh>
      <mesh
        geometry={kit.knob}
        material={accent}
        position={[0, towerH + MILL_CAP, 0]}
        scale={1.2}
      />
      <group position={[0, 0.18, 0.31]}>
        <mesh
          geometry={kit.arch}
          material={accent}
          position={[0, 0.12, -0.012]}
          scale={[1.28, 1.28, 1]}
        />
        <mesh
          geometry={kit.door}
          material={wood}
          position={[0, -0.02, 0.01]}
          castShadow
        />
        <mesh geometry={kit.arch} material={wood} position={[0, 0.12, 0.012]} />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.042, -0.04, 0.04]}
        />
      </group>
      <mesh position={[0, 0.02, 0.4]} material={stone}>
        <boxGeometry args={[0.22, 0.04, 0.1]} />
      </mesh>
      <Window
        kit={kit}
        position={[0.27, towerH * 0.74, 0]}
        rotation={[0, Math.PI / 2, 0]}
        glass={glass}
        wood={wood}
        accent={accent}
      />
      <group ref={sailsRef} position={[0, hubY, sailZ]}>
        <mesh geometry={kit.hub} material={wood} castShadow />
        {[0, 1, 2, 3].map((blade) => (
          <group key={blade} rotation={[0, 0, (blade * Math.PI) / 2]}>
            <mesh
              geometry={kit.sailSpar}
              material={wood}
              position={[0, 0.21, 0]}
              castShadow
            />
            <mesh
              geometry={kit.sailCloth}
              material={sail}
              position={[0.07, 0.22, 0.014]}
              castShadow
            />
          </group>
        ))}
      </group>
    </group>
  );
}

function Tower({ building, kit, glass, beacon }: CraftProps) {
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const id = building.id;
  const stone = useJitterMaterial(TOWER_STONE, `${id}:stone`, "stone", 0.9);
  const roof = useJitterMaterial(
    spec.roofHex,
    `${id}:roof`,
    "terracotta",
    0.74
  );
  const wood = useJitterMaterial(WOOD, `${id}:wood`, "wood", 0.75);
  const accent = useJitterMaterial(spec.accentHex, `${id}:accent`, null, 0.62);
  const keepH = towerKeepHeight(building.floors);
  const crown = keepH + TOWER_PARAPET;
  const cupola = building.floors === 3;

  return (
    <group>
      <mesh
        position={[0, keepH / 2, 0]}
        material={stone}
        castShadow
        receiveShadow
      >
        <boxGeometry args={[0.46, keepH, 0.46]} />
      </mesh>
      {floorIndexes(building.floors).map((floor) => {
        const y = 0.55 + floor * 0.4;
        return (
          <group key={floor}>
            <Window
              kit={kit}
              position={[0, y, 0.23]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
            <Window
              kit={kit}
              position={[0, y, -0.23]}
              rotation={[0, Math.PI, 0]}
              glass={glass}
              wood={wood}
              accent={accent}
            />
          </group>
        );
      })}
      <group position={[0, 0.18, 0.25]}>
        <mesh
          geometry={kit.doorFrame}
          material={accent}
          scale={[0.72, 0.78, 0.8]}
        />
        <mesh
          geometry={kit.door}
          material={wood}
          position={[0, -0.01, 0.012]}
          scale={[0.68, 0.72, 0.7]}
          castShadow
        />
        <mesh
          geometry={kit.knob}
          material={accent}
          position={[0.04, -0.02, 0.03]}
          scale={0.8}
        />
      </group>
      <mesh position={[0, 0.4, 0.24]} material={accent}>
        <boxGeometry args={[0.1, 0.12, 0.02]} />
      </mesh>
      <mesh position={[0, keepH + 0.04, 0]} material={stone} castShadow>
        <boxGeometry args={[0.6, TOWER_PARAPET, 0.6]} />
      </mesh>
      <mesh position={[0, keepH + 0.09, 0]} material={wood} castShadow>
        <boxGeometry args={[0.64, 0.035, 0.64]} />
      </mesh>
      {[
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ].map(([x, z]) => (
        <mesh
          key={`${x}:${z}`}
          geometry={kit.merlon}
          material={stone}
          position={[x * 0.24, keepH + 0.13, z * 0.24]}
          castShadow
        />
      ))}
      {cupola ? (
        <group>
          {[
            [-0.12, -0.12],
            [0.12, -0.12],
            [0.12, 0.12],
            [-0.12, 0.12],
          ].map(([x, z]) => (
            <mesh
              key={`${x}:${z}`}
              geometry={kit.post}
              material={wood}
              position={[x, crown + 0.11, z]}
              scale={[0.7, 0.22, 0.7]}
              castShadow
            />
          ))}
          <mesh position={[0, crown + 0.12, 0]} material={beacon} scale={1.35}>
            <sphereGeometry args={[0.055, 14, 12]} />
          </mesh>
          <mesh
            position={[0, crown + 0.22 + 0.09, 0]}
            material={roof}
            castShadow
          >
            <coneGeometry args={[0.2, 0.18, 10]} />
          </mesh>
        </group>
      ) : (
        <group>
          <mesh
            position={[0, crown + TOWER_SPIRE / 2, 0]}
            material={roof}
            castShadow
          >
            <coneGeometry args={[0.22, TOWER_SPIRE, 10]} />
          </mesh>
          <mesh position={[0, crown + TOWER_SPIRE, 0]} material={beacon}>
            <sphereGeometry args={[0.05, 12, 10]} />
          </mesh>
          <mesh position={[0, crown + TOWER_SPIRE + 0.04, 0]} material={accent}>
            <coneGeometry args={[0.04, 0.05, 8]} />
          </mesh>
        </group>
      )}
    </group>
  );
}

function BuildingAnchor({
  building,
  world,
  selected,
  kit,
  glass,
  beacon,
  cream,
  shadow,
}: {
  building: VillageBuilding;
  world: VillageWorld;
  selected: boolean;
  kit: VillageKit;
  glass: THREE.Material;
  beacon: THREE.Material;
  cream: THREE.Material;
  shadow: THREE.Material;
}) {
  const [x, z] = gridToWorldXZ(
    building.gx,
    building.gz,
    world.width,
    world.height
  );
  const baseY = elevationToWorldY(
    getTileAt(world, building.gx, building.gz).elevation
  );
  const spec = VILLAGE_COLOR_SPECS[building.color];
  const craft: CraftProps = { building, kit, glass, beacon, cream };

  let body: ReactNode = null;
  switch (building.kind) {
    case "cottage":
      body = <Cottage {...craft} />;
      break;
    case "market":
      body = <Market {...craft} />;
      break;
    case "mill":
      body = <Mill {...craft} />;
      break;
    case "tower":
      body = <Tower {...craft} />;
      break;
  }

  return (
    <group name={building.id} position={[x, baseY, z]}>
      <PopY key={building.floors}>
        <group rotation={[0, (building.rotation * Math.PI) / 2, 0]}>
          {body}
        </group>
      </PopY>
      <mesh
        geometry={kit.shadow}
        material={shadow}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.015, 0]}
        scale={SHADOW_RADIUS[building.kind]}
        raycast={ignoreRaycast}
      />
      {selected ? (
        <SelectionRing
          color={spec.accentHex}
          radius={SELECTION_RADIUS[building.kind]}
        />
      ) : null}
    </group>
  );
}

export function VillageBuildings({
  world,
  timeOfDay,
  selectedBuildingId = null,
}: {
  world: VillageWorld;
  timeOfDay: VillageTimeOfDay;
  selectedBuildingId?: string | null;
}) {
  const kit = useVillageKit();
  const glass = useEmissiveMaterial(timeOfDay === "dusk" ? 2.1 : 0.08);
  const beacon = useEmissiveMaterial(timeOfDay === "dusk" ? 2.45 : 0.72);
  const cream = usePlainMaterial(CREAM, 0.68);
  const shadow = useMemo(
    () =>
      new THREE.MeshBasicMaterial({
        color: "#2c261f",
        transparent: true,
        opacity: 0.2,
        depthWrite: false,
      }),
    []
  );
  useEffect(() => () => shadow.dispose(), [shadow]);

  const buildings = useMemo(
    () =>
      Object.values(world.buildings).sort((a, b) => a.id.localeCompare(b.id)),
    [world.buildings]
  );

  return (
    <group name="village-buildings">
      {buildings.map((building) => (
        <BuildingAnchor
          key={building.id}
          building={building}
          world={world}
          selected={building.id === selectedBuildingId}
          kit={kit}
          glass={glass}
          beacon={beacon}
          cream={cream}
          shadow={shadow}
        />
      ))}
    </group>
  );
}
