import React from "react";
import { Canvas, type CanvasProps } from "@react-three/fiber";
import { Starfield } from "@/components/workshop/Starfield";
import type { VisualStyle } from "./partVisuals";

export interface BlocksViewportProps {
  visualStyle?: VisualStyle;
  lighting?: "preset" | "custom";
  camera?: CanvasProps["camera"];
  className?: string;
  style?: React.CSSProperties;
  dpr?: CanvasProps["dpr"];
  gl?: CanvasProps["gl"];
  shadows?: CanvasProps["shadows"];
  background?: string;
  fog?: [color: string, near: number, far: number] | false;
  showStarfield?: boolean;
  starfieldAnchorZ?: number;
  onContextMenu?: React.MouseEventHandler<HTMLDivElement>;
  onPointerMissed?: CanvasProps["onPointerMissed"];
  children?: React.ReactNode;
}

const DEFAULT_BACKGROUNDS: Record<VisualStyle, string> = {
  studio: "#020617",
  workshop: "#EEE6F2",
  space: "#060913",
};

const DEFAULT_FOG_RANGES: Record<VisualStyle, [near: number, far: number]> = {
  studio: [28, 70],
  workshop: [48, 125],
  space: [48, 120],
};

const ViewportLightingRig: React.FC<{ visualStyle: VisualStyle }> = ({
  visualStyle,
}) => {
  if (visualStyle === "workshop") {
    return (
      <>
        <ambientLight intensity={0.56} />
        <hemisphereLight args={["#FFF6E7", "#8E83A4", 0.42]} />
        <directionalLight
          position={[18, 30, 18]}
          intensity={1.2}
          castShadow
          shadow-mapSize-width={1024}
          shadow-mapSize-height={1024}
          shadow-camera-near={2}
          shadow-camera-far={95}
          shadow-camera-left={-35}
          shadow-camera-right={35}
          shadow-camera-top={35}
          shadow-camera-bottom={-35}
        />
      </>
    );
  }

  if (visualStyle === "space") {
    return (
      <>
        <ambientLight intensity={0.5} />
        <directionalLight
          position={[12, 22, 10]}
          intensity={1.35}
          castShadow
          shadow-mapSize={[1024, 1024]}
        />
        <directionalLight
          position={[-10, 6, -12]}
          intensity={0.4}
          color="#38BDF8"
        />
      </>
    );
  }

  // "studio"
  return (
    <>
      <hemisphereLight args={["#BAE6FD", "#0F172A", 1.1]} />
      <directionalLight
        castShadow
        intensity={1.7}
        position={[14, 22, 12]}
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight
        color="#38BDF8"
        intensity={0.6}
        position={[-16, 12, -14]}
      />
    </>
  );
};

export const BlocksViewport: React.FC<BlocksViewportProps> = ({
  visualStyle = "studio",
  lighting = "preset",
  camera,
  className = "h-full w-full touch-none select-none",
  style,
  dpr = [1, 2],
  gl,
  shadows = true,
  background,
  fog,
  showStarfield,
  starfieldAnchorZ = 0,
  onContextMenu = (e) => e.preventDefault(),
  onPointerMissed,
  children,
}) => {
  const resolvedBg = background ?? DEFAULT_BACKGROUNDS[visualStyle];
  const resolvedFog: [string, number, number] | false =
    fog === false
      ? false
      : fog ?? [resolvedBg, ...DEFAULT_FOG_RANGES[visualStyle]];
  const shouldShowStarfield = showStarfield ?? visualStyle === "space";

  return (
    <Canvas
      shadows={shadows}
      dpr={dpr}
      gl={gl}
      className={className}
      style={style}
      camera={camera}
      onContextMenu={onContextMenu}
      onPointerMissed={onPointerMissed}
    >
      <color attach="background" args={[resolvedBg]} />
      {resolvedFog && <fog attach="fog" args={resolvedFog} />}
      {lighting === "preset" && <ViewportLightingRig visualStyle={visualStyle} />}
      {shouldShowStarfield && <Starfield anchorZ={starfieldAnchorZ} />}
      {children}
    </Canvas>
  );
};
