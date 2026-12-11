export type RapierModule = typeof import("@dimforge/rapier3d-compat");

let rapierPromise: Promise<RapierModule> | null = null;

export const loadRapier = async (): Promise<RapierModule> => {
  if (!rapierPromise) {
    rapierPromise = import("@dimforge/rapier3d-compat").then(async (mod) => {
      const rapier = (mod.default ?? mod) as RapierModule;
      await rapier.init();
      return rapier;
    });
  }
  return rapierPromise;
};
