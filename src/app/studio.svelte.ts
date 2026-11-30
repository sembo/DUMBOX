// App state and actions. Components read state from here and call its methods; only this file talks to the engine.

import { AudioEngine } from '../engine/AudioEngine'
import { pitchRatio, renderSample } from '../engine/dsp/effects'
import { BASE_ID, DEFAULT_FX, type EngineEvent, type FxKnob, type SampleData, type TrackId } from '../engine/types'

export interface Track {
  id: TrackId
  name: string
  sample: SampleData | null
  /**
   * Hit positions in frames of the base's raw recording (not of the trimmed loop),
   * so trimming or pitching the base keeps every hit locked to the same moment in the base audio.
   * Reversing the base instead keeps the pattern's timing (see setReverse).
   * Hits outside the current trim are kept and come back if the trim is widened.
   */
  hits: number[]
  mute: boolean
  solo: boolean
}

/** Recordings shorter than this are treated as accidental taps and ignored. */
const MIN_RECORDING_SEC = 0.03

class Studio {
  engine = $state.raw<AudioEngine | null>(null)
  starting = $state(false)
  tracks = $state<Track[]>([newTrack(BASE_ID, 'BASE')])
  playing = $state(false)
  /** Input mode: hits are placed on the loop only while this is on. Off = practice. */
  inputOn = $state(false)
  recordingId = $state<TrackId | null>(null)
  editingId = $state<TrackId | null>(null)
  /** The track last operated on; keyboard controls act on it. */
  selectedId = $state<TrackId>(BASE_ID)
  /** Hit / Delete buttons currently held, by key or pointer. */
  pressed = $state<Record<TrackId, boolean>>({})
  deleting = $state<Record<TrackId, boolean>>({})
  /** Playback position of the sound in the editor, 0..1 through its trimmed range. */
  position = $state<number | null>(null)
  /** Increments each time a track sounds; the LED watches it. */
  flashes = $state<Record<TrackId, number>>({})
  latencyOffsetMs = $state(0)
  error = $state<string | null>(null)

  private nextNumber = 1
  /** The base editor started the loop, so closing it stops the loop again. */
  private stopAfterEditor = false
  private pendingPush = new Set<TrackId>()
  private pushFrame = 0

  get base(): Track {
    return this.tracks[0]
  }
  get hasBase(): boolean {
    return this.base.sample !== null
  }
  get editing(): Track | null {
    return this.tracks.find((t) => t.id === this.editingId) ?? null
  }

  async start() {
    if (this.engine || this.starting) return
    this.starting = true
    try {
      const engine = await AudioEngine.create()
      engine.on((ev) => this.onEngineEvent(ev))
      this.engine = engine
    } catch (e) {
      this.error = `Audio could not start: ${String(e)}`
    } finally {
      this.starting = false
    }
  }

  private onEngineEvent(ev: EngineEvent) {
    // Show things when the sound reaches the ear, not when the engine schedules it.
    const delay = this.engine?.outputLatencyMs ?? 0
    if (ev.type === 'fired') {
      setTimeout(() => {
        this.flashes[ev.id] = (this.flashes[ev.id] ?? 0) + 1
      }, delay)
    } else if (ev.type === 'position') {
      setTimeout(() => {
        if (this.editingId === ev.id) this.position = ev.progress
      }, delay)
    } else if (ev.type === 'loopEnd') {
      const s = this.base.sample
      if (!s) return
      const length = Math.round(ev.frames * pitchRatio(s.fx))
      // A reversed loop starts at the trim end, so ending it earlier moves the trim start.
      if (s.fx.reverse) this.setTrim(BASE_ID, Math.max(s.trimEnd - length, s.trimStart), s.trimEnd)
      else this.setTrim(BASE_ID, s.trimStart, Math.min(s.trimStart + length, s.trimEnd))
    } else if (ev.type === 'hits') {
      const t = this.find(ev.id)
      if (!t) return
      // The engine only knows the hits inside the loop, in loop frames.
      const { start, end } = this.baseRange()
      const outside: number[] = []
      // Reuse the stored value for hits the engine already had, so conversions never accumulate error.
      const known = new Map<number, number>()
      for (const h of t.hits) {
        if (h < start || h >= end) outside.push(h)
        else known.set(this.toLoop(h), h)
      }
      t.hits = [...outside, ...ev.hits.map((l) => known.get(l) ?? this.toRaw(l))]
    }
  }

