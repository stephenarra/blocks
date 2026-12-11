import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Play, Square } from "lucide-react";
import { type Model } from "database";
import { decodeSceneState, getVisibleParts } from "@blocks/core";
import { CubesRenderer } from "@/components/editor/Cubes";
import PlaySimulation from "@/components/editor/PlaySimulation";
import { getEnvironmentPreset } from "@/components/editor/environments";
import { OrbitControls } from "@react-three/drei";

import { SIZE } from "@/lib/utils";

/**
 * Renders 1 crisp WebGL frame for a gallery card, snapshots it to a lightweight
 * data URL, and immediately unmounts the <Canvas> so the browser never hits the
 * 8-16 active WebGL context limit on /explore or /dashboard.
 */
const SnapshotCapture = ({
  target,
  onCapture,
}: {
  target?: [number, number, number];
  onCapture: (url: string) => void;
}) => {
  const { gl, scene, camera } = useThree();
  const capturedRef = useRef(false);

  useEffect(() => {
    if (capturedRef.current) return;
    const raf = requestAnimationFrame(() => {
      if (capturedRef.current) return;
      capturedRef.current = true;
      try {
        if (target) {
          camera.lookAt(target[0], target[1], target[2]);
          camera.updateMatrixWorld();
        }
        gl.render(scene, camera);
        const url = gl.domElement.toDataURL("image/webp", 0.82);
        if (url && url.length > 64) {
          onCapture(url);
        }
      } catch {
        // Fallback: keep live demand-rendered canvas if snapshot fails
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [gl, scene, camera, target, onCapture]);

  return null;
};

const ModelCard = ({ model, orbit }: { model: Model; orbit?: boolean }) => {
  const [playing, setPlaying] = useState(false);
  const [inView, setInView] = useState(Boolean(orbit));
  const [snapshotUrl, setSnapshotUrl] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (orbit || inView) return;
    const el = containerRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [orbit, inView]);

  const { state, parts, assemblies } = useMemo(() => {
    if (!inView && !orbit) {
      return { state: null, parts: [], assemblies: [] };
    }
    const decoded = decodeSceneState(model.data);
    return {
      state: decoded,
      parts: getVisibleParts(decoded),
      assemblies: Object.values(decoded.assemblies),
    };
  }, [model.data, inView, orbit]);

  const env = getEnvironmentPreset(state?.environmentId);
  const cameraPosition: [number, number, number] = state?.heroCamera
    ? state.heroCamera.position
    : [SIZE * 2, SIZE * 1.5, SIZE * 2];
  const cameraTarget: [number, number, number] = state?.heroCamera
    ? state.heroCamera.target
    : [0, -1, 0];

  return (
    <div ref={containerRef} className="relative h-full w-full">
      {!orbit && snapshotUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={snapshotUrl}
          alt={model.name}
          className="h-full w-full object-cover"
          loading="lazy"
        />
      ) : inView && state ? (
        <Canvas
          shadows={Boolean(orbit)}
          dpr={orbit ? [1, 2] : [1, 1.5]}
          frameloop={orbit || playing ? "always" : "demand"}
          gl={{
            antialias: true,
            preserveDrawingBuffer: !orbit,
            powerPreference: orbit ? "high-performance" : "low-power",
          }}
          camera={{ fov: 45, position: cameraPosition }}
        >
          <color attach="background" args={[env.background]} />
          <hemisphereLight
            args={[env.hemiSky, env.hemiGround, env.hemiIntensity]}
          />
          <directionalLight
            castShadow={Boolean(orbit)}
            color={env.keyColor}
            intensity={env.keyIntensity}
            position={env.keyPosition}
          />
          <directionalLight
            color={env.rimColor}
            intensity={env.rimIntensity}
            position={[-22, 18, -24]}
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
          {!orbit && (
            <SnapshotCapture target={cameraTarget} onCapture={setSnapshotUrl} />
          )}
          {!!orbit && (
            <OrbitControls
              makeDefault
              minPolarAngle={0}
              maxPolarAngle={Math.PI / 2.15}
              target={cameraTarget}
              autoRotate={!playing}
              autoRotateSpeed={2}
              enableZoom={true}
              enablePan={false}
            />
          )}
        </Canvas>
      ) : (
        <div className="h-full w-full animate-pulse bg-slate-100/70" />
      )}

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
