import { getMaterialDefinition, type Part } from "@blocks/core";

export function getWorkshopPartFinish(material: Part["material"]) {
  const { roughness, metalness } = getMaterialDefinition(material);

  // Broaden highlights so parts read as molded plastic or brushed metal.
  return {
    roughness: Math.max(roughness, material === "metallic" ? 0.65 : 0.78),
    metalness: Math.min(metalness, 0.45),
  };
}
