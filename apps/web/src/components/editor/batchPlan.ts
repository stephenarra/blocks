import {
  DEFAULT_MATERIAL_ID,
  DEFAULT_PART_KIND,
  getRigDefinition,
} from "@blocks/core";

export interface BatchPlanPart {
  kind?: string;
  material?: string;
}

export interface BatchPlanChunk<T extends BatchPlanPart = BatchPlanPart> {
  key: string;
  parts: readonly T[];
}

export interface MaterialBatchPlan {
  /** Chunk where one material covers the most extra shapes. Null when shape splits are not the majority of part draws. */
  chunkKey: string | null;
  /** Instanced draws: one per shape + material inside each chunk. Rigged parts are excluded. */
  shapeDraws: number;
  /** Draws if each chunk used one mesh per material instead of one per shape. */
  materialDraws: number;
  /** Shape draws that exist only because shapes sharing a material are split. */
  shapeSplitDraws: number;
  /** Draws removed by batching the single busiest chunk. */
  prototypeSaves: number;
}

const partMaterial = (part: BatchPlanPart) => part.material ?? DEFAULT_MATERIAL_ID;

/**
 * Counts part draw calls caused by splitting shapes that share a material.
 * The prototype target is the one chunk where that split costs the most calls,
 * and only when those splits are the majority of part draws in the scene.
 */
export const planMaterialBatch = <T extends BatchPlanPart>(
  chunks: readonly BatchPlanChunk<T>[]
): MaterialBatchPlan => {
  let shapeDraws = 0;
  let materialDraws = 0;
  let prototypeSaves = 0;
  let chunkKey: string | null = null;

  for (const chunk of chunks) {
    const shapes = new Set<string>();
    const materials = new Set<string>();
    for (const part of chunk.parts) {
      const kind = part.kind ?? DEFAULT_PART_KIND;
      if (getRigDefinition(kind)) continue;
      const material = partMaterial(part);
      shapes.add(`${kind}:${material}`);
      materials.add(material);
    }
    shapeDraws += shapes.size;
    materialDraws += materials.size;
    const saved = shapes.size - materials.size;
    if (saved > prototypeSaves) {
      prototypeSaves = saved;
      chunkKey = chunk.key;
    }
  }

  const shapeSplitDraws = shapeDraws - materialDraws;
  const shapeSplitsDominate = shapeSplitDraws > materialDraws;
  return {
    chunkKey: shapeSplitsDominate ? chunkKey : null,
    shapeDraws,
    materialDraws,
    shapeSplitDraws,
    prototypeSaves: shapeSplitsDominate ? prototypeSaves : 0,
  };
};
