/** Percent of a dial's width, from its center to the middle of a button on its ring. */
const RING_RADIUS = 37

/** The position of a button on a dial, by its angle in degrees clockwise from 12 o'clock. */
export function at(deg: number): string {
  const rad = (deg * Math.PI) / 180
  return `left:${50 + RING_RADIUS * Math.sin(rad)}%;top:${50 - RING_RADIUS * Math.cos(rad)}%`
}
