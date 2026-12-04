/** Fractions from Meta's placement-specific Ads Guide (accessed 2026-12-04).
 * These are ad layout recommendations, not guarantees for organic posts.
 */
export const PLATFORM_SAFE_ZONES = {
  "instagram-reels-ads": { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },
  "facebook-reels-ads": { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },
  "instagram-stories-ads": { top: 0.14, bottom: 0.35, left: 0.06, right: 0.06 },
} as const;
export type SafePlatform = keyof typeof PLATFORM_SAFE_ZONES;

/** CapCut positions are canvas half-widths/half-heights, with positive y up. */
export function platformSafeZone(platform: string): { left: number; right: number; bottom: number; top: number } {
  if (!Object.hasOwn(PLATFORM_SAFE_ZONES, platform)) {
    throw new Error(`Unknown safe platform "${platform}". Choose ${Object.keys(PLATFORM_SAFE_ZONES).join(", ")}.`);
  }
  const margins = PLATFORM_SAFE_ZONES[platform as SafePlatform];
  return {
    left: 2 * margins.left - 1,
    right: 1 - 2 * margins.right,
    bottom: 2 * margins.bottom - 1,
    top: 1 - 2 * margins.top,
  };
}