  /** The part of the base's raw recording that currently forms the loop, and how it is played. */
  private baseRange(): { start: number; end: number; ratio: number; reverse: boolean } {
    const s = this.base.sample
    return s
      ? { start: s.trimStart, end: s.trimEnd, ratio: pitchRatio(s.fx), reverse: s.fx.reverse }
      : { start: 0, end: 0, ratio: 1, reverse: false }
  }

  /** Raw base frame → loop frame. */
  private toLoop(hit: number): number {
    const { start, end, ratio, reverse } = this.baseRange()
    return Math.round((reverse ? end - 1 - hit : hit - start) / ratio)
  }

  /** Loop frame → raw base frame. */
  private toRaw(frame: number): number {
    const { start, end, ratio, reverse } = this.baseRange()
    return reverse ? end - 1 - frame * ratio : start + frame * ratio
  }

  /** Convert a track's hits to loop frames for the engine, dropping those outside the trim. */
  private loopHits(t: Track): number[] {
    const { start, end } = this.baseRange()
    return t.hits.filter((h) => h >= start && h < end).map((h) => this.toLoop(h))
  }

  private find(id: TrackId): Track | undefined {
    return this.tracks.find((t) => t.id === id)
  }

  // --- Transport ---------------------------------------------------------

  togglePlay() {
    if (!this.engine || !this.hasBase) return
    if (this.playing) this.engine.stop()
    else this.engine.play()
    this.playing = !this.playing
  }

  private stopTransport() {
    this.engine?.stop()
    this.playing = false
  }

  // --- Tracks ------------------------------------------------------------

  select(id: TrackId) {
    this.selectedId = id
  }

  addTrack() {
    if (!this.hasBase) return
    const n = this.nextNumber++
    const t = newTrack(`t${n}`, `T${n}`)
    this.tracks.push(t)
    this.select(t.id)
    this.syncAudible()
  }

  removeTrack(id: TrackId) {
    if (id === BASE_ID) return
    if (this.recordingId === id) void this.toggleRecord(id)
    if (this.editingId === id) this.closeEditor()
    this.engine?.removeTrack(id)
    const index = this.tracks.findIndex((t) => t.id === id)
    this.tracks = this.tracks.filter((t) => t.id !== id)
    // Selection moves to the track underneath.
    if (this.selectedId === id) this.select(this.tracks[Math.max(0, index - 1)].id)
    delete this.pressed[id]
    delete this.deleting[id]
    this.syncAudible()
  }

  toggleMute(id: TrackId) {
    const t = this.find(id)
    if (!t) return
    t.mute = !t.mute
    this.syncAudible()
  }

  toggleSolo(id: TrackId) {
    const t = this.find(id)
    if (!t) return
    t.solo = !t.solo
    this.syncAudible()
  }

  private syncAudible() {
    const anySolo = this.tracks.some((t) => t.solo)
    const audible: Record<TrackId, boolean> = {}
    for (const t of this.tracks) audible[t.id] = !t.mute && (!anySolo || t.solo)
    // The base is always heard while it is being edited.
    if (this.editingId === BASE_ID) audible[BASE_ID] = true
    this.engine?.setAudible(audible)
  }

  // --- Performing --------------------------------------------------------

  toggleInput() {
    this.inputOn = !this.inputOn
    this.engine?.setInput(this.inputOn)
  }

  trigger(id: TrackId) {
    this.engine?.trigger(id)
  }
  /** Hit button held by a key: sound once and show it pressed. */
  pressStart(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.pressed[id] = true
    this.trigger(id)
  }
  pressEnd(id: TrackId) {
    if (this.pressed[id]) this.pressed[id] = false
  }
  deleteStart(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.deleting[id] = true
    this.engine?.deleteStart(id)
  }
  deleteEnd(id: TrackId) {
    if (!this.deleting[id]) return
    this.deleting[id] = false
    this.engine?.deleteEnd(id)
  }

  // --- Recording ---------------------------------------------------------

  async toggleRecord(id: TrackId) {
    const engine = this.engine
    if (!engine) return
    const t = this.find(id)

    if (this.recordingId === id) {
      this.recordingId = null
      const raw = await engine.stopRecording()
      // The track may have been removed while its recording was being stopped.
      if (!t || !this.find(id)) return
      const problem =
        recordingProblem(raw, engine.sampleRate) ??
        (engine.inputProcessing.length ? `Browser processing still on: ${engine.inputProcessing.join(', ')}` : null)
      if (problem) this.error = `${problem} — input: ${engine.inputName} / audio: ${engine.state}`
      if (raw.length < MIN_RECORDING_SEC * engine.sampleRate) return
      t.sample = {
        raw,
        sampleRate: engine.sampleRate,
        trimStart: 0,
        trimEnd: raw.length,
        fx: { ...DEFAULT_FX },
      }
      this.pushSample(t)
      // A finished base recording starts looping right away.
      if (id === BASE_ID && !this.playing) this.togglePlay()
      return
    }

    if (this.recordingId) await this.toggleRecord(this.recordingId)
    if (id === BASE_ID) this.stopTransport()
    try {
      this.recordingId = id
      await engine.startRecording()
    } catch (e) {
      this.recordingId = null
      this.error = `Microphone unavailable: ${String(e)}`
    }
  }

