// Runs on the audio thread. Plays the base loop and triggers track samples sample-accurately.
// Owns the live hit lists while playing; reports changes back with 'hits' events.

import {
  BASE_ID,
  INITIAL_SCENE,
  ROOT_NOTE,
  type EngineCommand,
  type EngineEvent,
  type Hit,
  type SceneId,
  type TrackId,
} from '../types'
import { envelopeLevel, isFlat, NO_ENVELOPE, type Envelope } from '../dsp/envelope'

/** Length of one metronome click, and the pitch of a normal and an accented click. */
const CLICK_SEC = 0.04
const CLICK_HZ = 1000
const CLICK_ACCENT_HZ = 1600
/** Clicks per bar; the first one of each bar is accented. */
const BEATS_PER_BAR = 4

/** A second tap sooner than this restarts the loop instead of ending it. */
const MIN_TAPPED_LOOP_SEC = 0.05

/** Captured output is sent in pieces this long. */
const CAPTURE_PIECE = 8192

/** Notes of one track that can sound at once. */
const MAX_VOICES = 8

/** One sounding note: a read position in the sample (fractional, since other pitches step by other amounts). */
interface Voice {
  note: number
  /** Output frames since the note started, for the envelope. */
  age: number
  /** After a note-off with a release: fading out, from level `relFrom`, `rel` going from 1 to 0 by `relStep` a frame. */
  releasing: boolean
  relFrom: number
  rel: number
  relStep: number
  /** Played live by the player, so Mute and Solo do not silence it. */
  live: boolean
  pos: number
  step: number
  gain: number
}

interface TrackState {
  sample: Float32Array | null
  /** Hits, with `at` in frames from the loop start. Unsorted; order does not matter. */
  hits: Hit[]
  /** The notes sounding now. A note played again restarts its own voice, so a drum-style repeat still retriggers. */
  voices: Voice[]
  deleting: boolean
  audible: boolean
  env: Envelope
  /** Live notes being recorded onto the loop: where each landed, and the frame the key went down, until its note-off. */
  placing: Map<number, { at: number; from: number }>
}

interface SceneState {
  base: Float32Array | null
  /** The loop is this many passes of the base. */
  repeats: number
  baseAudible: boolean
  tracks: Map<TrackId, TrackState>
}

function newScene(): SceneState {
  return { base: null, repeats: 1, baseAudible: true, tracks: new Map() }
}

