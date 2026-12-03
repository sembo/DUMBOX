// The amplitude envelope of a sample player: attack, decay to a sustain level, and a release after note-off.
// Pure functions. The engine runs the same shape per voice; export bakes the attack and decay into a file.

import type { FxParams } from '../types'

/** An envelope in frames (output samples), so it does not depend on the pitch a note plays at. */
export interface Envelope {
  /** Frames to rise from silence to full level. */
  attack: number
  /** Frames to fall from full level to `sustain` after the attack. */
  decay: number
  /** Level held after the decay, 0..1. */
  sustain: number
  /** Frames to fade out after a note-off. 0 = a note-off does nothing: the sample plays on to its end. */
  release: number
}

/** The default: the sample as it is. */
export const NO_ENVELOPE: Envelope = { attack: 0, decay: 0, sustain: 1, release: 0 }

/** True when the envelope leaves the sound alone until a note-off (so the engine can skip the math). */
export function isFlat(e: Envelope): boolean {
  return e.attack <= 0 && (e.decay <= 0 || e.sustain >= 1) && e.sustain >= 1
}

/**
 * The envelope of a sample from its settings, which are fractions of the sample's length:
 * `attack` is where the rise ends, `decay` is where the fall ends (1 = the end of the sample),
 * `sustain` is the level reached, `release` is the fade-out length after a note-off.
 */
export function envelopeOf(fx: FxParams, frames: number): Envelope {
  const attack = fx.attack * frames
  return {
    attack,
    decay: Math.max(0, fx.decay - fx.attack) * frames,
    sustain: fx.sustain,
    release: fx.release * frames,
  }
}

/** Level 0..1 of a note `age` frames after it started, before any note-off. */
export function envelopeLevel(age: number, e: Envelope): number {
  if (age < e.attack) return age / e.attack
  const into = age - e.attack
  if (e.decay > 0 && into < e.decay) return 1 - (1 - e.sustain) * (into / e.decay)
  return e.sustain
}

/** Apply the attack and decay to a rendered sample, in place. Used for files that leave the app (the release needs a note-off). */
export function bakeEnvelope(buf: Float32Array, fx: FxParams): void {
  const env = envelopeOf(fx, buf.length)
  if (isFlat(env)) return
  for (let i = 0; i < buf.length; i++) buf[i] *= envelopeLevel(i, env)
}
