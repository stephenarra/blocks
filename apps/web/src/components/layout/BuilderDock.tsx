"use client";

import {
  getPaletteFamily,
  type MaterialId,
  type PaletteFamily,
} from "@blocks/core";
import { FloatingDock } from "./FloatingDock";

const toy = getPaletteFamily("toy");
const plaster = getPaletteFamily("plaster");
const harbor = getPaletteFamily("harbor");
const night = getPaletteFamily("night");

const hex = (family: PaletteFamily, name: string): string => {
  const match = family.swatches.find((swatch) => swatch.name === name);
  if (!match) {
    throw new Error(`Missing ${family.id} swatch: ${name}`);
  }
  return match.hex;
};

export const CURATED_PART_STYLE: Record<
  string,
  { color: string; material: MaterialId }
> = {
  pressure_plate: { color: hex(night, "Magenta Glow"), material: "emissive" },
  switch: { color: hex(night, "Cyan Glow"), material: "glossy" },
  clock: { color: hex(toy, "Sky Slate"), material: "glossy" },
  and_gate: { color: hex(harbor, "Sea Glass"), material: "glossy" },
  or_gate: { color: hex(toy, "Sage Green"), material: "glossy" },
  not_gate: { color: hex(toy, "Honey"), material: "glossy" },
  xor_gate: { color: hex(harbor, "Deep Slate"), material: "glossy" },
  delay: { color: hex(harbor, "Sea Glass"), material: "glossy" },
  lamp: { color: hex(night, "Amber Glow"), material: "emissive" },
  wheel: { color: hex(toy, "Charcoal"), material: "matte" },
  piston: { color: hex(plaster, "Terracotta Roof"), material: "metallic" },
  motor: { color: hex(toy, "Warm Ochre"), material: "metallic" },
  launcher: { color: hex(plaster, "Sunbaked Clay"), material: "metallic" },
  spawner: { color: hex(toy, "Honey"), material: "metallic" },
  bumper: { color: hex(toy, "Coral Red"), material: "emissive" },
  patrol_bot: { color: hex(toy, "Sage Green"), material: "glossy" },
  turret: { color: hex(harbor, "Sea Glass"), material: "metallic" },
  thruster: { color: hex(toy, "Coral Red"), material: "metallic" },
  chute: { color: hex(harbor, "Limestone"), material: "glossy" },
  sphere: { color: hex(plaster, "Terracotta Roof"), material: "glossy" },
};

interface BuilderDockProps {
  onOpenStudio: () => void;
  hasActiveAdvancedSettings: boolean;
}

export const BuilderDock = ({
  onOpenStudio,
  hasActiveAdvancedSettings,
}: BuilderDockProps) => (
  <FloatingDock
    testId="builder-dock"
    onOpenStudio={onOpenStudio}
    hasActiveAdvancedSettings={hasActiveAdvancedSettings}
    partStyles={CURATED_PART_STYLE}
  />
);
