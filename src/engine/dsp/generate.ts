// Sound material made from nothing: simple waveforms and noise, as an alternative to recording.
// Pure functions that return a new Float32Array, like the effects. Aliasing is left in on purpose.

export type SoundKind = 'sine' | 'triangle' | 'square' | 'saw' | 'noise'

/** The generators, in the order the menu lists them. */
export const SOUNDS: { kind: SoundKind; label: string }[] = [
  { kind: 'sine', label: 'Sine' },
  { kind: 'triangle', label: 'Triangle' },
  { kind: 'square', label: 'Square' },
  { kind: 'saw', label: 'Saw' },
  { kind: 'noise', label: 'Noise' },
]

/** A few seconds: long enough to loop as a base or to trim into a hit. */
export const SOUND_SECONDS = 2
/** A3. Over two seconds that is a whole number of cycles, so a looped tone has no seam. */
export const SOUND_HZ = 220
/** Half of full scale, leaving room for the effects. */
const LEVEL = 0.5

export function generateSound(kind: SoundKind, sampleRate: number, seconds = SOUND_SECONDS, hz = SOUND_HZ): Float32Array {
  const out = new Float32Array(Math.max(1, Math.round(sampleRate * seconds)))
  for (let i = 0; i < out.length; i++) {
    const phase = (i * hz) / sampleRate
    const cycle = phase - Math.floor(phase) // 0..1 through one cycle
    let v: number
    switch (kind) {
      case 'sine':
        v = Math.sin(2 * Math.PI * cycle)
        break
      case 'triangle':
        v = 1 - 4 * Math.abs(cycle - 0.5)
        break
      case 'square':
        v = cycle < 0.5 ? 1 : -1
        break
      case 'saw':
        v = 2 * cycle - 1
        break
      case 'noise':
        v = Math.random() * 2 - 1
        break
    }
    out[i] = v * LEVEL
  }
  return out
}
