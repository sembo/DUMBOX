// The picture tiled behind the app: one of a few noise images, chosen at random when the app starts, and swapped at random
// to the beat while sound plays. Only decoration, so nothing else depends on it.

/** The images in `public/` (bg1.png … bgN.png). */
const IMAGES = 4
/** The least time between two swaps (ms). Keeps the change slow enough not to strobe. */
const MIN_GAP_MS = 180
/** The chance that a hit of a track swaps the picture. The loop coming round always does. */
const HIT_CHANCE = 0.35

class Backdrop {
  /** Number of the picture shown now, 0-based. */
  index = $state(Math.floor(Math.random() * IMAGES))
  private last = 0
  private still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

  /** The file of picture `i`, relative to the page. */
  url(i: number): string {
    return `${import.meta.env.BASE_URL}bg${i + 1}.png`
  }

  constructor() {
    // Load them all now, so a swap shows at once instead of after a flash of the plain background.
    if (typeof Image === 'undefined') return
    for (let i = 0; i < IMAGES; i++) new Image().src = this.url(i)
  }

  /** Sound is playing: a hit of a track (`hit`) or the loop coming round (`loop`). Maybe show another picture. */
  beat(kind: 'hit' | 'loop') {
    if (this.still) return
    const now = performance.now()
    if (now - this.last < MIN_GAP_MS) return
    if (kind === 'hit' && Math.random() >= HIT_CHANCE) return
    this.last = now
    // Never the same one again, so every swap is seen.
    this.index = (this.index + 1 + Math.floor(Math.random() * (IMAGES - 1))) % IMAGES
  }
}

export const backdrop = new Backdrop()
