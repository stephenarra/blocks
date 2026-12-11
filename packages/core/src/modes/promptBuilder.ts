import { applyCommand } from "../commands";
import type { DecalId } from "../decals";
import type { MaterialId } from "../materials";
import type { QuarterTurn } from "../parts";
import {
  createDefaultSceneState,
  DEFAULT_LAYER_ID,
  type Command,
  type Part,
  type Position,
} from "../schema";
import {
  analyzeShipDiagnostics,
  type ShipDiagnostics,
} from "../sockets";

export type PromptContraptionTheme =
  | "shark"
  | "rocket"
  | "battlebot"
  | "racer"
  | "monster";

export interface PromptContraptionResult {
  title: string;
  summary: string;
  theme: PromptContraptionTheme;
  commands: Command[];
  parts: Record<string, Part>;
  diagnostics: ShipDiagnostics;
}

export interface BuildContraptionFromPromptOptions {
  layer?: string;
}

const COLOR_KEYWORDS: ReadonlyArray<[RegExp, string]> = [
  [/\b(neon\s+blue|cyan|aqua|ice\s+blue)\b/i, "#38BDF8"],
  [/\bblue\b/i, "#2563EB"],
  [/\b(red|crimson|scarlet)\b/i, "#EF4444"],
  [/\b(green|lime|emerald)\b/i, "#22C55E"],
  [/\b(orange|flame|amber)\b/i, "#F97316"],
  [/\b(yellow|gold|golden)\b/i, "#FACC15"],
  [/\b(purple|violet|magenta)\b/i, "#A855F7"],
  [/\b(pink|hot\s+pink)\b/i, "#EC4899"],
  [/\b(white|silver|chrome)\b/i, "#E2E8F0"],
  [/\b(black|stealth|dark)\b/i, "#1E293B"],
];

const extractColorNear = (
  text: string,
  subjectRegex: RegExp,
  fallback: string
): string => {
  const match = text.match(subjectRegex);
  if (match && match.index !== undefined) {
    const start = Math.max(0, match.index - 28);
    const window = text.slice(start, match.index + match[0].length + 12);
    for (const [pattern, hex] of COLOR_KEYWORDS) {
      if (pattern.test(window)) return hex;
    }
  }
  return fallback;
};

const extractPrimaryColor = (text: string, fallback: string): string => {
  for (const [pattern, hex] of COLOR_KEYWORDS) {
    if (pattern.test(text)) return hex;
  }
  return fallback;
};

interface PlannedPart {
  position: Position;
  kind: string;
  color: string;
  material: MaterialId;
  rotation?: QuarterTurn;
  decal?: DecalId;
  props?: Record<string, unknown>;
}

/**
 * Pure Prompt-to-Contraption builder.
 * Maps expressive natural-language prompts (e.g. "shark car with a spinning saw
 * on the front and giant blue boosters") into valid, socket-snapped `@blocks/core`
 * `Command[]` that pass `analyzeShipDiagnostics()`.
 */
