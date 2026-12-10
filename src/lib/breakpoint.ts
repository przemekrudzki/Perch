export const MOBILE_MAX_WIDTH = 639;
export const TABLET_MAX_WIDTH = 1023;

export type ViewportTier = 'mobile' | 'tablet' | 'desktop';

/** Classify a viewport width in px into mobile, tablet, or desktop. */
export function getViewportTier(width: number): ViewportTier {
  if (width <= MOBILE_MAX_WIDTH) return 'mobile';
  if (width <= TABLET_MAX_WIDTH) return 'tablet';
  return 'desktop';
}

/**
 * Clamp a centered tooltip's `left` coordinate so its box stays inside
 * `[margin, viewportWidth - margin]`. Falls back to the viewport midpoint
 * when the viewport is narrower than the tooltip + margins.
 */
export function clampTooltipLeft(
  centerX: number,
  tooltipWidth: number,
  viewportWidth: number,
  margin = 12
): number {
  const half = tooltipWidth / 2;
  const minCenter = margin + half;
  const maxCenter = viewportWidth - margin - half;
  if (minCenter > maxCenter) {
    return viewportWidth / 2;
  }
  return Math.min(maxCenter, Math.max(minCenter, centerX));
}
