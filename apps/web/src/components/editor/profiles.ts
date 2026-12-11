import {
  dockPolicy,
  getExperienceProfile,
  type DetailScale,
  type ExperienceProfile,
  type SymmetryAxes,
} from "@blocks/core";
import type { EditorUiMode } from "@/stores/editor/types";

export interface EditorProfileDefinition {
  id: EditorUiMode;
  label: string;
  description: string;
  experience: ExperienceProfile;
  chrome: "lite" | "studio";
  defaultSymmetry: Partial<SymmetryAxes>;
  defaultDetailScale: DetailScale;
  allowSubGrid: boolean;
  allowLayers: boolean;
  allowAdvancedTools: boolean;
  allowExperimentalTools: boolean;
  showPromptTimer: boolean;
  showChassisQuickStart: boolean;
}

interface EditorChrome {
  defaultSymmetry: Partial<SymmetryAxes>;
  defaultDetailScale: DetailScale;
  allowAdvancedTools: boolean;
  allowExperimentalTools: boolean;
  showPromptTimer: boolean;
  showChassisQuickStart: boolean;
}

const EDITOR_CHROME: Record<EditorUiMode, EditorChrome> = {
  lite: {
    defaultSymmetry: { x: true },
    defaultDetailScale: 1,
    allowAdvancedTools: false,
    allowExperimentalTools: false,
    showPromptTimer: false,
    showChassisQuickStart: true,
  },
  studio: {
    defaultSymmetry: {},
    defaultDetailScale: 1,
    allowAdvancedTools: true,
    allowExperimentalTools: true,
    showPromptTimer: false,
    showChassisQuickStart: false,
  },
};

const EDITOR_UI_MODES = ["lite", "studio"] as const satisfies readonly EditorUiMode[];

export const getEditorProfile = (id?: EditorUiMode): EditorProfileDefinition => {
  const uiMode: EditorUiMode = id ?? "studio";
  const experience = getExperienceProfile(uiMode);
  const policy = dockPolicy(experience);
  return {
    id: uiMode,
    label: uiMode === "lite" ? "Lite" : experience.label,
    description: experience.summary,
    experience,
    chrome: uiMode,
    allowSubGrid: policy.proportion,
    allowLayers: policy.reveal.layers,
    ...EDITOR_CHROME[uiMode],
  };
};

export const listEditorProfiles = (): EditorProfileDefinition[] =>
  EDITOR_UI_MODES.map((mode) => getEditorProfile(mode));
