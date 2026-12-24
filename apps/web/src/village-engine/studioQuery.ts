/**
 * Live-safe URL query detection for `/village`.
 *
 * This module intentionally has no Studio imports so the live village shell can
 * decide whether `?studio=` was requested without loading `studio.ts`,
 * `studioParams.ts`, `studioAssets.ts`, or the workshop UI. Once Studio mode is
 * requested, the shell dynamically imports the Studio modules and parses the
 * full capture contract.
 */

export interface StudioQueryRequest {
  /** True when a non-empty `studio` query parameter is present. */
  requested: boolean;
  /** Raw location search string, or "" when unavailable. */
  search: string;
}

export function readStudioQueryRequest(search: string): StudioQueryRequest {
  const rawStudio = new URLSearchParams(search).get("studio");
  return {
    requested: rawStudio !== null && rawStudio.length > 0,
    search,
  };
}

export function readStudioSearchFromLocation(): string {
  return typeof window === "undefined" ? "" : window.location.search;
}
