import { z } from "zod";
import { DecalIdSchema } from "./decals";
import { MaterialIdSchema } from "./materials";
import { QuarterTurnSchema, rotateQuarterTurn, type QuarterTurn } from "./parts";

export const StampPartSchema = z.object({
  offset: z.tuple([z.number(), z.number(), z.number()]),
  color: z.string().optional(),
  kind: z.string().optional(),
  rotation: QuarterTurnSchema.optional(),
  scale: z
    .tuple([
      z.number().positive(),
      z.number().positive(),
      z.number().positive(),
    ])
    .optional(),
  material: MaterialIdSchema.optional(),
  label: z.string().optional(),
  studs: z.boolean().optional(),
  decal: DecalIdSchema.optional(),
  props: z.record(z.string(), z.unknown()).optional(),
  /** If true, inherits the user's currently selected color */
  useActiveColor: z.boolean().optional(),
});
export type StampPart = z.infer<typeof StampPartSchema>;

/**
 * Rotates a stamp's local offsets and part rotations around the Y axis by `quarterTurns` (0..3).
 */
export const rotateStampParts = (
  parts: readonly StampPart[],
  quarterTurns = 0
): StampPart[] => {
  const steps = ((Math.round(quarterTurns) % 4) + 4) % 4;
  if (steps === 0) return parts.map((p) => ({ ...p }));

  return parts.map((part) => {
    let [x, y, z] = part.offset;
    for (let i = 0; i < steps; i++) {
      // +90° around Y: (x, y, z) -> (z, y, -x)
      const nx = z;
      const nz = -x;
      x = nx;
      z = nz;
    }
    const nextRotation: QuarterTurn = rotateQuarterTurn(
      part.rotation,
      "y",
      steps
    );
    const nextScale =
      part.scale && steps % 2 === 1
        ? ([part.scale[2], part.scale[1], part.scale[0]] as [
            number,
            number,
            number,
          ])
        : part.scale
          ? ([...part.scale] as [number, number, number])
          : undefined;
    return {
      ...part,
      offset: [x === 0 ? 0 : x, y === 0 ? 0 : y, z === 0 ? 0 : z],
      rotation: nextRotation,
      ...(nextScale ? { scale: nextScale } : {}),
    };
  });
};