class SequencerProcessor extends AudioWorkletProcessor {
  /** Every scene is kept here; only the active one is played. Playhead, input mode and latency are shared. */
  private scenes = new Map<SceneId, SceneState>([[INITIAL_SCENE, newScene()]])
  private activeId: SceneId = INITIAL_SCENE
  private playing = false
  private inputEnabled = false
  private playhead = 0
  /** Output + input latency in frames. A press is placed where the player heard the loop, not where the engine is. */
  private latency = 0
  /** One-shot voice for the editor, independent of the loop and the track voices. */
  private auditionId: TrackId | null = null
  private auditionPos = 0
  /** Frames played since a base tap started the loop, or null when no end tap is awaited. */
  private tapElapsed: number | null = null
  /** Track whose playback position is reported. */
  private watchId: TrackId | null = null
  private reportWait = 0
  private reporting = false
  private loopWait = 0
  private loopReporting = false
  private metroOn = false
  private capturing = false
  private pieceBuf = new Float32Array(CAPTURE_PIECE)
  private pieceFill = 0
  /** The own clock used while the loop is stopped: frames until the next click, the beat of the bar it is, and where the click being played has got to (-1: none). */
  private metroCountdown = 0
  private metroBeat = 0
  private metroSync = false
  private clickPos = -1
  private clickAccent = false

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<EngineCommand>) => this.handle(e.data)
  }

  private send(ev: EngineEvent) {
    this.port.postMessage(ev)
  }

  private sceneOf(id: SceneId): SceneState {
    let s = this.scenes.get(id)
    if (!s) {
      s = newScene()
      this.scenes.set(id, s)
    }
    return s
  }

  // The active scene, so the playing code reads the same as for a single scene.
  private get scene(): SceneState {
    return this.sceneOf(this.activeId)
  }
  private get base(): Float32Array | null {
    return this.scene.base
  }
  private set base(buffer: Float32Array | null) {
    this.scene.base = buffer
  }
  private get baseAudible(): boolean {
    return this.scene.baseAudible
  }
  private get tracks(): Map<TrackId, TrackState> {
    return this.scene.tracks
  }

  private track(id: TrackId, scene: SceneState = this.scene): TrackState {
    let t = scene.tracks.get(id)
    if (!t) {
      t = { sample: null, hits: [], voices: [], deleting: false, audible: true, env: NO_ENVELOPE, placing: new Map() }
      scene.tracks.set(id, t)
    }
    return t
  }

  /** The whole loop: every pass of the base. */
  private get loopLen(): number {
    return (this.base?.length ?? 0) * this.scene.repeats
  }

  private handle(cmd: EngineCommand) {
    switch (cmd.type) {
      case 'setBase': {
        const sc = this.sceneOf(cmd.scene)
        sc.base = cmd.buffer
        if (sc === this.scene) {
          if (this.loopLen > 0) this.playhead %= this.loopLen
          else this.playhead = 0
        }
        break
      }
      case 'setRepeats': {
        const sc = this.sceneOf(cmd.scene)
        sc.repeats = Math.max(1, Math.round(cmd.repeats))
        if (sc === this.scene) {
          if (this.loopLen > 0) this.playhead %= this.loopLen
          else this.playhead = 0
        }
        break
      }
      case 'setEnvelope': {
        const t = this.track(cmd.id, this.sceneOf(cmd.scene))
        t.env = { attack: cmd.attack, decay: cmd.decay, sustain: cmd.sustain, release: cmd.release }
        break
      }
      case 'noteOff': {
        const t = this.track(cmd.id)
        // A note being recorded onto the loop remembers how long the key was held, so its note-off can be played back.
        const placing = t.placing.get(cmd.note)
        if (placing) {
          t.placing.delete(cmd.note)
          const hit = t.hits.find((h) => h.at === placing.at && h.note === cmd.note && h.len === undefined)
          if (hit && this.loopLen > 1) {
            hit.len = Math.min(this.loopLen - 1, Math.max(1, Math.round(currentFrame - placing.from)))
            this.send({ type: 'hits', scene: this.activeId, id: cmd.id, hits: t.hits.slice() })
          }
        }
        releaseNote(t, cmd.note, true)
        break
      }
      case 'setSample': {
        const t = this.track(cmd.id, this.sceneOf(cmd.scene))
        t.sample = cmd.buffer
        t.voices = []
        break
      }
      case 'setHits':
        this.track(cmd.id, this.sceneOf(cmd.scene)).hits = cmd.hits.slice()
        break
      case 'removeTrack':
        if (cmd.scene === this.activeId && this.auditionId === cmd.id) this.auditionId = null
        this.sceneOf(cmd.scene).tracks.delete(cmd.id)
        break
      case 'reset':
        this.scenes = new Map([[INITIAL_SCENE, newScene()]])
        this.activeId = INITIAL_SCENE
        this.playing = false
        this.playhead = 0
        this.tapElapsed = null
        this.auditionId = null
        break
      case 'dupScene': {
        const from = this.sceneOf(cmd.from)
        const copy = newScene()
        copy.base = from.base
        copy.repeats = from.repeats
        copy.baseAudible = from.baseAudible
        for (const [id, t] of from.tracks) {
          copy.tracks.set(id, { ...t, hits: t.hits.slice(), voices: [], deleting: false, placing: new Map() })
        }
        this.scenes.set(cmd.to, copy)
        break
      }
      case 'selectScene':
        this.selectScene(cmd.scene)
        break
      case 'play':
        if (this.loopLen > 0) this.playing = true
        break
      case 'setMetronome':
        // Turning it on starts a bar right away.
        if (cmd.on && !this.metroOn) this.metroSync = true
        this.metroOn = cmd.on
        break
      case 'metroSync':
        this.metroSync = true
        break
      case 'stop':
        this.playing = false
        this.playhead = 0
        this.tapElapsed = null
        break
      case 'noteOn': {
        const t = this.track(cmd.id)
        if (!t.sample) break
        startVoice(t, cmd.note, cmd.velocity, cmd.live === true)
        if (t.audible || cmd.live) this.send({ type: 'fired', id: cmd.id })
        if (cmd.place !== false && this.inputEnabled && this.playing && this.loopLen > 0) {
          const at = mod(this.playhead - this.latency, this.loopLen)
          t.hits.push({ at, note: cmd.note, vel: cmd.velocity })
          t.placing.set(cmd.note, { at, from: currentFrame })
          this.send({ type: 'hits', scene: this.activeId, id: cmd.id, hits: t.hits.slice() })
        }
        break
      }
      case 'setInput':
        this.inputEnabled = cmd.enabled
        break
      case 'deleteStart':
        this.track(cmd.id).deleting = true
        break
      case 'deleteEnd':
        this.track(cmd.id).deleting = false
        break
      case 'setAudible': {
        const sc = this.sceneOf(cmd.scene)
        sc.baseAudible = cmd.audible[BASE_ID] ?? true
        for (const [id, t] of sc.tracks) t.audible = cmd.audible[id] ?? true
        break
      }
      case 'audition':
        this.auditionId = cmd.id
        this.auditionPos = 0
        this.reportWait = 0
        break
      case 'stopAudition':
        this.auditionId = null
        break
      case 'tapBase':
        this.tapBase()
        break
      case 'watch':
        this.tapElapsed = null
        this.watchId = cmd.id
        this.reportWait = 0
        this.reporting = false
        break
      case 'capture':
        if (cmd.on) {
          this.pieceFill = 0
        } else if (this.capturing) {
          this.sendPiece()
          this.send({ type: 'captureEnd' })
        }
        this.capturing = cmd.on
        break
      case 'setLatency':
        this.latency = Math.max(0, Math.round(cmd.frames))
        break
    }
  }

  /** Switch the played scene. The playhead keeps its place, so the new scene continues from where the old one was. */
  private selectScene(id: SceneId) {
    if (id === this.activeId) return
    // A held Delete belongs to the scene being left.
    for (const t of this.tracks.values()) t.deleting = false
    this.auditionId = null
    this.tapElapsed = null
    this.activeId = id
    // Tracks start silent; a tail left from the last visit would sound like a stray hit.
    for (const t of this.tracks.values()) t.voices = []
    const len = this.loopLen
    this.playhead = len > 0 ? this.playhead % len : 0
  }

  private tapBase() {
    const base = this.base
    if (!base || base.length === 0) return
    // Where the player heard the loop when tapping, counted from the first tap.
    const heard = this.tapElapsed === null ? -1 : this.tapElapsed - this.latency
    if (heard >= sampleRate * MIN_TAPPED_LOOP_SEC && heard < base.length) {
      // Cut right away so the new loop is in time; the main thread then sends the re-rendered buffer and hits.
      this.base = base.subarray(0, heard)
      // In an extended scene the hits of the later passes are re-placed by the main thread right after.
      if (this.scene.repeats === 1) for (const t of this.tracks.values()) t.hits = t.hits.filter((h) => h.at < heard)
      this.tapElapsed = null
      this.send({ type: 'loopEnd', scene: this.activeId, frames: heard })
    } else {
      this.tapElapsed = 0
    }
    this.playhead = 0
    this.playing = true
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
        for (let i = 0; i < n; i++) left[i] += base[((start + i) % len) % base.length]
      }
      if (this.baseAudible && windowOffset(0, start, n, len) >= 0) this.send({ type: 'fired', id: BASE_ID })
    }

    // Tracks.
    for (const [id, t] of this.tracks) {
      const starts: Start[] = []
      if (running) {
        if (t.deleting) {
          // Remove what the player is hearing now: the window shifted back by the latency.
          const from = mod(start - this.latency, len)
          const before = t.hits.length
          t.hits = t.hits.filter((h) => windowOffset(h.at, from, n, len) < 0)
          if (t.hits.length !== before) this.send({ type: 'hits', scene: this.activeId, id, hits: t.hits.slice() })
        } else {
          for (const h of t.hits) {
            const off = windowOffset(h.at, start, n, len)
            if (off >= 0) starts.push({ off, note: h.note, vel: h.vel })
            // The key was let go: the note's release starts here (a track with no release plays on).
            if (h.len && t.env.release > 0) {
              const endOff = windowOffset((h.at + h.len) % len, start, n, len)
              if (endOff >= 0) starts.push({ off: endOff, note: h.note, vel: 0, end: true })
            }
          }
          if (starts.length > 0) {
            // At one frame an end comes first, so it does not cut the note that starts there.
            starts.sort((a, b) => a.off - b.off || Number(b.end === true) - Number(a.end === true))
            // The LED follows the sound: a silenced track stays dark.
            if (t.audible && starts.some((x) => !x.end)) this.send({ type: 'fired', id })
          }
        }
      }
      renderVoices(t, left, n, starts)
    }

    this.renderAudition(left, n)
    if (this.capturing) this.capture(left, n)
    this.renderMetronome(left, n, start, running)

    // Mono engine: copy to any further channels.
    for (let c = 1; c < out.length; c++) out[c].set(left)

    if (running) {
      this.playhead = (start + n) % len
      if (this.tapElapsed !== null) this.tapElapsed += n
    }
    this.reportPosition()
    this.reportLoop()
    return true
  }

  /** Collect the output (the click comes after this, so it is left out) and send it on in pieces. */
  private capture(out: Float32Array, n: number) {
    for (let i = 0; i < n; i++) {
      this.pieceBuf[this.pieceFill++] = out[i]
      if (this.pieceFill === CAPTURE_PIECE) this.sendPiece()
    }
  }

  private sendPiece() {
    if (this.pieceFill === 0) return
    const frames = this.pieceBuf.slice(0, this.pieceFill)
    this.pieceFill = 0
    this.port.postMessage({ type: 'captured', frames } satisfies EngineEvent, [frames.buffer])
  }

  /**
   * The click: four beats per loop, so its tempo follows the length of the base.
   * While the loop plays, beat k sits at k/4 of the loop (the loop start is beat 1, accented), so it can never drift.
   * While the loop is stopped it runs on its own clock at the same tempo.
   */
  private renderMetronome(out: Float32Array, n: number, start: number, running: boolean) {
    const len = this.loopLen
    if (!this.metroOn || len === 0) {
      this.clickPos = -1
      this.metroSync = true
      return
    }
    const clickFrames = Math.round(sampleRate * CLICK_SEC)
    // The tempo belongs to one pass of the base; an extended scene just has more bars.
    const bar = this.base!.length
    const beatFrames = Math.max(1, Math.round(bar / BEATS_PER_BAR))
    // Beats of the loop that start inside this block: [offset in block, beat number within its bar].
    const beats: [number, number][] = []
    if (running) {
      for (let b = 0; b < len / bar; b++) {
        for (let k = 0; k < BEATS_PER_BAR; k++) {
          const off = windowOffset(b * bar + Math.floor((bar * k) / BEATS_PER_BAR), start, n, len)
          if (off >= 0) beats.push([off, k])
        }
      }
      // Whenever the loop stops, the own clock starts with a new bar.
      this.metroSync = true
    }
    for (let i = 0; i < n; i++) {
      if (running) {
        for (const [off, k] of beats) {
          if (off === i) {
            this.clickPos = 0
            this.clickAccent = k === 0
          }
        }
      } else {
        if (this.metroSync) {
          this.metroSync = false
          this.metroBeat = 0
          this.metroCountdown = 0
        }
        if (this.metroCountdown <= 0) {
          this.clickPos = 0
          this.clickAccent = this.metroBeat % BEATS_PER_BAR === 0
          this.metroBeat++
          this.metroCountdown = beatFrames
        }
        this.metroCountdown--
      }
      if (this.clickPos >= 0) {
        const t = this.clickPos / sampleRate
        const hz = this.clickAccent ? CLICK_ACCENT_HZ : CLICK_HZ
        // A short pitched blip with a fast decay.
        out[i] += (this.clickAccent ? 0.5 : 0.32) * Math.sin(2 * Math.PI * hz * t) * Math.exp(-t / 0.008)
        if (++this.clickPos >= clickFrames) this.clickPos = -1
      }
    }
  }

  private bufferOf(id: TrackId): Float32Array | null {
    return id === BASE_ID ? this.base : (this.tracks.get(id)?.sample ?? null)
  }

  private renderAudition(out: Float32Array, n: number) {
    if (this.auditionId === null) return
    const buf = this.bufferOf(this.auditionId)
    if (buf) {
      const count = Math.min(n, buf.length - this.auditionPos)
      const env = this.auditionId === BASE_ID ? NO_ENVELOPE : (this.tracks.get(this.auditionId)?.env ?? NO_ENVELOPE)
      const flat = isFlat(env)
      for (let i = 0; i < count; i++) {
        const at = this.auditionPos + i
        out[i] += buf[at] * (flat ? 1 : envelopeLevel(at, env))
      }
      this.auditionPos += n
    }
    if (!buf || this.auditionPos >= buf.length) this.auditionId = null
  }

  private progressOf(id: TrackId): number | null {
    const buf = this.bufferOf(id)
    if (!buf) return null
    if (this.auditionId === id) return this.auditionPos / buf.length
    if (id === BASE_ID) return this.playing && this.baseAudible ? (this.playhead % buf.length) / buf.length : null
    const t = this.tracks.get(id)
    const voice = t?.voices[t.voices.length - 1]
    return t && voice && (t.audible || voice.live) ? voice.pos / buf.length : null
  }

  /** The loop position, for the bar under the base. Reported whether or not the base is audible. */
  private reportLoop() {
    const len = this.loopLen
    if (!this.playing || len === 0) {
      if (this.loopReporting) this.send({ type: 'loop', progress: null })
      this.loopReporting = false
      this.loopWait = 0
      return
    }
    if (this.loopWait-- > 0) return
    this.loopWait = 5
    this.loopReporting = true
    this.send({ type: 'loop', progress: this.playhead / len })
  }

  /** About 60 reports a second while sounding, plus one when the sound stops. */
  private reportPosition() {
    const id = this.watchId
    if (id === null) return
    const progress = this.progressOf(id)
    if (progress === null) {
      if (this.reporting) this.send({ type: 'position', id, progress })
      this.reporting = false
      this.reportWait = 0
      return
    }
    if (this.reportWait-- > 0) return
    this.reportWait = 5
    this.reporting = true
    this.send({ type: 'position', id, progress })
  }
}

