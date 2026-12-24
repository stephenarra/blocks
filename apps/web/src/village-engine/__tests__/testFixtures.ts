import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { deserializeVillageState } from "../storage";
import type { VillageWorldState } from "../world";

const REPO_ROOT = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../../.."
);

function loadFixtureState(fixtureFile: string): VillageWorldState {
  const fixturePath = path.join(REPO_ROOT, fixtureFile);
  const state = deserializeVillageState(fs.readFileSync(fixturePath, "utf8"));
  if (!state) throw new Error(`village fixture failed to deserialize: ${fixtureFile}`);
  return state;
}

export function desktopFixtureState(): VillageWorldState {
  return loadFixtureState("fixtures/village/cliffside-harbor-seed-42.json");
}
