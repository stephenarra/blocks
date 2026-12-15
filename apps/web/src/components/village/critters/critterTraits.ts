import type { CritterPersonality, CritterSpecies } from "@blocks/core";
import { seeded, tau } from "../crossing/paint";
import type { CritterRole, CritterTraits } from "./types";

const PERSONALITY_MODIFIERS: Record<
  CritterPersonality,
  { cadence: number; bounce: number; quirkPeriod: number }
> = {
  brisk: { cadence: 1.12, bounce: 1.04, quirkPeriod: 5.2 },
  curious: { cadence: 0.96, bounce: 0.98, quirkPeriod: 3.1 },
  jolly: { cadence: 1.04, bounce: 1.22, quirkPeriod: 4.0 },
  cautious: { cadence: 0.9, bounce: 0.86, quirkPeriod: 3.6 },
};

/**
 * Derive deterministic procedural traits for an individual woodland critter.
 * Guarantees two critters of the same species look, dress, and move distinctly
 * while staying 100% reproducible from (species, traitSeed, personality).
 */
export function resolveCritterTraits(
  species: CritterSpecies,
  traitSeed: number,
  personality: CritterPersonality,
  role?: CritterRole
): CritterTraits {
  const rand = seeded((traitSeed ^ 0x51f15e) >>> 0);
  const mod = PERSONALITY_MODIFIERS[personality];

  const variantIndex = Math.floor(rand() * 3) % 3;
  const heightScale = 0.94 + rand() * 0.13;
  const widthScale = 0.94 + rand() * 0.14;

  // Species-authentic resting ear posture (e.g., rabbits can have one slightly
  // cocked or softly flopped ear for instant Beatrix Potter charm).
  let earRest: [number, number, number, number] = [0, 0, 0, 0];
  if (species === "rabbit") {
    const flopStyle = rand();
    if (flopStyle < 0.3) {
      // One playful slightly flopped ear
      const side = rand() < 0.5 ? 1 : -1;
      earRest =
        side > 0
          ? [-0.14, 0.34, -0.1, 0.28]
          : [-0.34, 0.14, 0.28, -0.1];
    } else if (flopStyle < 0.65) {
      // Alert V-perked ears with subtle tilt
      const skew = (rand() - 0.5) * 0.12;
      earRest = [-0.16 + skew, 0.16 + skew, -0.14, -0.14];
    } else {
      // Gently swept-back listening ears
      earRest = [-0.22, 0.22, -0.32, -0.32];
    }
  } else {
    const perk = (rand() - 0.5) * 0.14;
    earRest = [-0.08 + perk, 0.08 + perk, 0, 0];
  }

  const wearsHat =
    role === "gardener"
      ? true
      : species === "otter"
        ? rand() < 0.32
        : species === "hedgehog"
          ? rand() < 0.24
          : species === "badger"
            ? false
            : rand() < 0.18;

  const carriesSatchel =
    role === "courier" || role === "fisher" || species === "hedgehog"
      ? true
      : rand() < 0.45;

  const wearsNeckerchief =
    species === "badger"
      ? true
      : species === "hedgehog"
        ? false
        : rand() < 0.42;

  return {
    species,
    personality,
    variantIndex,
    heightScale,
    widthScale,
    earRest,
    wearsHat,
    carriesSatchel,
    wearsNeckerchief,
    cadenceScale: mod.cadence * (0.96 + rand() * 0.08),
    bounceScale: mod.bounce * (0.94 + rand() * 0.12),
    phaseOffset: rand() * tau,
    quirkPeriod: mod.quirkPeriod * (0.85 + rand() * 0.35),
  };
}
