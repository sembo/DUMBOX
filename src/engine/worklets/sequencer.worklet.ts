// Runs on the audio thread. Plays the base loop and triggers track samples sample-accurately.
// One instance plays one project; several run side by side on the MIX screen. Output 0 is the music, output 1 the click.
// Owns the live hit lists while playing; reports changes back with 'hits' events.

import {
  BASE_ID,
  INITIAL_SCENE,
  ROOT_NOTE,
  type EngineCommand,
  type EngineEvent,
  type Hit,
  type SceneId,
  type SyncMode,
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

/** Notes of one track that can sound at once. */
const MAX_VOICES = 8

/** Room for the frames one block reads at the fastest speed. */
const MAX_NATIVE_FRAMES = 1024

/** A locked deck that has drifted further than this from the clock is put back. */
const DRIFT_FRAMES = 4

/**
 * The tempo of the MIX screen, shared by every sequencer: they all run on the audio thread in one global scope, so
 * the decks that follow read it with no delay. Its bar is one pass of the master's base; the master sets how long
 * that is and how fast it plays. Its position counts bars and never jumps while a locked deck is playing.
 */
const clock = {
  /** The frame at which `bars` was the position. */
  at: 0,
  bars: 0,
  /** Length of the master's bar at its own tempo, in frames. 0 until there has been a master. */
  barFrames: 0,
  /** Speed of the master: 1 = its own tempo. */
  speed: 1,
  position(frame: number): number {
    return this.barFrames > 0 ? this.bars + ((frame - this.at) * this.speed) / this.barFrames : this.bars
  },
  set(barFrames: number, speed: number) {
    if (barFrames === this.barFrames && speed === this.speed) return
    this.bars = this.position(currentFrame)
    this.at = currentFrame
    this.barFrames = barFrames
    this.speed = speed
  },
  /** Move the position, when there is nobody to disturb. */
  seek(bars: number) {
    this.bars = bars
    this.at = currentFrame
  },
}

/** Every sequencer alive, to see whether anything is playing on the clock. */
const peers = new Set<SequencerProcessor>()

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
  /** The project was removed: let the node go. */
  private disposed = false
  /** MIX: free running, setting the tempo, or following it. */
  mode: SyncMode = 'off'
  /** Speed while free running (kept when sync is switched off), and as the master. */
  private speed = 1
  /** Native frames read per output frame now. Above 1 is faster and higher, like a record. */
  private rate = 1
  private sentRate = 1
  /** Where between two native frames the next output frame falls, and the two frames before it. */
  private phase = 0
  private last = [0, 0, 0, 0]
  private music = new Float32Array(MAX_NATIVE_FRAMES + 2)
  private clicks = new Float32Array(MAX_NATIVE_FRAMES + 2)
  /** How to get onto the clock at the next block: from stopped, from where it is, or by moving the clock to it. */
  private pending: 'join' | 'align' | 'lead' | null = null
  /** Bars of this deck between the clock's position and its own, and the octave that was worked out for. */
  private offset = 0
  private octave = 0
  /** The own clock used while the loop is stopped: frames until the next click, the beat of the bar it is, and where the click being played has got to (-1: none). */
  private clickPos = -1
  private clickAccent = false

  constructor() {
    super()
    peers.add(this)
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

  private get othersOnClock(): boolean {
    for (const p of peers) if (p !== this && p.mode !== 'off' && p.playing && p.base) return true
    return false
  }

  /** Something moved this deck's loop: get back onto the clock. */
  private relock() {
    if (this.mode !== 'off' && this.playing) this.pending = this.othersOnClock ? 'align' : 'lead'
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
          this.relock()
        }
        break
      }
      case 'setRepeats': {
        const sc = this.sceneOf(cmd.scene)
        sc.repeats = Math.max(1, Math.round(cmd.repeats))
        if (sc === this.scene) {
          if (this.loopLen > 0) this.playhead %= this.loopLen
          else this.playhead = 0
          this.relock()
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
            hit.len = Math.min(this.loopLen - 1, Math.max(1, Math.round((currentFrame - placing.from) * this.rate)))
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
        this.mode = 'off'
        this.pending = null
        this.speed = 1
        this.rate = 1
        this.phase = 0
        break
      case 'removeScene':
        if (cmd.scene !== this.activeId) this.scenes.delete(cmd.scene)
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
        if (this.loopLen > 0 && !this.playing) {
          if (this.mode !== 'off') this.pending = this.othersOnClock ? 'join' : 'lead'
          this.playing = true
        }
        break
      case 'setSync':
        // Free running carries on at the speed it had, so nothing changes by itself.
        if (cmd.mode !== 'synced') this.speed = this.rate
        this.mode = cmd.mode
        this.pending = null
        if (cmd.mode === 'master' && this.base) clock.set(this.base.length, this.speed)
        this.relock()
        break
      case 'setSpeed':
        this.speed = cmd.speed
        // Also while the master's scene is empty: the others go on following.
        if (this.mode === 'master') clock.set(this.base?.length ?? clock.barFrames, this.speed)
        break
      case 'setMetronome':
        this.metroOn = cmd.on
        break
      case 'stop':
        this.playing = false
        this.playhead = 0
        this.phase = 0
        this.pending = null
        this.tapElapsed = null
        break
      case 'noteOn': {
        const t = this.track(cmd.id)
        if (!t.sample) break
        startVoice(t, cmd.note, cmd.velocity, cmd.live === true)
        if (t.audible || cmd.live) this.send({ type: 'fired', id: cmd.id })
        if (this.inputEnabled && this.playing && this.loopLen > 0) {
          const at = mod(Math.round(this.playhead - this.latency * this.rate), this.loopLen)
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
      case 'dispose':
        peers.delete(this)
        this.disposed = true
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
    this.relock()
  }

  private tapBase() {
    const base = this.base
    if (!base || base.length === 0) return
    // Where the player heard the loop when tapping, counted from the first tap.
    const heard = this.tapElapsed === null ? -1 : Math.round(this.tapElapsed - this.latency * this.rate)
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

  /**
   * The deck is rendered at its own speed by `renderNative`, and read from that at `rate`, so that everything in it
   * (loop, hits, notes, envelopes) changes tempo and pitch together.
   */
  process(_inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    const left = outputs[0]?.[0]
    if (!left) return true
    const click = outputs[1]?.[0]
    const n = left.length

    this.lock()
    const rate = this.rate
    const count = Math.min(MAX_NATIVE_FRAMES, Math.floor(this.phase + n * rate))
    const { music, clicks, last } = this
    music[0] = last[0]
    music[1] = last[1]
    clicks[0] = last[2]
    clicks[1] = last[3]
    music.fill(0, 2, count + 2)
    clicks.fill(0, 2, count + 2)
    this.renderNative(music.subarray(2, count + 2), clicks.subarray(2, count + 2), count)

    for (let i = 0; i < n; i++) {
      const pos = this.phase + i * rate
      const at = Math.floor(pos)
      const frac = pos - at
      left[i] = music[at] + (music[at + 1] - music[at]) * frac
      if (click) click[i] = clicks[at] + (clicks[at + 1] - clicks[at]) * frac
    }
    last[0] = music[count]
    last[1] = music[count + 1]
    last[2] = clicks[count]
    last[3] = clicks[count + 1]
    this.phase += n * rate - count

    // Mono engine: copy to any further channels.
    for (const output of outputs) for (let c = 1; c < output.length; c++) output[c].set(output[0])

    this.reportPosition()
    this.reportLoop()
    this.reportRate()
    return !this.disposed
  }

  /** The speed for this block, and for a deck on the clock, its place in the loop. */
  private lock() {
    if (this.mode === 'off') {
      this.rate = this.speed
      return
    }
    const base = this.base
    // While a tap in the base editor is awaited, the loop is the player's: it gets back onto the clock afterwards.
    if (!base || this.tapElapsed !== null) {
      if (this.tapElapsed !== null) this.pending = this.othersOnClock ? 'align' : 'lead'
      return
    }
    const master = this.mode === 'master'
    if (master) clock.set(base.length, this.speed)
    if (clock.barFrames <= 0) return
    // Loops of very different lengths are matched at half or double time, whichever needs the smallest change.
    const octave = master ? 0 : Math.round(Math.log2(base.length / clock.barFrames))
    const span = 2 ** octave
    this.rate = (base.length * clock.speed) / (clock.barFrames * span)
    if (!this.playing) return

    const actual = (this.playhead + this.phase) / base.length
    let how = this.pending
    if (!how && octave !== this.octave) how = 'align'
    this.pending = null
    this.octave = octave
    if (how === 'lead') {
      clock.seek(actual * span)
      this.offset = 0
      return
    }
    const bars = clock.position(currentFrame) / span
    // The bars line up on whichever of the two is shorter.
    const unit = Math.min(1, 1 / span)
    if (how === 'join') this.offset = -Math.floor(bars / unit) * unit
    else if (how === 'align') this.offset = Math.round((actual - bars) / unit) * unit

    const target = bars + this.offset
    const repeats = this.scene.repeats
    let error = mod(target - actual, repeats)
    if (error > repeats / 2) error -= repeats
    if (how === 'join' || Math.abs(error * base.length) > DRIFT_FRAMES) {
      this.playhead = mod(Math.round(target * base.length - this.phase), this.loopLen)
    }
  }

  private reportRate() {
    if (Math.abs(this.rate - this.sentRate) < 1e-6) return
    this.sentRate = this.rate
    this.send({ type: 'rate', rate: this.rate })
  }

  /** The next `n` frames of the deck at its own speed. */
  private renderNative(left: Float32Array, click: Float32Array, n: number) {
    const len = this.loopLen
    const running = this.playing && len > 0
    const start = this.playhead

    // Base loop.
    if (running && this.base) {
      const base = this.base
      if (this.baseAudible) {
        for (let i = 0; i < n; i++) left[i] += base[((start + i) % len) % base.length]
      }
      if (windowOffset(0, start, n, len) >= 0) {
        this.send({ type: 'loopStart' })
        if (this.baseAudible) this.send({ type: 'fired', id: BASE_ID })
      }
    }

    // Tracks.
    for (const [id, t] of this.tracks) {
      const starts: Start[] = []
      if (running) {
        if (t.deleting) {
          // Remove what the player is hearing now: the window shifted back by the latency.
          const from = mod(Math.round(start - this.latency * this.rate), len)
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
    // The click has an output of its own, so that it stays out of the mix (and of LIVE).
    this.renderMetronome(click, n, start, running)

    if (running) {
      this.playhead = (start + n) % len
      if (this.tapElapsed !== null) this.tapElapsed += n
    }
  }

  /**
   * The click: four beats per loop, so its tempo follows the length of the base. It sounds only while the loop plays:
   * beat k sits at k/4 of the loop (the loop start is beat 1, accented), so it can never drift.
   */
  private renderMetronome(out: Float32Array, n: number, start: number, running: boolean) {
    const len = this.loopLen
    if (!this.metroOn || !running || len === 0) {
      this.clickPos = -1
      return
    }
    const clickFrames = Math.round(sampleRate * CLICK_SEC)
    // The tempo belongs to one pass of the base; an extended scene just has more bars.
    const bar = this.base!.length
    // Beats of the loop that start inside this block: [offset in block, beat number within its bar].
    const beats: [number, number][] = []
    for (let b = 0; b < len / bar; b++) {
      for (let k = 0; k < BEATS_PER_BAR; k++) {
        const off = windowOffset(b * bar + Math.floor((bar * k) / BEATS_PER_BAR), start, n, len)
        if (off >= 0) beats.push([off, k])
      }
    }
    for (let i = 0; i < n; i++) {
      for (const [off, k] of beats) {
        if (off === i) {
          this.clickPos = 0
          this.clickAccent = k === 0
        }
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
