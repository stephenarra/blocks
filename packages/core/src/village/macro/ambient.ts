/**
 * Dumb, charming micro-layer residents.
 * They read map fields (warmth, traffic, mist) to wander, chat, and warm up.
 * They smoothly slide around building footprints so the layout never traps them.
 * They never block production, cargo, building, or macro evolution.
 */

import { sampleMacroField } from "./fields";
import { macroHash01, type MacroDirective, type MacroVillageState } from "./types";

const BUILDING_CLEARANCE = 0.95;

function pickOpenSpot(
  state: MacroVillageState,
  salt: number,
  nearX?: number,
  nearZ?: number,
  spread = 3.2,
): { x: number; z: number } {
  const size = state.gridSize;
  for (let attempt = 0; attempt < 6; attempt++) {
    const rx =
      nearX !== undefined
        ? nearX + (macroHash01(state.seed, salt + attempt * 13) - 0.5) * spread * 2
        : 2 + macroHash01(state.seed, salt + attempt * 13) * (size - 4);
    const rz =
      nearZ !== undefined
        ? nearZ + (macroHash01(state.seed, salt + attempt * 17 + 5) - 0.5) * spread * 2
        : 2 + macroHash01(state.seed, salt + attempt * 17 + 5) * (size - 4);
    const cx = Math.max(1.5, Math.min(size - 2.5, rx));
    const cz = Math.max(1.5, Math.min(size - 2.5, rz));
    const blocked = state.buildings.some((b) => Math.hypot(b.x - cx, b.z - cz) < BUILDING_CLEARANCE);
    if (!blocked) return { x: cx, z: cz };
  }
  return { x: size / 2, z: size / 2 };
}

export function stepMacroAmbientResidents(state: MacroVillageState, dt: number): void {
  const size = state.gridSize;
  const hearth =
    state.buildings.find((b) => b.kind === "hearth") ??
    state.buildings.find((b) => b.kind === "landmark") ??
    state.buildings[0];
  const hasRecentGhost = state.ghosts.some((g) => g.maxTtlSeconds - g.ttlSeconds < 12);
  const hasRecentSprout = state.buildings.some((b) => !b.pinned && b.ageSeconds < 10);
  const shouldOrbitHearth =
    Boolean(hearth) &&
    (state.activeEvent.kind === "lantern_feast" || hasRecentGhost || hasRecentSprout);

  for (let i = 0; i < state.residents.length; i++) {
    const r = state.residents[i]!;
    r.moodTimerSeconds -= dt;

    // Cozy social choreography: a subset gently orbits the hearth during lantern feast or recent change
    if (shouldOrbitHearth && hearth && i % 3 === 0) {
      const orbitRadius = 1.65 + (i % 2) * 0.45;
      const angle = state.timeSeconds * 0.45 + (i * Math.PI * 2) / Math.max(1, state.residents.length);
      r.targetX = Math.max(1.5, Math.min(size - 2.5, hearth.x + Math.cos(angle) * orbitRadius));
      r.targetZ = Math.max(1.5, Math.min(size - 2.5, hearth.z + Math.sin(angle) * orbitRadius));
      r.mood = state.activeEvent.kind === "lantern_feast" ? "chatting" : "warming";
      r.moodTimerSeconds = Math.max(r.moodTimerSeconds, 0.6);
    }

    const dx = r.targetX - r.x;
    const dz = r.targetZ - r.z;
    const dist = Math.hypot(dx, dz);

    if (dist > 0.25 && r.mood !== "chatting") {
      const step = Math.min(dist, r.speed * dt);
      r.x += (dx / dist) * step;
      r.z += (dz / dist) * step;

      // Gently steer around dense mist if nearby
      const localMist = sampleMacroField(state.fields.mist, size, r.x, r.z);
      if (localMist > 0.5 && r.moodTimerSeconds > 0.5) {
        r.moodTimerSeconds = 0.2;
      }
    }

    // Soft collision / sliding push-out (2 passes) so pushing out of A doesn't jam into B
    let contacts = 0;
    for (let pass = 0; pass < 2; pass++) {
      let passContacts = 0;
      for (const b of state.buildings) {
        const bx = r.x - b.x;
        const bz = r.z - b.z;
        const bd = Math.hypot(bx, bz);
        if (bd < BUILDING_CLEARANCE) {
          passContacts++;
          if (bd > 0.001) {
            const push = BUILDING_CLEARANCE - bd;
            r.x += (bx / bd) * push;
            r.z += (bz / bd) * push;
          } else {
            // Deterministic nudge if sitting exactly on top of a building center
            const angle = macroHash01(state.seed, i * 37 + state.tick) * Math.PI * 2;
            r.x += Math.cos(angle) * BUILDING_CLEARANCE;
            r.z += Math.sin(angle) * BUILDING_CLEARANCE;
          }
          // If target is inside the building too, pick a fresh open destination soon
          if (Math.hypot(r.targetX - b.x, r.targetZ - b.z) < BUILDING_CLEARANCE) {
            r.moodTimerSeconds = Math.min(r.moodTimerSeconds, 0.1);
          }
        }
      }
      if (pass === 1) contacts = passContacts;
    }

    // Track trapped/pinched state so the macro sim can order a building cleared
    if (contacts >= 2) {
      r.stuckSeconds = (r.stuckSeconds ?? 0) + dt;
    } else if (contacts === 1 && dist > 0.25) {
      r.stuckSeconds = (r.stuckSeconds ?? 0) + dt * 0.5;
    } else if (r.stuckSeconds) {
      r.stuckSeconds = Math.max(0, r.stuckSeconds - dt * 2);
    }

    // Clamp softly to island bounds
    r.x = Math.max(1.2, Math.min(size - 2.2, r.x));
    r.z = Math.max(1.2, Math.min(size - 2.2, r.z));

    if (r.moodTimerSeconds <= 0) {
      const salt = state.tick * 13 + i * 97 + Math.floor(state.timeSeconds * 3);
      const roll = macroHash01(state.seed, salt);

      if (state.activeEvent.kind === "trade_boat" && roll < 0.65) {
        const dock = state.buildings.find((b) => b.kind === "dock");
        if (dock) {
          const dest = pickOpenSpot(state, salt + 11, dock.x, dock.z, 2.8);
          r.targetX = dest.x;
          r.targetZ = dest.z;
          r.mood = "exploring";
          r.moodTimerSeconds = 3.5 + macroHash01(state.seed, salt + 12) * 3.0;
          continue;
        }
      }

      if (state.activeEvent.kind === "lantern_feast" && roll < 0.72) {
        const gatherSpots = state.buildings.filter(
          (b) => b.kind === "lantern" || b.kind === "hearth" || b.kind === "landmark",
        );
        const pick =
          gatherSpots[Math.floor(macroHash01(state.seed, salt + 13) * gatherSpots.length)] ??
          state.buildings[0];
        if (pick) {
          const dest = pickOpenSpot(state, salt + 14, pick.x, pick.z, 2.2);
          r.targetX = dest.x;
          r.targetZ = dest.z;
          r.mood = roll < 0.35 ? "chatting" : "warming";
          r.moodTimerSeconds = 3.0 + macroHash01(state.seed, salt + 15) * 3.0;
          continue;
        }
      }

      if (state.activeEvent.kind === "pale_mist" && roll < 0.78) {
        const shelters = state.buildings.filter(
          (b) => b.kind === "hearth" || b.kind === "cottage" || b.kind === "lantern",
        );
        const pick =
          shelters[Math.floor(macroHash01(state.seed, salt + 16) * shelters.length)] ??
          state.buildings[0];
        if (pick) {
          const dest = pickOpenSpot(state, salt + 17, pick.x, pick.z, 2.0);
          r.targetX = dest.x;
          r.targetZ = dest.z;
          r.mood = "warming";
          r.moodTimerSeconds = 3.0 + macroHash01(state.seed, salt + 18) * 3.0;
          continue;
        }
      }

      if (roll < 0.2) {
        r.mood = "chatting";
        r.moodTimerSeconds = 2.0 + macroHash01(state.seed, salt + 1) * 2.5;
      } else if (roll < 0.2 + r.warmthAffinity * 0.45 && state.buildings.length > 0) {
        const warm = state.buildings.filter(
          (b) => b.kind === "hearth" || b.kind === "lantern" || b.kind === "cottage",
        );
        const pick = warm[Math.floor(macroHash01(state.seed, salt + 2) * warm.length)] ?? state.buildings[0]!;
        const dest = pickOpenSpot(state, salt + 3, pick.x, pick.z, 2.6);
        r.targetX = dest.x;
        r.targetZ = dest.z;
        r.mood = "warming";
        r.moodTimerSeconds = 3.5 + macroHash01(state.seed, salt + 5) * 3.5;
      } else {
        const dest = pickOpenSpot(state, salt + 6);
        r.targetX = dest.x;
        r.targetZ = dest.z;
        r.mood = roll > 0.72 ? "exploring" : "wandering";
        r.moodTimerSeconds = 4.0 + macroHash01(state.seed, salt + 8) * 4.5;
      }
    }
  }
}

