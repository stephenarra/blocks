import {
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
  type ToolMode,
} from "@blocks/core";
import type { ToolDefinition } from "./types";

export const TOOLS: Record<ToolMode, ToolDefinition> = {
  [SELECT_MODE]: {
    id: SELECT_MODE,
    label: "Select",
    shortcut: "V",
    icon: MousePointer2,
    hoverOut: false,
    supportsDrag: true,
    onClick: (actions, hit) => {
      actions.selectCubes(hit.cubeId ? [hit.cubeId] : [], hit.shiftKey);
    },
    onDragEnd: (actions, drag) => {
      actions.onBoxSelect(drag.box, drag.shiftKey);
    },
  },
  [DRAW_MODE]: {
    id: DRAW_MODE,
    label: "Draw",
    shortcut: "D",
    icon: Pencil,
    hoverOut: true,
    supportsDrag: true,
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
    hoverOut: false,
    supportsDrag: true,
    onClick: (actions, hit) => {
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
    label: "Color",
    shortcut: "C",
    icon: Paintbrush,
    hoverOut: false,
    supportsDrag: true,
    onClick: (actions, hit) => {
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
    hoverOut: true,
    supportsDrag: false,
    onClick: (actions, hit) => {
      actions.placeStamp(hit.position);
    },
  },
};

export const TOOL_LIST: readonly ToolDefinition[] = [
  TOOLS[SELECT_MODE],
  TOOLS[DRAW_MODE],
  TOOLS[STAMP_MODE],
  TOOLS[ERASE_MODE],
  TOOLS[COLOR_MODE],
  TOOLS[BUCKET_MODE],
  TOOLS[EXTRUDE_MODE],
  TOOLS[SPHERE_MODE],
];

export const getTool = (mode: ToolMode): ToolDefinition =>
  TOOLS[mode] ?? TOOLS[DRAW_MODE];
