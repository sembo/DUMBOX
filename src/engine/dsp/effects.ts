// Pure DSP functions on Float32Array. No Web Audio APIs here, so this file ports line by line to Swift/C.

import type { FxParams, SampleData } from '../types'

const EDGE_FADE_FRAMES = 32

/** Trim the raw recording and run the effect chain. Returns a new buffer ready for playback. */
export function renderSample(s: SampleData): Float32Array {
  const start = clampInt(s.trimStart, 0, s.raw.length)
  const end = clampInt(s.trimEnd, start, s.raw.length)
  const out = s.raw.slice(start, end)
  applyFx(out, s.fx)
  fadeEdges(out, EDGE_FADE_FRAMES)
  return out
}

/** Effect chain, in place: rate → crush → drive → fold → level. */
export function applyFx(buf: Float32Array, fx: FxParams): void {
  // Sample & hold: hold every value for `hold` frames.
  const hold = 1 + Math.round(fx.rate * fx.rate * 63)
  // Bit depth: 16 bits at 0, 1 bit at 1.
  const bits = 16 - fx.crush * 15
  const steps = Math.pow(2, bits - 1)
  const pre = 1 + fx.drive * fx.drive * 60
  const driveNorm = 1 / Math.tanh(pre)
  const foldGain = 1 + fx.fold * 10
  const level = fx.level * 2

  let held = 0
  for (let i = 0; i < buf.length; i++) {
    let x = buf[i]
    if (hold > 1) {
      if (i % hold === 0) held = x
      x = held
    }
    if (fx.crush > 0) x = Math.round(x * steps) / steps
    if (fx.drive > 0) x = Math.tanh(x * pre) * driveNorm
    if (fx.fold > 0) x = Math.sin(x * foldGain * (Math.PI / 2))
    buf[i] = x * level
  }
}

/** Short linear fades at both ends to avoid clicks at trim points and loop boundaries. */
export function fadeEdges(buf: Float32Array, frames: number): void {
  const n = Math.min(frames, Math.floor(buf.length / 2))
  for (let i = 0; i < n; i++) {
    const g = i / n
    buf[i] *= g
    buf[buf.length - 1 - i] *= g
  }
}

function clampInt(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, Math.round(v)))
}
