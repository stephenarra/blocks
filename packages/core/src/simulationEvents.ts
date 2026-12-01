import type { Position, Quaternion } from "./schema";

/** World pose at detachment. Subsequent motion belongs to the simulation snapshot. */
export interface PartDetachedEvent {
  type: "partDetached";
  partId: string;
  cause: "impact" | "damage" | "loss_of_support";
  position: Position;
  quaternion: Quaternion;
}
