import { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { type Model } from "database";
import { decodeSceneState, getVisibleParts } from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import { OrbitControls } from "@react-three/drei";

import { SIZE } from "@/lib/utils";

const ModelCard = ({ model, orbit }: { model: Model; orbit?: boolean }) => {
  const { parts, assemblies } = useMemo(() => {
    const state = decodeSceneState(model.data);
    return {
      parts: getVisibleParts(state),
      assemblies: Object.values(state.assemblies),
    };
  }, [model.data]);

  return (
    <Canvas
      shadows
      frameloop={orbit ? "always" : "demand"}
      camera={{ fov: 45, position: [SIZE * 2, SIZE * 1.5, SIZE * 2] }}
    >
      <ambientLight intensity={Math.PI * 0.3} />
      <pointLight
        castShadow
        decay={0}
        intensity={Math.PI * 0.8}
        position={[200, 200, 0]}
      />
      <CubesRenderer data={parts} />
      {assemblies.map((assembly) => (
        <group
          key={assembly.id}
          position={assembly.transform.position}
          quaternion={assembly.transform.quaternion}
          scale={assembly.transform.scale}
        >
          <CubesRenderer
            data={Object.entries(assembly.parts).map(([id, part]) => ({
              id,
              ...part,
            }))}
          />
        </group>
      ))}
      {!!orbit && (
        <OrbitControls
          makeDefault
          minPolarAngle={0}
          maxPolarAngle={Math.PI / 2.15}
          target={[0, -1, 0]}
          minDistance={10}
          maxDistance={100}
        />
      )}
    </Canvas>
  );
};

export default ModelCard;
