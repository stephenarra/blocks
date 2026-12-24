/**
 * Pure camera-focus, HUD-safe framing and viewport-budget helpers for the live
 * `/village` scene. Zero Three.js or React imports so they can be tested and
 * shared with the shell UI and scene controller.
 */

export type VillageCameraFocus = "overview";

export interface VillageCameraFocusOption {
  readonly id: VillageCameraFocus;
  readonly label: string;
  readonly hint: string;
  readonly ariaLabel: string;
}

export const VILLAGE_CAMERA_FOCUS_LIST: readonly VillageCameraFocusOption[] = [
  {
    id: "overview",
    label: "Overview",
    hint: "Frame the whole island between the HUD bars",
    ariaLabel: "Focus camera: Overview",
  },
];

export function isVillageCameraFocus(value: unknown): value is VillageCameraFocus {
  return VILLAGE_CAMERA_FOCUS_LIST.some((option) => option.id === value);
}

export interface VillageViewport {
  width: number;
  height: number;
}

export interface VillageViewInsets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

export interface VillageCameraPreset {
  focus: VillageCameraFocus;
  targetX: number;
  targetZ: number;
  yaw: number;
  pitch: number;
  distance: number;
}

export interface VillageCameraFocusSpec {
  targetX: number;
  targetZ: number;
  yaw: number;
  pitch: number;
  /** World-space width the focus frame must keep visible. */
  spanWidth: number;
  /** World-space height/depth the focus frame must keep visible. */
  spanHeight: number;
}

export const VILLAGE_COMPACT_BREAKPOINT = 720;
export const VILLAGE_HUD_TOP_BAND = 118;
export const VILLAGE_HUD_BOTTOM_BAND_COMPACT = 132;
export const VILLAGE_HUD_BOTTOM_BAND_DESKTOP = 136;
export const DEFAULT_CAMERA_FOV_DEGREES = 38;
const MOBILE_PIXEL_BUDGET = 1_200_000;
const DESKTOP_PIXEL_BUDGET = 4_000_000;
const MOBILE_PIXEL_RATIO_CAP = 1.5;
const DESKTOP_PIXEL_RATIO_CAP = 2;

export function isCompactVillageViewport(width: number): boolean {
  return Number.isFinite(width) && width > 0 && width <= VILLAGE_COMPACT_BREAKPOINT;
}

/** HUD reserved bands (CSS pixels) that the camera content must stay clear of. */
export function resolveVillageViewInsets(
  width: number,
  height: number
): VillageViewInsets {
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1280;
  if (isCompactVillageViewport(safeWidth)) {
    // Phone: almanac plus the time/view stack at the top, and the hint, tool
    // tray and dock strip at the bottom. Band heights follow the measured HUD
    // stack so the island stays clear at 360, 375 and 390 wide phones.
    return {
      top: VILLAGE_HUD_TOP_BAND,
      bottom: VILLAGE_HUD_BOTTOM_BAND_COMPACT,
      left: 8,
      right: 8,
    };
  }
  return {
    top: VILLAGE_HUD_TOP_BAND,
    bottom: VILLAGE_HUD_BOTTOM_BAND_DESKTOP,
    left: 8,
    right: 8,
  };
}

/**
 * Vertical pixel shift for `camera.setViewOffset` so the scene optical center
 * lands in the middle of the clear area between the HUD bands.
 */
export function resolveViewOffsetY(insets: VillageViewInsets): number {
  return (insets.bottom - insets.top) / 2;
}

/**
 * Mobile-friendly pixel-ratio cap: high-DPI phones render at 1.5x instead of
 * 2x-3x and every viewport stays under a fixed pixel budget.
 */
export function resolveVillagePixelRatio(
  devicePixelRatio: number,
  width: number,
  height: number,
  compact: boolean = isCompactVillageViewport(width)
): number {
  const dpr =
    Number.isFinite(devicePixelRatio) && devicePixelRatio > 0
      ? devicePixelRatio
      : 1;
  const safeWidth = Number.isFinite(width) && width > 0 ? width : 1;
  const safeHeight = Number.isFinite(height) && height > 0 ? height : 1;
  const budget = compact ? MOBILE_PIXEL_BUDGET : DESKTOP_PIXEL_BUDGET;
  const cap = compact ? MOBILE_PIXEL_RATIO_CAP : DESKTOP_PIXEL_RATIO_CAP;
  const budgetRatio = Math.sqrt(budget / (safeWidth * safeHeight));
  const capped = Math.min(dpr, cap, budgetRatio);
  // Never upscale above the device ratio; keep at least 1x when the device
  // reports a normal >= 1 ratio.
  return dpr < 1 ? dpr : Math.max(1, capped);
}

/** Largest distance that keeps both spans inside the clear viewport area. */
export function computeFocusFitDistance(
  spanWidth: number,
  spanHeight: number,
  viewport: VillageViewport,
  insets: VillageViewInsets,
  fovDegrees: number = DEFAULT_CAMERA_FOV_DEGREES
): number {
  const width = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1;
  const height =
    Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 1;
  const usableWidth = Math.max(1, width - insets.left - insets.right);
  const usableHeight = Math.max(1, height - insets.top - insets.bottom);
  const tanHalf = Math.tan((fovDegrees * Math.PI) / 360);
  const visibleWidthPerUnit =
    2 * tanHalf * (width / height) * (usableWidth / width);
  const visibleHeightPerUnit = 2 * tanHalf * (usableHeight / height);
  const distanceForWidth = Math.max(0, spanWidth) / Math.max(visibleWidthPerUnit, 1e-4);
  const distanceForHeight =
    Math.max(0, spanHeight) / Math.max(visibleHeightPerUnit, 1e-4);
  return Math.max(distanceForWidth, distanceForHeight);
}

export function resolveCameraFocusSpec(
  _focus: VillageCameraFocus = "overview"
): VillageCameraFocusSpec {
  return {
    targetX: 0,
    targetZ: 0.4,
    yaw: 0.62,
    pitch: 0.65,
    spanWidth: 19.6,
    spanHeight: 11.8,
  };
}

export function resolveCameraFocusPreset(
  focus: VillageCameraFocus,
  viewport: VillageViewport,
  insets: VillageViewInsets = resolveVillageViewInsets(
    viewport.width,
    viewport.height
  ),
  fovDegrees: number = DEFAULT_CAMERA_FOV_DEGREES
): VillageCameraPreset {
  const spec = resolveCameraFocusSpec(focus);
  const width = Number.isFinite(viewport.width) && viewport.width > 0 ? viewport.width : 1;
  const height =
    Number.isFinite(viewport.height) && viewport.height > 0 ? viewport.height : 1;
  const aspect = width / height;
  // Portrait overviews turn slightly toward the camera's front axis so the
  // island's rotated diagonal footprint fits the narrow sheet with a margin
  // instead of clipping the island ends off-screen.
  if (aspect < 0.8) {
    return {
      focus,
      targetX: spec.targetX,
      targetZ: spec.targetZ,
      yaw: 0.28,
      pitch: 0.68,
      distance: computeFocusFitDistance(
        20.8,
        12.6,
        viewport,
        insets,
        fovDegrees
      ),
    };
  }
  return {
    focus,
    targetX: spec.targetX,
    targetZ: spec.targetZ,
    yaw: spec.yaw,
    pitch: spec.pitch,
    distance: computeFocusFitDistance(
      spec.spanWidth,
      spec.spanHeight,
      viewport,
      insets,
      fovDegrees
    ),
  };
}

