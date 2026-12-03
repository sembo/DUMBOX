// Pure DSP functions on Float32Array. No Web Audio APIs here, so this file ports line by line to Swift/C.

import type { FxParams, SampleData } from '../types'

const EDGE_FADE_FRAMES = 32

/** Trim the raw recording and run the effect chain. Returns a new buffer ready for playback. */
export function renderSample(s: SampleData): Float32Array {
  const start = clampInt(s.trimStart, 0, s.raw.length)
  const end = clampInt(s.trimEnd, start, s.raw.length)
  const trimmed = s.raw.slice(start, end)
  if (s.fx.reverse) trimmed.reverse()
  const out = resample(trimmed, pitchRatio(s.fx))
  applyFx(out, s.fx, s.sampleRate)
  fadeEdges(out, EDGE_FADE_FRAMES)
  return out
}

/** How many frames `renderSample` makes: the trimmed part, at the pitch's speed. */
export function renderedLength(s: SampleData): number {
  const start = clampInt(s.trimStart, 0, s.raw.length)
  const end = clampInt(s.trimEnd, start, s.raw.length)
  return Math.max(1, Math.round((end - start) / pitchRatio(s.fx)))
}

/** Pitch in whole semitones, -24..+24. */
export function pitchSemitones(fx: FxParams): number {
  return Math.round((fx.pitch - 0.5) * 48)
}

/** Playback speed for the pitch setting. 2 = one octave up, half as long. */
export function pitchRatio(fx: FxParams): number {
  return Math.pow(2, pitchSemitones(fx) / 12)
}

/** Varispeed resampling with linear interpolation. Aliasing is left in on purpose. */
export function resample(input: Float32Array, ratio: number): Float32Array {
  if (ratio === 1 || input.length === 0) return input
  const out = new Float32Array(Math.max(1, Math.round(input.length / ratio)))
  const last = input.length - 1
  for (let i = 0; i < out.length; i++) {
    const pos = Math.min(i * ratio, last)
    const a = Math.floor(pos)
    const b = Math.min(a + 1, last)
    out[i] = input[a] + (input[b] - input[a]) * (pos - a)
  }
  return out
}

export type FilterMode = 'off' | 'lowpass' | 'highpass'

/** Mode and cutoff frequency for the one-knob filter. A small dead zone around the center is "off". */
export function filterSetting(knob: number): { mode: FilterMode; hz: number } {
  const x = (knob - 0.5) * 2
  const amount = (Math.abs(x) - 0.04) / 0.96
  if (amount <= 0) return { mode: 'off', hz: 0 }
  // Exponential sweeps: low-pass 18 kHz → 60 Hz, high-pass 20 Hz → 8 kHz.
  return x < 0
    ? { mode: 'lowpass', hz: 18000 * Math.pow(60 / 18000, amount) }
    : { mode: 'highpass', hz: 20 * Math.pow(8000 / 20, amount) }
}

/** Resonant 12 dB/oct state-variable filter (trapezoidal integration), in place. */
export function applyFilter(buf: Float32Array, knob: number, reso: number, sampleRate: number): void {
  const { mode, hz } = filterSetting(knob)
  if (mode === 'off') return
  const g = Math.tan((Math.PI * Math.min(hz, sampleRate * 0.45)) / sampleRate)
  const q = Math.SQRT1_2 * Math.pow(12 / Math.SQRT1_2, reso)
  const k = 1 / q
  const a1 = 1 / (1 + g * (g + k))
  const a2 = g * a1
  const a3 = g * a2
  let s1 = 0
  let s2 = 0
  for (let i = 0; i < buf.length; i++) {
    const x = buf[i]
    const v3 = x - s2
    const band = a1 * s1 + a2 * v3
    const low = s2 + a2 * s1 + a3 * v3
    s1 = 2 * band - s1
    s2 = 2 * low - s2
    buf[i] = mode === 'lowpass' ? low : x - k * band - low
  }
}

/** Effect chain, in place: rate → crush → drive → fold → filter → level. */
export function applyFx(buf: Float32Array, fx: FxParams, sampleRate: number): void {
  // Sample & hold: hold every value for `hold` frames.
  const hold = 1 + Math.round(fx.rate * fx.rate * 63)
  // Bit depth: 16 bits at 0, 1 bit at 1.
  const bits = 16 - fx.crush * 15
  const steps = Math.pow(2, bits - 1)
  const pre = 1 + fx.drive * fx.drive * 60
  const driveNorm = 1 / Math.tanh(pre)
  const foldGain = 1 + fx.fold * 10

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
    buf[i] = x
  }

  applyFilter(buf, fx.filter, fx.reso, sampleRate)

  const level = fx.level * 2
  for (let i = 0; i < buf.length; i++) buf[i] *= level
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