/**
 * Derive broad, civilization-level directives for the micro character layer.
 * The macro simulation sets the intent; individual villagers decide how to walk,
 * chat, wander, or gather around those targets.
 */
export function computeMacroDirectives(state: MacroVillageState): MacroDirective[] {
  const directives: MacroDirective[] = [];
  const hearth =
    state.buildings.find((b) => b.kind === "hearth") ??
    state.buildings.find((b) => b.kind === "landmark") ??
    state.buildings[0];

  if (state.activeEvent.kind === "trade_boat") {
    const dock = state.buildings.find((b) => b.kind === "dock");
    if (dock) {
      directives.push({
        id: "directive-visit-dock",
        kind: "visit_dock",
        targetX: dock.x,
        targetZ: dock.z,
        radius: 2.8,
        weight: 0.75,
        buildingId: dock.id,
      });
    }
  } else if (state.activeEvent.kind === "lantern_feast" && hearth) {
    directives.push({
      id: "directive-lantern-feast",
      kind: "gather_hearth",
      targetX: hearth.x,
      targetZ: hearth.z,
      radius: 2.4,
      weight: 0.85,
      buildingId: hearth.id,
    });
  } else if (state.activeEvent.kind === "pale_mist" && hearth) {
    directives.push({
      id: "directive-shelter-mist",
      kind: "shelter_mist",
      targetX: hearth.x,
      targetZ: hearth.z,
      radius: 2.2,
      weight: 0.9,
      buildingId: hearth.id,
    });
  }

  // If the macro sim recently queued a clear action, emit a clear_site directive
  if (state.pendingWorldActions) {
    for (const action of state.pendingWorldActions) {
      if (action.kind === "clear") {
        directives.push({
          id: `directive-clear-${action.id}`,
          kind: "clear_site",
          targetX: action.x,
          targetZ: action.z,
          radius: 1.8,
          weight: 1,
          buildingId: action.id,
        });
      }
    }
  }

  if (directives.length === 0) {
    const cx = hearth ? hearth.x : state.gridSize / 2;
    const cz = hearth ? hearth.z : state.gridSize / 2;
    directives.push({
      id: "directive-wander",
      kind: "wander",
      targetX: cx,
      targetZ: cz,
      radius: Math.max(4, state.gridSize * 0.35),
      weight: 0.25,
    });
  }

  return directives;
}