export const buildContraptionFromPrompt = (
  rawPrompt: string,
  options: BuildContraptionFromPromptOptions = {}
): PromptContraptionResult => {
  const prompt = rawPrompt.trim();
  const lower = prompt.toLowerCase();
  const layer = options.layer ?? DEFAULT_LAYER_ID;

  const isShark = /\b(shark|jaws|fin|megalodon)\b/.test(lower);
  const isRocket = /\b(rocket|spaceship|starship|jet|shuttle)\b/.test(lower);
  const isMonster = /\b(monster|dragon|bull|dino|beast|horn|fang)\b/.test(lower);
  const isBattleBot = /\b(battle|bot|arena|combat|flipper|saw|drill|tank)\b/.test(lower);
  const isCar = /\b(car|truck|racer|buggy|rover|kart|wheel)\b/.test(lower) || !isRocket;

  const hasSaw = /\b(saw|sawblade|blade|spinner)\b/.test(lower);
  const hasFlipper = /\b(flipper|wedge|scoop|catapult)\b/.test(lower);
  const hasDrill = /\b(drill|auger|bore|cone)\b/.test(lower);
  const hasBlaster = /\b(blaster|laser|cannon|gun)\b/.test(lower);
  const hasGiantBoosters = /\b(giant|mega|xl|huge|big|turbo)\s+(?:\w+\s+)?(booster|boosters|thruster|thrusters|rocket|rockets)\b/.test(lower)
    || /\bbooster_xl\b/.test(lower);
  const hasExhaust = /\b(exhaust|pipe|pipes|hot\s*rod)\b/.test(lower);

  const theme: PromptContraptionTheme = isShark
    ? "shark"
    : isRocket
      ? "rocket"
      : isMonster
        ? "monster"
        : isBattleBot
          ? "battlebot"
          : "racer";

  const bodyColor = isShark
    ? "#475569"
    : isMonster
      ? extractPrimaryColor(lower, "#DC2626")
      : isRocket
        ? extractPrimaryColor(lower, "#E2E8F0")
        : extractPrimaryColor(lower, "#3B82F6");

  const boosterColor = extractColorNear(
    lower,
    /\b(booster|boosters|thruster|thrusters)\b/i,
    hasGiantBoosters ? "#38BDF8" : "#F97316"
  );

  const sideDecal: DecalId | undefined = isShark
    ? "shark_gills"
    : /\bflame/i.test(lower)
      ? "flames"
      : /\bhazard|caution|stripe/i.test(lower)
        ? "hazard_chevron"
        : isRocket
          ? "stars"
          : isBattleBot
            ? "hazard_chevron"
            : "racing_stripe";

  const noseDecal: DecalId | undefined = isShark
    ? "teeth_grille"
    : isMonster
      ? "teeth_grille"
      : undefined;

  const planned: PlannedPart[] = [];

  // 1. Command Core at (0, 1, 0) for cars (so wheels sit cleanly at y = 0) or (0, 0, 0) for rockets
  const deckY = isCar ? 1 : 0;

  planned.push({
    position: [0, deckY, 0],
    kind: "cockpit",
    color: isShark ? "#38BDF8" : bodyColor,
    material: "glossy",
    rotation: [0, 0, 0],
  });

  // 2. Structural spine: nose at (0, deckY, -1) and rear hull at (0, deckY, 1)
  planned.push({
    position: [0, deckY, -1],
    kind: "hull",
    color: bodyColor,
    material: "glossy",
    decal: noseDecal,
  });
  planned.push({
    position: [0, deckY, 1],
    kind: "hull",
    color: bodyColor,
    material: "glossy",
  });

  // 3. Left & right side pods at (±1, deckY, 0) — host decals & boosters
  planned.push({
    position: [-1, deckY, 0],
    kind: "hull",
    color: bodyColor,
    material: "glossy",
    decal: sideDecal,
  });
  planned.push({
    position: [1, deckY, 0],
    kind: "hull",
    color: bodyColor,
    material: "glossy",
    decal: sideDecal,
  });

  // 4. Wheels for ground vehicles (wide diagonal wheel wells at y = 0, x = ±2)
  if (isCar) {
    planned.push(
      { position: [-2, 0, -1], kind: "wheel", color: "#1E293B", material: "matte" },
      { position: [2, 0, -1], kind: "wheel", color: "#1E293B", material: "matte" },
      { position: [-2, 0, 1], kind: "wheel", color: "#1E293B", material: "matte" },
      { position: [2, 0, 1], kind: "wheel", color: "#1E293B", material: "matte" }
    );
    // Attach structural wheel-well hubs at (±1, deckY, -1) and (±1, deckY, 1) so wheels mate cleanly
    planned.push(
      { position: [-1, deckY, -1], kind: "hull", color: bodyColor, material: "glossy" },
      { position: [1, deckY, -1], kind: "hull", color: bodyColor, material: "glossy" },
      { position: [-1, deckY, 1], kind: "hull", color: bodyColor, material: "glossy" },
      { position: [1, deckY, 1], kind: "hull", color: bodyColor, material: "glossy" }
    );
  } else {
    // Rocket wings
    planned.push(
      { position: [-2, deckY, 0], kind: "wing", color: "#F97316", material: "glossy", rotation: [0, 0, 2] },
      { position: [2, deckY, 0], kind: "wing", color: "#F97316", material: "glossy", rotation: [0, 0, 0] }
    );
  }

  // 5. Rear boosters — symmetrical pair with completely clear +Z exhaust lanes
  const boosterKind = hasGiantBoosters ? "booster_xl" : "thruster";
  const boosterProps =
    boosterKind === "booster_xl"
      ? { thrustForce: 34, plumeColor: boosterColor }
      : undefined;

  if (isCar) {
    // Mount symmetrical pair on rear side pods (±1, deckY, 2)
    planned.push(
      {
        position: [-1, deckY, 2],
        kind: boosterKind,
        color: boosterColor,
        material: "metallic",
        rotation: [0, 0, 0],
        props: boosterProps,
      },
      {
        position: [1, deckY, 2],
        kind: boosterKind,
        color: boosterColor,
        material: "metallic",
        rotation: [0, 0, 0],
        props: boosterProps,
      }
    );
  } else {
    planned.push(
      {
        position: [-1, deckY, 1],
        kind: boosterKind,
        color: boosterColor,
        material: "metallic",
        rotation: [0, 0, 0],
        props: boosterProps,
      },
      {
        position: [1, deckY, 1],
        kind: boosterKind,
        color: boosterColor,
        material: "metallic",
        rotation: [0, 0, 0],
        props: boosterProps,
      }
    );
  }

  // 6. Front mechanical weapon / attachment at (0, deckY, -2)
  if (hasSaw) {
    planned.push({
      position: [0, deckY, -2],
      kind: "sawblade",
      color: "#E2E8F0",
      material: "metallic",
      rotation: [0, 0, 0],
    });
  } else if (hasFlipper) {
    planned.push({
      position: [0, deckY, -2],
      kind: "flipper_arm",
      color: "#F97316",
      material: "metallic",
      rotation: [0, 0, 0],
    });
  } else if (hasDrill) {
    planned.push({
      position: [0, deckY, -2],
      kind: "drill_cone",
      color: "#FACC15",
      material: "metallic",
      rotation: [0, 0, 0],
    });
  } else if (hasBlaster) {
    planned.push({
      position: [0, deckY, -2],
      kind: "blaster",
      color: "#FACC15",
      material: "metallic",
      rotation: [0, 0, 0],
    });
  }

  // 7. Expressive creature / character flair
  if (isShark) {
    // Iconic dorsal fin on top of cockpit
    planned.push({
      position: [0, deckY + 1, 0],
      kind: "dorsal_fin",
      color: "#334155",
      material: "glossy",
      rotation: [0, 0, 0],
    });
    // Shark tail fin at rear center (0, deckY, 2)
    planned.push({
      position: [0, deckY, 2],
      kind: "tail_fin",
      color: "#334155",
      material: "glossy",
      rotation: [0, 0, 0],
    });
    // Fierce eyes on top of nose shoulders
    planned.push(
      {
        position: [-1, deckY + 1, -1],
        kind: "eye",
        color: "#F8FAFC",
        material: "glossy",
        rotation: [0, 0, 0],
      },
      {
        position: [1, deckY + 1, -1],
        kind: "eye",
        color: "#F8FAFC",
        material: "glossy",
        rotation: [0, 0, 0],
      }
    );
    // Flanking fangs on front corners
    planned.push(
      {
        position: [-1, deckY, -2],
        kind: "fang",
        color: "#F8FAFC",
        material: "glossy",
        rotation: [0, 0, 0],
      },
      {
        position: [1, deckY, -2],
        kind: "fang",
        color: "#F8FAFC",
        material: "glossy",
        rotation: [0, 0, 0],
      }
    );
  } else if (isMonster) {
    planned.push(
      { position: [-1, deckY + 1, -1], kind: "horn", color: "#F59E0B", material: "matte" },
      { position: [1, deckY + 1, -1], kind: "horn", color: "#F59E0B", material: "matte" },
      { position: [0, deckY + 1, 0], kind: "canopy", color: "#38BDF8", material: "glass" }
    );
  } else {
    planned.push({
      position: [0, deckY + 1, 0],
      kind: "canopy",
      color: "#38BDF8",
      material: "glass",
    });
  }

  if (hasExhaust) {
    planned.push(
      { position: [-1, deckY + 1, 1], kind: "exhaust_pipe", color: "#94A3B8", material: "metallic" },
      { position: [1, deckY + 1, 1], kind: "exhaust_pipe", color: "#94A3B8", material: "metallic" }
    );
  }

  // Convert planned parts into canonical @blocks/core Commands
  const commands: Command[] = planned.map((item) => ({
    type: "add_parts",
    positions: [item.position],
    kind: item.kind,
    color: item.color,
    material: item.material,
    rotation: item.rotation ?? [0, 0, 0],
    layer,
    ...(item.decal ? { decal: item.decal } : {}),
    ...(item.props ? { props: item.props } : {}),
  }));

  const scene = createDefaultSceneState();
  for (const cmd of commands) {
    applyCommand(scene, cmd);
  }

  const diagnostics = analyzeShipDiagnostics(scene.parts, "ports");

  const title = isShark
    ? hasSaw
      ? "Chomper Saw-Shark"
      : "Turbo Shark Racer"
    : isRocket
      ? "Starlight Cruiser"
      : isMonster
        ? "Horned Beast Rig"
        : isBattleBot
          ? "Arena Battle Bot"
          : "Custom Turbo Rig";

  const summary = `Built ${Object.keys(scene.parts).length} socket-snapped parts (${
    hasGiantBoosters ? "giant boosters" : "boosters"
  }${hasSaw ? " + spinning sawblade" : hasFlipper ? " + flipper arm" : hasDrill ? " + drill cone" : ""}).`;

  return {
    title,
    summary,
    theme,
    commands,
    parts: scene.parts,
    diagnostics,
  };
};
