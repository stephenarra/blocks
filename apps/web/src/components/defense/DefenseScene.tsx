import { useMemo, useRef, useState } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import {
  canPlaceDefenseTower,
  DEFENSE_ENEMY_SPECS,
  DEFENSE_GRID_HALF_X,
  DEFENSE_GRID_HALF_Z,
  DEFENSE_PATH_TILES,
  DEFENSE_TOWER_SPECS,
  DEFENSE_WAYPOINTS,
  getTowerEffectiveStats,
  type DefenseBeam,
  type DefenseEnemy,
  type DefenseMatchState,
  type DefenseProjectile,
  type DefenseTower,
  type DefenseTowerKind,
} from "@blocks/core";

interface DefenseSceneProps {
  state: DefenseMatchState;
  selectedKind: DefenseTowerKind;
  selectedTowerId: string | null;
  onPlaceTower: (x: number, z: number) => void;
  onSelectTower: (towerId: string | null) => void;
}

const PortalGate = () => {
  const ringRef = useRef<THREE.Mesh>(null);
  const [sx, sz] = DEFENSE_WAYPOINTS[0]!;

  useFrame((_, delta) => {
    if (ringRef.current) {
      ringRef.current.rotation.z += delta * 2.2;
    }
  });

  return (
    <group position={[sx, 0, sz]}>
      <mesh position={[0, 0.1, 0]} receiveShadow>
        <cylinderGeometry args={[0.7, 0.85, 0.2, 20]} />
        <meshStandardMaterial color="#1E1B4B" metalness={0.5} roughness={0.3} />
      </mesh>
      <mesh ref={ringRef} position={[0, 1.15, 0]}>
        <torusGeometry args={[0.72, 0.12, 12, 24]} />
        <meshStandardMaterial
          color="#C026D3"
          emissive="#A855F7"
          emissiveIntensity={1.6}
        />
      </mesh>
      <mesh position={[0, 1.15, 0]}>
        <sphereGeometry args={[0.38, 16, 16]} />
        <meshStandardMaterial
          color="#F43F5E"
          emissive="#F43F5E"
          emissiveIntensity={1.2}
          transparent
          opacity={0.75}
        />
      </mesh>
    </group>
  );
};

const BaseCore = ({ hp, maxHp }: { hp: number; maxHp: number }) => {
  const crystalRef = useRef<THREE.Mesh>(null);
  const [bx, bz] = DEFENSE_WAYPOINTS[DEFENSE_WAYPOINTS.length - 1]!;
  const ratio = Math.max(0, hp / Math.max(1, maxHp));
  const coreColor =
    ratio > 0.5 ? "#10B981" : ratio > 0.25 ? "#F59E0B" : "#EF4444";

  useFrame((clockState, delta) => {
    if (crystalRef.current) {
      crystalRef.current.rotation.y += delta * 1.4;
      crystalRef.current.position.y =
        1.25 + Math.sin(clockState.clock.elapsedTime * 3) * 0.12;
    }
  });

  return (
    <group position={[bx, 0, bz]}>
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <cylinderGeometry args={[0.75, 0.9, 0.4, 8]} />
        <meshStandardMaterial color="#0F172A" metalness={0.6} roughness={0.25} />
      </mesh>
      <mesh ref={crystalRef} position={[0, 1.25, 0]} castShadow>
        <octahedronGeometry args={[0.58, 0]} />
        <meshStandardMaterial
          color={coreColor}
          emissive={coreColor}
          emissiveIntensity={1.4}
          roughness={0.15}
          metalness={0.2}
        />
      </mesh>
    </group>
  );
};

const RangeRing = ({
  x,
  z,
  radius,
  color,
}: {
  x: number;
  z: number;
  radius: number;
  color: string;
}) => (
  <mesh position={[x, 0.06, z]} rotation={[-Math.PI / 2, 0, 0]}>
    <ringGeometry args={[Math.max(0.1, radius - 0.08), radius, 48]} />
    <meshBasicMaterial color={color} transparent opacity={0.75} />
  </mesh>
);