/** A hit that starts at frame `off` of the current block. */
interface Start {
  off: number
  note: number
  vel: number
  /** Not a start: the key of a placed note is let go here. */
  end?: boolean
}

/** Begin the fade-out of a sounding note (the live one if `live`, else the placed one). Does nothing without a release. */
function releaseNote(t: TrackState, note: number, live: boolean) {
  if (t.env.release <= 0) return
  const v = t.voices.find((x) => x.note === note && x.live === live && !x.releasing)
  if (!v) return
  v.releasing = true
  v.relFrom = envelopeLevel(v.age, t.env)
  v.relStep = 1 / t.env.release
}

/** Start a note. The same note again restarts its voice; a ninth note takes over the oldest voice. */
function startVoice(t: TrackState, note: number, velocity: number, live = false) {
  // A live note and a placed one of the same pitch are separate voices, so a muted placed note cannot cut a live one short.
  const same = t.voices.findIndex((v) => v.note === note && v.live === live)
  if (same >= 0) t.voices.splice(same, 1)
  else if (t.voices.length >= MAX_VOICES) t.voices.shift()
  t.voices.push({
    note,
    age: 0,
    releasing: false,
    relFrom: 1,
    rel: 1,
    relStep: 0,
    live,
    pos: 0,
    step: Math.pow(2, (note - ROOT_NOTE) / 12),
    gain: velocity / 127,
  })
}

