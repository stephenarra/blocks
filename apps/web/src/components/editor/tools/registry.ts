import {
  Cable,
  Circle,
  Eraser,
  Layers,
  MousePointer2,
  PaintBucket,
  Paintbrush,
  Pencil,
  Stamp,
} from "lucide-react";
import {
  BUCKET_MODE,
  COLOR_MODE,
  DRAW_MODE,
  ERASE_MODE,
  EXTRUDE_MODE,
  SELECT_MODE,
  SPHERE_MODE,
  STAMP_MODE,
  WIRE_MODE,
  type ToolMode,
} from "@blocks/core";
import type { ToolDefinition } from "./types";

export const TOOLS: Record<ToolMode, ToolDefinition> = {
  [SELECT_MODE]: {
    id: SELECT_MODE,
    label: "Select",
    shortcut: "V",
    icon: MousePointer2,
    tier: "core",
    hoverOut: false,
    supportsDrag: true,
    onClick: (actions, hit) => {
      if (hit.assemblyId) {
        actions.selectAssembly(hit.assemblyId);
        return;
      }
      actions.selectCubes(hit.cubeId ? [hit.cubeId] : [], hit.shiftKey);
    },
    onDragEnd: (actions, drag) => {
      actions.onBoxSelect(drag.box, drag.shiftKey);
    },
  },
  [DRAW_MODE]: {
    id: DRAW_MODE,
    label: "Build",
    shortcut: "D",
    icon: Pencil,
    tier: "core",
    hoverOut: true,
    supportsDrag: true,
    supportsStroke: true,
    onClick: (actions, hit) => {
      actions.addCubes([hit.position], hit.autoRotation);
    },
    onDragEnd: (actions, drag) => {
      actions.onBoxSelect(drag.box, drag.shiftKey);
    },
  },
  [ERASE_MODE]: {
    id: ERASE_MODE,
    label: "Erase",
    shortcut: "E",
    icon: Eraser,
    tier: "core",
    hoverOut: false,
    supportsDrag: true,
    supportsStroke: true,
    onClick: (actions, hit) => {
      if (hit.assemblyId) {
        actions.removeAssembly(hit.assemblyId);
        return;
      }
      if (hit.cubeId) {
        actions.removeCubes([hit.cubeId]);
      }
    },
    onDragEnd: (actions, drag) => {
      actions.onBoxSelect(drag.box, drag.shiftKey);
    },
  },
  [COLOR_MODE]: {
    id: COLOR_MODE,
    label: "Paint",
    shortcut: "C",
    icon: Paintbrush,
    tier: "core",
    hoverOut: false,
    supportsDrag: true,
    supportsStroke: true,
    onClick: (actions, hit) => {
      if (hit.assemblyId) {
        actions.paintAssembly(hit.assemblyId);
        return;
      }
      if (hit.cubeId) {
        actions.updateCubesColor([hit.cubeId]);
      }
    },
    onDragEnd: (actions, drag) => {
      actions.onBoxSelect(drag.box, drag.shiftKey);
    },
  },
  [BUCKET_MODE]: {
    id: BUCKET_MODE,
    label: "Bucket Fill",
    shortcut: "B",
    icon: PaintBucket,
    tier: "advanced",
    hoverOut: false,
    supportsDrag: false,
    onClick: (actions, hit) => {
      if (hit.cubePosition) {
        actions.floodFill(hit.cubePosition);
      }
    },
  },
  [EXTRUDE_MODE]: {
    id: EXTRUDE_MODE,
    label: "Extrude Face",
    shortcut: "X",
    icon: Layers,
    tier: "advanced",
    hoverOut: false,
    supportsDrag: false,
    onClick: (actions, hit) => {
      if (hit.cubePosition && hit.faceDirection) {
        actions.extrudeFace(hit.cubePosition, hit.faceDirection);
      }
    },
  },
  [SPHERE_MODE]: {
    id: SPHERE_MODE,
    label: "Sphere",
    shortcut: "O",
    icon: Circle,
    tier: "experimental",
    hoverOut: true,
    supportsDrag: true,
    onClick: (actions, hit) => {
      actions.fillSphere(hit.position, 2);
    },
    onDragEnd: (actions, drag) => {
      const dx = drag.end[0] - drag.start[0];
      const dy = drag.end[1] - drag.start[1];
      const dz = drag.end[2] - drag.start[2];
      const radius = Math.max(1, Math.round(Math.hypot(dx, dy, dz)));
      actions.fillSphere(drag.start, radius, drag.shiftKey);
    },
  },
  [STAMP_MODE]: {
    id: STAMP_MODE,
    label: "Stamp",
    shortcut: "S",
    icon: Stamp,
    tier: "core",
    hoverOut: true,
    supportsDrag: false,
    onClick: (actions, hit) => {
      actions.placeStamp(hit.position);
    },
  },
  [WIRE_MODE]: {
    id: WIRE_MODE,
    label: "Wire",
    shortcut: "W",
    icon: Cable,
    tier: "advanced",
    hoverOut: false,
    supportsDrag: false,
    onClick: (actions, hit) => {
      actions.connectWirePart(hit.cubeId);
    },
  },
};

export const TOOL_LIST: readonly ToolDefinition[] = [
  TOOLS[SELECT_MODE],
  TOOLS[DRAW_MODE],
  TOOLS[COLOR_MODE],
  TOOLS[ERASE_MODE],
  TOOLS[WIRE_MODE],
  TOOLS[STAMP_MODE],
  TOOLS[BUCKET_MODE],
  TOOLS[EXTRUDE_MODE],
  TOOLS[SPHERE_MODE],
];

export const CORE_TOOLS: readonly ToolDefinition[] = TOOL_LIST.filter(
  (tool) => tool.tier === "core"
);

export const ADVANCED_TOOLS: readonly ToolDefinition[] = TOOL_LIST.filter(
  (tool) => tool.tier === "advanced"
);

export const EXPERIMENTAL_TOOLS: readonly ToolDefinition[] = TOOL_LIST.filter(
  (tool) => tool.tier === "experimental"
);

export const getVisibleTools = (
  includeExperimental: boolean
): readonly ToolDefinition[] =>
  includeExperimental
    ? TOOL_LIST
    : TOOL_LIST.filter((tool) => tool.tier !== "experimental");

export const getTool = (mode: ToolMode): ToolDefinition =>
  TOOLS[mode] ?? TOOLS[DRAW_MODE];
