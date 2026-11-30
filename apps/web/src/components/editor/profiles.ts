import {
  createRegistry,
  experienceHasCapability,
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
  /** Backing canonical ExperienceProfile from @blocks/core */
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

const liteExperience = getExperienceProfile("lite");
const studioExperience = getExperienceProfile("studio");

export const BUILTIN_EDITOR_PROFILES: readonly EditorProfileDefinition[] = [
  {
    id: "lite",
    label: "Lite",
    description: liteExperience.summary,
    experience: liteExperience,
    chrome: "lite",
    defaultSymmetry: { x: true },
    defaultDetailScale: 1,
    allowSubGrid: experienceHasCapability(liteExperience, "multi_scale"),
    allowLayers: liteExperience.allowLayers,
    allowAdvancedTools: false,
    allowExperimentalTools: false,
    showPromptTimer: false,
    showChassisQuickStart: true,
  },
  {
    id: "studio",
    label: studioExperience.label,
    description: studioExperience.summary,
    experience: studioExperience,
    chrome: "studio",
    defaultSymmetry: {},
    defaultDetailScale: 1,
    allowSubGrid: experienceHasCapability(studioExperience, "multi_scale"),
    allowLayers: studioExperience.allowLayers,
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
