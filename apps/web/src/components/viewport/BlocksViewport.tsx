import React from "react";
import { Canvas, type CanvasProps } from "@react-three/fiber";
import {
  getEnvironmentLightRig,
  type EnvironmentPresetId,
} from "@/components/editor/environments";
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

/** Lite, Shipyard, and Studio share the editor's warm-sun / cool-shadow rig. */
const VISUAL_STYLE_ENVIRONMENT: Record<VisualStyle, EnvironmentPresetId> = {
  studio: "diorama",
  workshop: "diorama",
  space: "harbor",
};

const ViewportLightingRig: React.FC<{ visualStyle: VisualStyle }> = ({
  visualStyle,
}) => {
  const rig = getEnvironmentLightRig(VISUAL_STYLE_ENVIRONMENT[visualStyle]);
  return (
    <>
      <hemisphereLight args={[rig.hemiSky, rig.hemiGround, rig.hemiIntensity]} />
      <directionalLight
        castShadow
        color={rig.keyColor}
        intensity={rig.keyIntensity}
        position={rig.keyPosition}
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0004}
        shadow-camera-near={2}
        shadow-camera-far={120}
        shadow-camera-left={-36}
        shadow-camera-right={36}
        shadow-camera-top={36}
        shadow-camera-bottom={-36}
      />
      <directionalLight
        color={rig.rimColor}
        intensity={rig.rimIntensity}
        position={rig.rimPosition}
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
