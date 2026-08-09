// Maps a retrieval similarity score to the highlighter wash's opacity: 0.60
// -> 0.15, 0.85 -> 0.55, clamped outside that range. Linear in between, so a
// passage's highlight visually communicates "how relevant" at a glance.
const SCORE_FLOOR = 0.6
const SCORE_CEILING = 0.85
const OPACITY_FLOOR = 0.15
const OPACITY_CEILING = 0.55

export function scoreToWashOpacity(score: number): number {
  const t = (score - SCORE_FLOOR) / (SCORE_CEILING - SCORE_FLOOR)
  const clampedT = Math.max(0, Math.min(1, t))
  return OPACITY_FLOOR + clampedT * (OPACITY_CEILING - OPACITY_FLOOR)
}