const TowerMesh = ({
  tower,
  selected,
  onSelect,
}: {
  tower: DefenseTower;
  selected: boolean;
  onSelect: () => void;
}) => {
  const spec = DEFENSE_TOWER_SPECS[tower.kind];
  const stats = getTowerEffectiveStats(tower);

  return (
    <group
      position={[tower.x, 0, tower.z]}
      onClick={(e) => {
        e.stopPropagation();
        onSelect();
      }}
    >
      {/* Armored Pedestal */}
      <mesh position={[0, 0.2, 0]} castShadow receiveShadow>
        <boxGeometry args={[0.84, 0.4, 0.84]} />
        <meshStandardMaterial
          color={selected ? "#334155" : "#1E293B"}
          metalness={0.45}
          roughness={0.35}
        />
      </mesh>

      {/* Level Pips */}
      {Array.from({ length: tower.level }).map((_, idx) => (
        <mesh
          key={idx}
          position={[(idx - (tower.level - 1) / 2) * 0.24, 0.43, 0.36]}
        >
          <boxGeometry args={[0.14, 0.08, 0.08]} />
          <meshStandardMaterial
            color="#FACC15"
            emissive="#FACC15"
            emissiveIntensity={1.2}
          />
        </mesh>
      ))}

      {/* Rotating Turret Head */}
      <group position={[0, 0.65, 0]} rotation={[0, tower.aimYaw, 0]}>
        {tower.kind === "blaster" && (
          <>
            <mesh castShadow>
              <boxGeometry args={[0.52, 0.42, 0.56]} />
              <meshStandardMaterial
                color={spec.color}
                roughness={0.25}
                metalness={0.4}
              />
            </mesh>
            <mesh position={[-0.14, 0.04, 0.42]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 0.46, 10]} />
              <meshStandardMaterial
                color="#E0F2FE"
                emissive="#38BDF8"
                emissiveIntensity={0.8}
              />
            </mesh>
            <mesh position={[0.14, 0.04, 0.42]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.06, 0.06, 0.46, 10]} />
              <meshStandardMaterial
                color="#E0F2FE"
                emissive="#38BDF8"
                emissiveIntensity={0.8}
              />
            </mesh>
          </>
        )}

        {tower.kind === "frost" && (
          <>
            <mesh position={[0, 0.15, 0]} castShadow>
              <octahedronGeometry args={[0.38, 0]} />
              <meshStandardMaterial
                color="#67E8F9"
                emissive="#06B6D4"
                emissiveIntensity={1.1}
                roughness={0.15}
              />
            </mesh>
            <mesh position={[0, -0.05, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.34, 0.05, 8, 16]} />
              <meshStandardMaterial color="#E0F2FE" metalness={0.6} />
            </mesh>
          </>
        )}

        {tower.kind === "cannon" && (
          <>
            <mesh castShadow>
              <cylinderGeometry args={[0.32, 0.38, 0.44, 12]} />
              <meshStandardMaterial
                color={spec.color}
                metalness={0.5}
                roughness={0.35}
              />
            </mesh>
            <mesh
              position={[0, 0.16, 0.34]}
              rotation={[Math.PI / 3, 0, 0]}
              castShadow
            >
              <cylinderGeometry args={[0.14, 0.18, 0.65, 12]} />
              <meshStandardMaterial
                color="#0F172A"
                metalness={0.7}
                roughness={0.25}
              />
            </mesh>
          </>
        )}

        {tower.kind === "tesla" && (
          <>
            <mesh position={[0, 0.15, 0]} castShadow>
              <cylinderGeometry args={[0.1, 0.22, 0.72, 12]} />
              <meshStandardMaterial color="#4C1D95" metalness={0.6} />
            </mesh>
            <mesh position={[0, 0.56, 0]}>
              <sphereGeometry args={[0.22, 16, 16]} />
              <meshStandardMaterial
                color="#E9D5FF"
                emissive="#A855F7"
                emissiveIntensity={1.8}
              />
            </mesh>
          </>
        )}
      </group>

      {selected && (
        <RangeRing x={0} z={0} radius={stats.range} color={spec.color} />
      )}
    </group>
  );
};

