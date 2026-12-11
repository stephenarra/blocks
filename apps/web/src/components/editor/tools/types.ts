import type * as THREE from "three";
import type { LucideIcon } from "lucide-react";
import type { Position, QuarterTurn, ToolMode } from "@blocks/core";
import type { EditorActions } from "@/stores/editor/store";

export interface ToolHit {
  /** Target grid position (adjacent cell when hoverOut=true, hit cube cell when hoverOut=false) */
  position: Position;
  /** Hit cube id if the raycast hit an existing cube */
  cubeId?: string;
  /** Hit assembly id if the raycast hit an assembly group */
  assemblyId?: string;
  /** Hit cube grid position if the raycast hit an existing cube */
  cubePosition?: Position;
  /** Outward face normal direction if the raycast hit a cube face */
  faceDirection?: Position | null;
  /** Optional magnetic auto-oriented rotation computed from the hit surface normal */
  autoRotation?: QuarterTurn;
  shiftKey: boolean;
}

export interface ToolDragPayload {
  start: Position;
  end: Position;
  box: THREE.Box3;
  shiftKey: boolean;
}

export type ToolTier = "core" | "advanced" | "experimental";

export interface ToolDefinition {
  id: ToolMode;
  label: string;
  shortcut: string;
  icon: LucideIcon;
  tier: ToolTier;
  /** If true, hover cursor snaps to the adjacent cell outside the hit cube face */
  hoverOut: boolean;
  /** Whether dragging draws a selection/build box */
  supportsDrag: boolean;
  /** Whether dragging supports continuous plane-locked 3D brush strokes */
  supportsStroke?: boolean;
  onClick: (actions: EditorActions, hit: ToolHit) => void;
  onDragEnd?: (actions: EditorActions, drag: ToolDragPayload) => void;
}
