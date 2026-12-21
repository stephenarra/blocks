/** Pure Hero Studio asset ids shared by the renderer and URL-param parsing. */

export type StudioAssetId =
  | "cottage"
  | "rabbit"
  | "badger"
  | "fox"
  | "mouse"
  | "otter";

export const STUDIO_ASSET_IDS: readonly StudioAssetId[] = [
  "cottage",
  "rabbit",
  "badger",
  "fox",
  "mouse",
  "otter",
];

export const DEFAULT_STUDIO_ASSET_ID: StudioAssetId = "cottage";

export interface StudioAssetMetadata {
  id: StudioAssetId;
  label: string;
  kind: "building" | "critter";
}

export const STUDIO_ASSET_METADATA: readonly StudioAssetMetadata[] = [
  { id: "cottage", label: "Hero Cottage", kind: "building" },
  { id: "rabbit", label: "Hero Rabbit", kind: "critter" },
  { id: "badger", label: "Hero Badger", kind: "critter" },
  { id: "fox", label: "Hero Fox", kind: "critter" },
  { id: "mouse", label: "Hero Mouse", kind: "critter" },
  { id: "otter", label: "Hero Otter", kind: "critter" },
];

export function resolveStudioAssetId(id?: string | null): StudioAssetId {
  if (id && (STUDIO_ASSET_IDS as readonly string[]).includes(id)) {
    return id as StudioAssetId;
  }
  return DEFAULT_STUDIO_ASSET_ID;
}