const EnemyMesh = ({ enemy }: { enemy: DefenseEnemy }) => {
  const spec = DEFENSE_ENEMY_SPECS[enemy.kind];
  const hpRatio = Math.max(0, Math.min(1, enemy.hp / Math.max(1, enemy.maxHp)));
  const s = spec.scale;
  const bodyColor = enemy.slowTimer > 0 ? "#67E8F9" : spec.color;

  return (
    <group position={[enemy.x, 0, enemy.z]}>
      <mesh position={[0, 0.45 * s, 0]} castShadow>
        <boxGeometry args={[0.68 * s, 0.68 * s, 0.68 * s]} />
        <meshStandardMaterial
          color={bodyColor}
          roughness={0.3}
          metalness={0.25}
        />
      </mesh>
      {/* Glowing Visor */}
      <mesh position={[0, 0.52 * s, 0.35 * s]}>
        <boxGeometry args={[0.42 * s, 0.14 * s, 0.04]} />
        <meshStandardMaterial
          color="#FFFFFF"
          emissive={enemy.kind === "boss" ? "#FACC15" : "#38BDF8"}
          emissiveIntensity={1.6}
        />
      </mesh>

      {/* Floating Health Bar */}
      <group position={[0, 0.95 * s + 0.25, 0]}>
        <mesh position={[0, 0, 0]}>
          <boxGeometry args={[0.8, 0.1, 0.06]} />
          <meshBasicMaterial color="#0F172A" />
        </mesh>
        <mesh position={[-(0.76 * (1 - hpRatio)) / 2, 0, 0.01]}>
          <boxGeometry args={[Math.max(0.02, 0.76 * hpRatio), 0.07, 0.06]} />
          <meshBasicMaterial
            color={hpRatio > 0.5 ? "#22C55E" : hpRatio > 0.25 ? "#F59E0B" : "#EF4444"}
          />
        </mesh>
      </group>
    </group>
  );
};

const ProjectileMesh = ({ proj }: { proj: DefenseProjectile }) => {
  const color = DEFENSE_TOWER_SPECS[proj.kind].color;
  return (
    <mesh position={[proj.x, 0.72, proj.z]}>
      <sphereGeometry
        args={[proj.kind === "cannon" ? 0.22 : 0.13, 10, 10]}
      />
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={2}
      />
    </mesh>
  );
};

