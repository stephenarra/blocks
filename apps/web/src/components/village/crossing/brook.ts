/** Shared arch profile for the bridge mesh and walking surface. */
export const riverY = -0.32;
export const halfSpan = 1.55;
export function deck(x: number) {
  return Math.abs(x) >= halfSpan
    ? 0
    : 0.55 * Math.cos((Math.PI * x) / (2 * halfSpan));
}
