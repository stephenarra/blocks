/** Yields so the browser can paint and run CSS animations between heavy chunks. */
export function yieldToMain(): Promise<void> {
  return new Promise((resolve) => {
    requestAnimationFrame(() => resolve());
  });
}