  // --- Editing -----------------------------------------------------------

  openEditor(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.select(id)
    this.editingId = id
    this.position = null
    this.engine?.watch(id)
    // The base editor works on the running loop.
    if (id === BASE_ID) {
      this.syncAudible()
      this.stopAfterEditor = !this.playing
      if (!this.playing) this.togglePlay()
    }
  }

  closeEditor() {
    this.engine?.stopAudition()
    this.engine?.watch(null)
    this.editingId = null
    this.position = null
    if (this.stopAfterEditor) this.stopTransport()
    this.stopAfterEditor = false
    this.syncAudible()
  }

  setTrim(id: TrackId, trimStart: number, trimEnd: number) {
    const t = this.find(id)
    if (!t?.sample) return
    t.sample.trimStart = trimStart
    t.sample.trimEnd = trimEnd
    this.schedulePush(id)
  }

  setReverse(id: TrackId, reverse: boolean) {
    const t = this.find(id)
    if (!t?.sample || t.sample.fx.reverse === reverse) return
    if (id === BASE_ID) {
      // Mirror the hits inside the loop so each keeps its place in time while the audio under it flips.
      const { start, end } = this.baseRange()
      for (const other of this.tracks) {
        other.hits = other.hits.map((h) =>
          h >= start && h < end ? Math.max(start, start + end - 1 - h) : h,
        )
      }
    }
    t.sample.fx.reverse = reverse
    this.schedulePush(id)
  }

  setFx(id: TrackId, key: FxKnob, value: number) {
    const t = this.find(id)
    if (!t?.sample) return
    t.sample.fx[key] = value
    this.schedulePush(id)
  }

  /**
   * The editor's play action (Space or the play button).
   * Base: restart the loop; a second call before it reaches the end sets the loop end there.
   * Other tracks: play the sound once from the start.
   */
  preview(id: TrackId) {
    if (!this.engine) return
    if (id === BASE_ID) {
      this.engine.tapBase()
      this.playing = true
    } else {
      this.engine.audition(id)
    }
  }

  // --- Settings ----------------------------------------------------------

  setLatencyOffset(ms: number) {
    this.latencyOffsetMs = ms
    if (this.engine) this.engine.latencyOffsetMs = ms
  }

  // --- Engine sync -------------------------------------------------------

  /** Coalesce rapid edits (slider drags) into one render per animation frame. */
  private schedulePush(id: TrackId) {
    this.pendingPush.add(id)
    if (this.pushFrame) return
    this.pushFrame = requestAnimationFrame(() => {
      this.pushFrame = 0
      for (const pid of this.pendingPush) {
        const t = this.find(pid)
        if (t) this.pushSample(t)
      }
      this.pendingPush.clear()
    })
  }

  private pushSample(t: Track) {
    const engine = this.engine
    if (!engine) return
    // Svelte does not proxy typed arrays, so reading the raw buffer here is cheap.
    const buffer = t.sample ? renderSample(t.sample) : null
    if (t.id === BASE_ID) {
      engine.setBase(buffer)
      // The loop moved inside the raw recording: re-place every track's hits.
      for (const other of this.tracks) if (other.id !== BASE_ID) engine.setHits(other.id, this.loopHits(other))
    } else {
      engine.setSample(t.id, buffer)
    }
  }
}

/** Peaks below this (-60 dB) are treated as silence. */
const SILENCE_PEAK = 0.001

/** Describe why a recording is unusable, or return null if it is fine. */
function recordingProblem(raw: Float32Array, sampleRate: number): string | null {
  if (raw.length < MIN_RECORDING_SEC * sampleRate) return `No audio captured (${raw.length} samples)`
  let peak = 0
  for (const v of raw) peak = Math.max(peak, Math.abs(v))
  return peak < SILENCE_PEAK ? 'Recording is silent' : null
}

function newTrack(id: TrackId, name: string): Track {
  return { id, name, sample: null, hits: [], mute: false, solo: false }
}

export const studio = new Studio()

// Debug handle for the browser console during development.
if (import.meta.env.DEV) (globalThis as unknown as { studio: Studio }).studio = studio
