// Offline mixdown of one loop: what the sequencer would play, rendered into one buffer. Pure functions.
// Follows the sequencer worklet's rules: a note's pitch is its read speed, the same note again restarts its voice,
// and a track has at most MAX_VOICES notes at once.

import { ROOT_NOTE, type Hit } from '../types'
import { envelopeLevel, isFlat, type Envelope } from './envelope'

/** Notes of one track that can sound at once (the same as the sequencer's). */
const MAX_VOICES = 8

export interface MixTrack {
  /** The rendered sound (trim, pitch and effects applied). */
  sample: Float32Array
  env: Envelope
  /** Hits with `at` in frames from the loop start, across every pass. */
  hits: Hit[]
}

interface Voice {
  note: number
  age: number
  pos: number
  step: number
  gain: number
  /** Fading out after the key was let go: the level it started from, and the fade's progress from 1 to 0. */
  releasing: boolean
  relFrom: number
  rel: number
  relStep: number
}

/** A hit's start, or the moment its key is let go. */
interface Event {
  at: number
  hit: Hit
  end: boolean
}

/**
 * One loop of the whole scene, as heard when it plays round and round: the base tiled `repeats` times, plus every
 * track's hits. A sound that is still ringing when the loop ends carries over into the start, like it does in playback.
 * Pass only what is audible (the caller applies Mute and Solo). The result can go beyond full scale.
 */
export function mixLoop(base: Float32Array | null, baseFrames: number, repeats: number, tracks: MixTrack[]): Float32Array {
  const len = baseFrames * repeats
  const out = new Float32Array(len)
  if (len === 0) return out

  // Two laps are run and the second is kept, so the tails of the first lap are there at the start of the second.
  // Each track's voices live on from the first lap into the second.
  const voices: Voice[][] = tracks.map(() => [])
  for (let pass = 0; pass < 2; pass++) {
    out.fill(0)
    if (base && base.length > 0) for (let i = 0; i < len; i++) out[i] += base[i % base.length]
    tracks.forEach((t, k) => mixTrack(t, voices[k], out, len))
  }
  return out
}

function mixTrack(t: MixTrack, voices: Voice[], lap: Float32Array, len: number) {
  const s = t.sample
  if (s.length === 0) return
  const events: Event[] = []
  for (const h of t.hits) {
    if (h.at < 0 || h.at >= len) continue
    events.push({ at: h.at, hit: h, end: false })
    // The key was let go: the release starts there (a track with no release plays on). It can wrap into the next lap.
    if (h.len && t.env.release > 0) events.push({ at: (h.at + h.len) % len, hit: h, end: true })
  }
  // At one frame an end comes first, so it does not cut the note that starts there.
  events.sort((a, b) => a.at - b.at || Number(b.end) - Number(a.end))
  const flat = isFlat(t.env)
  let next = 0
  for (let i = 0; i < len; i++) {
    while (next < events.length && events[next].at <= i) {
      const e = events[next++]
      if (e.end) releaseVoice(voices, e.hit.note, t.env)
      else startVoice(voices, e.hit.note, e.hit.vel)
    }
    if (voices.length === 0) continue
    let sum = 0
    for (const v of voices) {
      const at = Math.floor(v.pos)
      const a = s[at]
      const b = at + 1 < s.length ? s[at + 1] : 0
      let level = 1
      if (v.releasing) {
        level = v.relFrom * v.rel * v.rel
        v.rel -= v.relStep
        if (v.rel <= 0) v.pos = s.length
      } else {
        if (!flat) level = envelopeLevel(v.age, t.env)
        v.age++
      }
      sum += (a + (b - a) * (v.pos - at)) * v.gain * level
      v.pos += v.step
    }
    lap[i] += sum
    for (let k = voices.length - 1; k >= 0; k--) if (voices[k].pos >= s.length) voices.splice(k, 1)
  }
}

function releaseVoice(voices: Voice[], note: number, env: Envelope) {
  const v = voices.find((x) => x.note === note && !x.releasing)
  if (!v) return
  v.releasing = true
  v.relFrom = envelopeLevel(v.age, env)
  v.relStep = 1 / env.release
}

function startVoice(voices: Voice[], note: number, velocity: number) {
  const same = voices.findIndex((v) => v.note === note)
  if (same >= 0) voices.splice(same, 1)
  else if (voices.length >= MAX_VOICES) voices.shift()
  voices.push({ note, age: 0, pos: 0, step: Math.pow(2, (note - ROOT_NOTE) / 12), gain: velocity / 127, releasing: false, relFrom: 1, rel: 1, relStep: 0 })
}
