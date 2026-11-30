// Runs on the audio thread. Plays the base loop and triggers track samples sample-accurately.
// Owns the live hit lists while playing; reports changes back with 'hits' events.

import { BASE_ID, type EngineCommand, type EngineEvent, type TrackId } from '../types'

interface TrackState {
  sample: Float32Array | null
  /** Hit positions in frames from the loop start. Unsorted; order does not matter. */
  hits: number[]
  /** Read position of the single voice (drum-machine style retrigger), -1 when idle. */
  voicePos: number
  deleting: boolean
  audible: boolean
}

class SequencerProcessor extends AudioWorkletProcessor {
  private base: Float32Array | null = null
  private baseAudible = true
  private tracks = new Map<TrackId, TrackState>()
  private playing = false
  private playhead = 0
  /** Output + input latency in frames. A press is placed where the player heard the loop, not where the engine is. */
  private latency = 0
  /** Scratch list of event offsets inside the current block. */
  private offsets: number[] = []

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<EngineCommand>) => this.handle(e.data)
  }

  private send(ev: EngineEvent) {
    this.port.postMessage(ev)
  }

  private track(id: TrackId): TrackState {
    let t = this.tracks.get(id)
    if (!t) {
      t = { sample: null, hits: [], voicePos: -1, deleting: false, audible: true }
      this.tracks.set(id, t)
    }
    return t
  }

  private get loopLen(): number {
    return this.base?.length ?? 0
  }

  private handle(cmd: EngineCommand) {
    switch (cmd.type) {
      case 'setBase':
        this.base = cmd.buffer
        if (this.loopLen > 0) this.playhead %= this.loopLen
        else this.playhead = 0
        break
      case 'setSample': {
        const t = this.track(cmd.id)
        t.sample = cmd.buffer
        t.voicePos = -1
        break
      }
      case 'setHits':
        this.track(cmd.id).hits = cmd.hits.slice()
        break
      case 'removeTrack':
        this.tracks.delete(cmd.id)
        break
      case 'play':
        if (this.loopLen > 0) this.playing = true
        break
      case 'stop':
        this.playing = false
        this.playhead = 0
        break
      case 'trigger': {
        const t = this.track(cmd.id)
        if (!t.sample) break
        t.voicePos = 0
        if (t.audible) this.send({ type: 'fired', id: cmd.id })
        if (this.playing && this.loopLen > 0) {
          t.hits.push(mod(this.playhead - this.latency, this.loopLen))
          this.send({ type: 'hits', id: cmd.id, hits: t.hits.slice() })
        }
        break
      }
      case 'deleteStart':
        this.track(cmd.id).deleting = true
        break
      case 'deleteEnd':
        this.track(cmd.id).deleting = false
        break
      case 'setAudible':
        this.baseAudible = cmd.audible[BASE_ID] ?? true
        for (const [id, t] of this.tracks) t.audible = cmd.audible[id] ?? true
        break
      case 'setLatency':
        this.latency = Math.max(0, Math.round(cmd.frames))
        break
    }
  }

  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const out = outputs[0]
    const left = out[0]
    if (!left) return true
    const n = left.length
    left.fill(0)

    const len = this.loopLen
    const running = this.playing && len > 0
    const start = this.playhead

    // Base loop.
    if (running && this.base) {
      const base = this.base
      if (this.baseAudible) {
        for (let i = 0; i < n; i++) left[i] += base[(start + i) % len]
      }
      if (this.baseAudible && windowOffset(0, start, n, len) >= 0) this.send({ type: 'fired', id: BASE_ID })
    }

    // Tracks.
    for (const [id, t] of this.tracks) {
      this.offsets.length = 0
      if (running) {
        if (t.deleting) {
          // Remove what the player is hearing now: the window shifted back by the latency.
          const from = mod(start - this.latency, len)
          const before = t.hits.length
          t.hits = t.hits.filter((h) => windowOffset(h, from, n, len) < 0)
          if (t.hits.length !== before) this.send({ type: 'hits', id, hits: t.hits.slice() })
        } else {
          for (const h of t.hits) {
            const off = windowOffset(h, start, n, len)
            if (off >= 0) this.offsets.push(off)
          }
          if (this.offsets.length > 0) {
            this.offsets.sort((a, b) => a - b)
            // The LED follows the sound: a silenced track stays dark.
            if (t.audible) this.send({ type: 'fired', id })
          }
        }
      }
      renderVoice(t, left, n, this.offsets)
    }

    // Mono engine: copy to any further channels.
    for (let c = 1; c < out.length; c++) out[c].set(left)

    if (running) this.playhead = (start + n) % len
    return true
  }
}

/** Render one track's voice into `out`, restarting it at each offset. */
function renderVoice(t: TrackState, out: Float32Array, n: number, offsets: number[]) {
  const s = t.sample
  if (!s || s.length === 0) {
    t.voicePos = -1
    return
  }
  let next = 0
  for (let i = 0; i < n; i++) {
    if (next < offsets.length && offsets[next] === i) {
      t.voicePos = 0
      while (next < offsets.length && offsets[next] === i) next++
    }
    if (t.voicePos >= 0) {
      if (t.audible) out[i] += s[t.voicePos]
      t.voicePos++
      if (t.voicePos >= s.length) t.voicePos = -1
    }
  }
}

/** Offset of `pos` inside the block [start, start + n) on a loop of `len` frames, or -1. */
function windowOffset(pos: number, start: number, n: number, len: number): number {
  const d = mod(pos - start, len)
  return d < n ? d : -1
}

function mod(a: number, m: number): number {
  return ((a % m) + m) % m
}

registerProcessor('drumbox-sequencer', SequencerProcessor)
