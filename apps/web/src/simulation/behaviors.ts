import { createRegistry, DEFAULT_PART_KIND } from "@blocks/core";
import type { PartBehavior } from "./types";

const BUILTIN_BEHAVIORS: readonly PartBehavior[] = [
  {
    kind: DEFAULT_PART_KIND,
  },
];

export const partBehaviorRegistry = createRegistry<PartBehavior>(
  BUILTIN_BEHAVIORS,
  (b) => b.kind,
  DEFAULT_PART_KIND
);

/**
 * Registers a pluggable PartBehavior for Play Mode physics ticks and collisions.
 * Returns an unregister disposer.
 */
export const registerPartBehavior = (behavior: PartBehavior): (() => void) =>
  partBehaviorRegistry.register(behavior);

export const getPartBehavior = (kind?: string): PartBehavior =>
  partBehaviorRegistry.get(kind);