/** Render one track's voices into `out`, starting each hit at its offset. Pitch is the speed of reading the sample. */
function renderVoices(t: TrackState, out: Float32Array, n: number, starts: Start[]) {
  const s = t.sample
  if (!s || s.length === 0) {
    t.voices = []
    return
  }
  const flat = isFlat(t.env)
  let next = 0
  for (let i = 0; i < n; i++) {
    while (next < starts.length && starts[next].off === i) {
      if (starts[next].end) releaseNote(t, starts[next].note, false)
      else startVoice(t, starts[next].note, starts[next].vel)
      next++
    }
    if (t.voices.length === 0) continue
    let sum = 0
    for (const v of t.voices) {
      const at = Math.floor(v.pos)
      const a = s[at]
      const b = at + 1 < s.length ? s[at + 1] : 0
      let level = 1
      if (v.releasing) {
        level = v.relFrom * v.rel * v.rel
        v.rel -= v.relStep
        if (v.rel <= 0) v.pos = s.length // faded out: the voice ends
      } else {
        if (!flat) level = envelopeLevel(v.age, t.env)
        v.age++
      }
      if (t.audible || v.live) sum += (a + (b - a) * (v.pos - at)) * v.gain * level
      v.pos += v.step
    }
    out[i] += sum
    for (let k = t.voices.length - 1; k >= 0; k--) if (t.voices[k].pos >= s.length) t.voices.splice(k, 1)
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

registerProcessor('dumbox-sequencer', SequencerProcessor)
