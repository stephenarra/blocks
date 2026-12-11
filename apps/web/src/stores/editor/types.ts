import {
  DEFAULT_BRUSH_COLOR,
  DEFAULT_LAYER_ID,
  DEFAULT_MATERIAL_ID,
  DEFAULT_PART_KIND,
  DEFAULT_ROTATION,
  DEFAULT_STAMP_ID,
  DRAW_MODE,
  type DetailScale,
  type ExecutionMode,
  type MaterialId,
  type Position,
  type ProportionPresetId,
  type QuarterTurn,
  type Scale3,
  type SymmetryAxes,
  type ToolMode,
} from "@blocks/core";

export type EditorUiMode = "lite" | "studio";
export type CameraViewPreset = "iso" | "front" | "side" | "top";
export type EnvironmentId =
  | "diorama"
  | "harbor"
  | "studio"
  | "toybox"
  | "night";
export type BuildDragStyle = "sculpt" | "brush" | "box";

export interface CameraAction {
  seq: number;
  type: "recenter" | "view" | "orbit_yaw" | "focus" | "capture_cover";
  view?: CameraViewPreset;
  deltaYaw?: number;
  target?: Position;
}

export interface PokePartRequest {
  seq: number;
  partId: string;
}

export interface LocalState {
  color: string;
  material: MaterialId;
  partKind: string;
  partScale: Scale3 | null;
  proportionPresetId: ProportionPresetId | null;
  partRotation: QuarterTurn;
  hoverRotation: QuarterTurn | null;
  hoverCubePosition: Position | null;
  hoverFaceDirection: Position | null;
  detailScale: DetailScale;
  autoOrient: boolean;
  buildDragStyle: BuildDragStyle;
  workplaneY: number;
  showExperimentalTools: boolean;
  showPerfHud: boolean;
  activeStampId: string;
  wireSourcePartId: string | null;
  pokePartRequest: PokePartRequest | null;
  soundEnabled: boolean;
  symmetry: SymmetryAxes;
  position: Position | null;
  activeLayer: string;
  selected: string[];
  selectedAssemblyId: string | null;
  mode: ToolMode;
  uiMode: EditorUiMode;
  executionMode: ExecutionMode;
  playMode: boolean;
  physicsResetSeq: number;
  isPhysicsHost: boolean;
  turntableMode: boolean;
  environment: EnvironmentId;
  cameraAction: CameraAction | null;
}

export interface AwarenessProps {
  name: string;
  color: string;
  mode: ToolMode;
  position: Position;
  partKind?: string;
  partRotation?: QuarterTurn;
  detailScale?: DetailScale;
  activeStampId?: string;
}

export const DEFAULT_LOCAL_STATE: LocalState = {
  color: DEFAULT_BRUSH_COLOR,
  material: DEFAULT_MATERIAL_ID,
  partKind: DEFAULT_PART_KIND,
  partScale: null,
  proportionPresetId: "brick",
  partRotation: [...DEFAULT_ROTATION],
  hoverRotation: null,
  hoverCubePosition: null,
  hoverFaceDirection: null,
  detailScale: 1,
  autoOrient: true,
  buildDragStyle: "sculpt",
  workplaneY: 0,
  showExperimentalTools: false,
  showPerfHud: false,
  activeStampId: DEFAULT_STAMP_ID,
  wireSourcePartId: null,
  pokePartRequest: null,
  soundEnabled: true,
  symmetry: { x: false, y: false, z: false, radial4: false },
  position: null,
  activeLayer: DEFAULT_LAYER_ID,
  selected: [],
  selectedAssemblyId: null,
  mode: DRAW_MODE,
  uiMode: "studio",
  executionMode: "edit",
  playMode: false,
  physicsResetSeq: 0,
  isPhysicsHost: true,
  turntableMode: true,
  environment: "diorama",
  cameraAction: null,
};

export const AWARENESS_PROPS = [
  "color",
  "position",
  "mode",
  "partKind",
  "partRotation",
  "detailScale",
  "activeStampId",
] as const;
