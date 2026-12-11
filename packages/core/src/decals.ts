import { z } from "zod";
import { createRegistry } from "./registry";

export const DECAL_IDS = [
  "shark_gills",
  "teeth_grille",
  "racing_stripe",
  "hazard_chevron",
  "flames",
  "eyes",
  "stars",
] as const;

export const DecalIdSchema = z.enum(DECAL_IDS);
export type DecalId = z.infer<typeof DecalIdSchema>;

export interface DecalDefinition {
  id: DecalId;
  label: string;
  category: "creature" | "vehicle" | "pattern";
  /** Default accent color used when rendering the decal */
  accentColor: string;
  /** Default secondary color (e.g., pupils, trim, stripe border) */
  secondaryColor: string;
  /** Short hint for the UI picker */
  hint: string;
}

export const BUILTIN_DECALS: readonly DecalDefinition[] = [
  {
    id: "shark_gills",
    label: "Shark Gills",
    category: "creature",
    accentColor: "#0F172A",
    secondaryColor: "#38BDF8",
    hint: "Three sleek side gill slits for aquatic & shark builds",
  },
  {
    id: "teeth_grille",
    label: "Teeth Grille",
    category: "creature",
    accentColor: "#F8FAFC",
    secondaryColor: "#0F172A",
    hint: "Fierce chomping shark / monster front bumper grille",
  },
  {
    id: "racing_stripe",
    label: "Racing Stripe",
    category: "vehicle",
    accentColor: "#F8FAFC",
    secondaryColor: "#EF4444",
    hint: "Twin center racing stripes for speedsters",
  },
  {
    id: "hazard_chevron",
    label: "Hazard Stripes",
    category: "pattern",
    accentColor: "#FACC15",
    secondaryColor: "#0F172A",
    hint: "Diagonal yellow/black caution chevrons for battle bots",
  },
  {
    id: "flames",
    label: "Hot Flames",
    category: "vehicle",
    accentColor: "#F97316",
    secondaryColor: "#FACC15",
    hint: "Classic hot-rod flame decals along the sides",
  },
  {
    id: "eyes",
    label: "Cartoon Eyes",
    category: "creature",
    accentColor: "#FFFFFF",
    secondaryColor: "#0F172A",
    hint: "Expressive googly eyes for instant character",
  },
  {
    id: "stars",
    label: "Cosmic Stars",
    category: "pattern",
    accentColor: "#FDE047",
    secondaryColor: "#38BDF8",
    hint: "Sparkling star emblem for rockets and space cruisers",
  },
];

export const decalRegistry = createRegistry<DecalDefinition>(
  BUILTIN_DECALS,
  (def) => def.id,
  "racing_stripe"
);

export const getDecalDefinition = (id?: string): DecalDefinition | null =>
  id && decalRegistry.has(id) ? decalRegistry.get(id) : null;

export const listDecalDefinitions = (
  category?: DecalDefinition["category"]
): DecalDefinition[] =>
  decalRegistry.list(category ? (def) => def.category === category : undefined);

export const isDecalId = (value: unknown): value is DecalId =>
  typeof value === "string" && (DECAL_IDS as readonly string[]).includes(value);
