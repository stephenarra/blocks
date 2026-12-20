/** The small, dependable shape palette that Studio exposes. */
export const STUDIO_SHAPE_KINDS = [
  "cube",
  "wedge",
  "sphere",
  "cylinder",
  "dome",
  "plate",
] as const;

export type StudioShapeKind = (typeof STUDIO_SHAPE_KINDS)[number];