const BeamMesh = ({ beam }: { beam: DefenseBeam }) => {
  const color = DEFENSE_TOWER_SPECS[beam.kind].color;
  const dx = beam.toX - beam.fromX;
  const dz = beam.toZ - beam.fromZ;
  const len = Math.hypot(dx, dz);

  // Splash pulse ring (cannon / frost)
  if (len < 0.05) {
    const r = DEFENSE_TOWER_SPECS[beam.kind].splashRadius || 1.5;
    return (
      <mesh
        position={[beam.fromX, 0.12, beam.fromZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[r * 0.4, r, 24]} />
        <meshBasicMaterial color={color} transparent opacity={0.55} />
      </mesh>
    );
  }

  // Chain lightning arc (tesla)
  const midX = (beam.fromX + beam.toX) / 2;
  const midZ = (beam.fromZ + beam.toZ) / 2;
  const angle = Math.atan2(dx, dz);
  return (
    <mesh position={[midX, 0.85, midZ]} rotation={[Math.PI / 2, angle, 0]}>
      <cylinderGeometry args={[0.055, 0.055, len, 6]} />
      <meshBasicMaterial color="#E879F9" />
    </mesh>
  );
};

export const DefenseScene = ({
  state,
  selectedKind,
  selectedTowerId,
  onPlaceTower,
  onSelectTower,
}: DefenseSceneProps) => {
  const [hoverTile, setHoverTile] = useState<[number, number] | null>(null);

  const pathCoords = useMemo(() => {
    const list: Array<[number, number]> = [];
    for (const key of DEFENSE_PATH_TILES) {
      const [xs, zs] = key.split(",");
      list.push([Number(xs), Number(zs)]);
    }
    return list;
  }, []);

  const hoverValid =
    hoverTile !== null && canPlaceDefenseTower(state, hoverTile[0], hoverTile[1]);
  const selectedSpec = DEFENSE_TOWER_SPECS[selectedKind];

  return (
    <Canvas
      shadows
      camera={{ fov: 42, position: [0, 18, 17], near: 0.2, far: 200 }}
      className="h-full w-full touch-none select-none"
      onPointerMissed={() => onSelectTower(null)}
    >
      <color attach="background" args={["#0B1120"]} />
      <fog attach="fog" args={["#0B1120", 30, 65]} />

      <ambientLight intensity={0.6} />
      <directionalLight
        position={[12, 22, 10]}
        intensity={1.35}
        castShadow
        shadow-mapSize-width={1024}
        shadow-mapSize-height={1024}
      />
      <pointLight position={[-8, 4, -5]} color="#C026D3" intensity={8} distance={14} />
      <pointLight position={[8, 4, 5]} color="#10B981" intensity={8} distance={14} />

      {/* Main Tactical Build Plateau */}
      <mesh
        position={[0, -0.25, 0]}
        receiveShadow
        onPointerMove={(e) => {
          e.stopPropagation();
          const gx = Math.round(e.point.x);
          const gz = Math.round(e.point.z);
          if (
            gx >= -DEFENSE_GRID_HALF_X &&
            gx <= DEFENSE_GRID_HALF_X &&
            gz >= -DEFENSE_GRID_HALF_Z &&
            gz <= DEFENSE_GRID_HALF_Z
          ) {
            setHoverTile([gx, gz]);
          } else {
            setHoverTile(null);
          }
        }}
        onPointerOut={() => setHoverTile(null)}
        onClick={(e) => {
          e.stopPropagation();
          const gx = Math.round(e.point.x);
          const gz = Math.round(e.point.z);
          if (canPlaceDefenseTower(state, gx, gz)) {
            onPlaceTower(gx, gz);
          } else {
            onSelectTower(null);
          }
        }}
      >
        <boxGeometry
          args={[DEFENSE_GRID_HALF_X * 2 + 1.4, 0.5, DEFENSE_GRID_HALF_Z * 2 + 1.4]}
        />
        <meshStandardMaterial color="#1E293B" roughness={0.85} />
      </mesh>

      {/* Subtle Tactical Grid Lines */}
      <gridHelper
        args={[
          DEFENSE_GRID_HALF_X * 2 + 2,
          DEFENSE_GRID_HALF_X * 2 + 2,
          "#334155",
          "#1E293B",
        ]}
        position={[0, 0.01, 0]}
      />

      {/* Glowing Enemy Road Tiles */}
      {pathCoords.map(([px, pz]) => (
        <mesh key={`${px},${pz}`} position={[px, 0.02, pz]} receiveShadow>
          <boxGeometry args={[0.96, 0.04, 0.96]} />
          <meshStandardMaterial
            color="#0F172A"
            emissive="#1D4ED8"
            emissiveIntensity={0.28}
            roughness={0.6}
          />
        </mesh>
      ))}

      <PortalGate />
      <BaseCore hp={state.baseHp} maxHp={state.maxBaseHp} />

      {/* Placement Hover Preview & Range Ring */}
      {hoverTile && state.phase === "playing" && (
        <group>
          <mesh position={[hoverTile[0], 0.08, hoverTile[1]]}>
            <boxGeometry args={[0.92, 0.08, 0.92]} />
            <meshBasicMaterial
              color={hoverValid ? "#10B981" : "#F43F5E"}
              transparent
              opacity={0.45}
            />
          </mesh>
          {hoverValid && (
            <RangeRing
              x={hoverTile[0]}
              z={hoverTile[1]}
              radius={selectedSpec.range}
              color={selectedSpec.color}
            />
          )}
        </group>
      )}

      {/* Placed Defense Towers */}
      {Object.values(state.towers).map((tower) => (
        <TowerMesh
          key={tower.id}
          tower={tower}
          selected={tower.id === selectedTowerId}
          onSelect={() =>
            onSelectTower(tower.id === selectedTowerId ? null : tower.id)
          }
        />
      ))}

      {/* Active Wave Enemies */}
      {state.enemies.map((enemy) => (
        <EnemyMesh key={enemy.id} enemy={enemy} />
      ))}

      {/* Flying Projectiles & Beams */}
      {state.projectiles.map((proj) => (
        <ProjectileMesh key={proj.id} proj={proj} />
      ))}
      {state.beams.map((beam) => (
        <BeamMesh key={beam.id} beam={beam} />
      ))}

      <OrbitControls
        makeDefault
        enableDamping
        dampingFactor={0.08}
        minDistance={8}
        maxDistance={32}
        maxPolarAngle={Math.PI / 2.25}
        screenSpacePanning={false}
      />
    </Canvas>
  );
};
