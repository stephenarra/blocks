import { useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { Play, Square } from "lucide-react";
import { type Model } from "database";
import { decodeSceneState, getVisibleParts } from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import PlaySimulation from "@/components/editor/PlaySimulation";
import { OrbitControls } from "@react-three/drei";

import { SIZE } from "@/lib/utils";

const ModelCard = ({ model, orbit }: { model: Model; orbit?: boolean }) => {
  const [playing, setPlaying] = useState(false);

  const { state, parts, assemblies } = useMemo(() => {
    const decoded = decodeSceneState(model.data);
    return {
      state: decoded,
      parts: getVisibleParts(decoded),
      assemblies: Object.values(decoded.assemblies),
    };
  }, [model.data]);

  return (
    <div className="relative h-full w-full">
      <Canvas
        shadows
        frameloop={orbit || playing ? "always" : "demand"}
        camera={{ fov: 45, position: [SIZE * 2, SIZE * 1.5, SIZE * 2] }}
      >
        <ambientLight intensity={Math.PI * 0.35} />
        <pointLight
          castShadow
          decay={0}
          intensity={Math.PI * 0.8}
          position={[200, 200, 0]}
        />
        {playing ? (
          <PlaySimulation sceneState={state} />
        ) : (
          <>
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
          </>
        )}
        {!!orbit && (
          <OrbitControls
            makeDefault
            minPolarAngle={0}
            maxPolarAngle={Math.PI / 2.15}
            target={[0, -1, 0]}
            autoRotate={!playing}
            autoRotateSpeed={2}
            enableZoom={true}
            enablePan={false}
          />
        )}
      </Canvas>

      {!!orbit && (
        <button
          type="button"
          onClick={() => setPlaying((p) => !p)}
          className={`absolute bottom-3 right-3 z-10 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold text-white shadow-md transition-all active:scale-95 ${
            playing
              ? "bg-rose-500 hover:bg-rose-600"
              : "bg-emerald-500 hover:bg-emerald-600"
          }`}
        >
          {playing ? (
            <>
              <Square className="h-3.5 w-3.5 fill-current" />
              <span>Stop</span>
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Play</span>
            </>
          )}
        </button>
      )}
    </div>
  );
};

export default ModelCard;
