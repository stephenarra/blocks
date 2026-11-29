import {
  createRegistry,
  type DetailScale,
  type SymmetryAxes,
} from "@blocks/core";
import type { EditorUiMode } from "@/stores/editor/types";

export interface EditorProfileDefinition {
  id: EditorUiMode;
  label: string;
  description: string;
  chrome: "toybox" | "studio";
  defaultSymmetry: Partial<SymmetryAxes>;
  defaultDetailScale: DetailScale;
  allowSubGrid: boolean;
  allowLayers: boolean;
  allowAdvancedTools: boolean;
  allowExperimentalTools: boolean;
  showPromptTimer: boolean;
  showChassisQuickStart: boolean;
}

export const BUILTIN_EDITOR_PROFILES: readonly EditorProfileDefinition[] = [
  {
    id: "toybox",
    label: "Toybox",
    description:
      "Kid-friendly, touch-first 3D sandbox with big buttons, stamps, and 1×/½×/¼× detail.",
    chrome: "toybox",
    defaultSymmetry: {},
    defaultDetailScale: 1,
    allowSubGrid: true,
    allowLayers: false,
    allowAdvancedTools: false,
    allowExperimentalTools: false,
    showPromptTimer: false,
    showChassisQuickStart: false,
  },
  {
    id: "studio",
    label: "Studio",
    description:
      "Full-bleed precision workspace with layers, advanced tools, symmetry, and Labs.",
    chrome: "studio",
    defaultSymmetry: {},
    defaultDetailScale: 1,
    allowSubGrid: true,
    allowLayers: true,
    allowAdvancedTools: true,
    allowExperimentalTools: true,
    showPromptTimer: false,
    showChassisQuickStart: false,
  },
];

export const editorProfileRegistry = createRegistry(
  BUILTIN_EDITOR_PROFILES,
  (profile) => profile.id,
  "studio"
);

export const getEditorProfile = (id?: EditorUiMode): EditorProfileDefinition =>
  editorProfileRegistry.get(id);

export const listEditorProfiles = (): EditorProfileDefinition[] =>
  editorProfileRegistry.list();
