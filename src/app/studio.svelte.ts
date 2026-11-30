// App state and actions. Components read state from here and call its methods; only this file talks to the engine.

import { AudioEngine } from '../engine/AudioEngine'
import { renderSample } from '../engine/dsp/effects'
import { BASE_ID, DEFAULT_FX, type EngineEvent, type FxParams, type SampleData, type TrackId } from '../engine/types'

export interface Track {
  id: TrackId
  name: string
  sample: SampleData | null
  /**
   * Hit positions in frames of the base's raw recording (not of the trimmed loop),
   * so trimming the base keeps every hit locked to the same moment in the base audio.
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
  recordingId = $state<TrackId | null>(null)
  editingId = $state<TrackId | null>(null)
  /** Increments each time a track sounds; the LED watches it. */
  flashes = $state<Record<TrackId, number>>({})
  latencyOffsetMs = $state(0)
  error = $state<string | null>(null)

  private nextNumber = 1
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
    if (ev.type === 'fired') {
      // Light the LED when the sound reaches the ear, not when the engine schedules it.
      const delay = this.engine?.outputLatencyMs ?? 0
      setTimeout(() => {
        this.flashes[ev.id] = (this.flashes[ev.id] ?? 0) + 1
      }, delay)
    } else if (ev.type === 'hits') {
      const t = this.find(ev.id)
      if (!t) return
      // The engine only knows the hits inside the loop, in loop frames.
      const { start, end } = this.baseRange()
      const outside = t.hits.filter((h) => h < start || h >= end)
      t.hits = [...outside, ...ev.hits.map((h) => h + start)]
    }
  }

  /** The part of the base's raw recording that currently forms the loop. */
  private baseRange(): { start: number; end: number } {
    const s = this.base.sample
    return s ? { start: s.trimStart, end: s.trimEnd } : { start: 0, end: 0 }
  }

  /** Convert a track's hits to loop frames for the engine, dropping those outside the trim. */
  private loopHits(t: Track): number[] {
    const { start, end } = this.baseRange()
    return t.hits.filter((h) => h >= start && h < end).map((h) => h - start)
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

  addTrack() {
    if (!this.hasBase) return
    const n = this.nextNumber++
    const t = newTrack(`t${n}`, `T${n}`)
    this.tracks.push(t)
    this.syncAudible()
  }

  removeTrack(id: TrackId) {
    if (id === BASE_ID) return
    if (this.recordingId === id) void this.toggleRecord(id)
    this.engine?.removeTrack(id)
    this.tracks = this.tracks.filter((t) => t.id !== id)
    if (this.editingId === id) this.editingId = null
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
    this.engine?.setAudible(audible)
  }

  // --- Performing --------------------------------------------------------

  trigger(id: TrackId) {
    this.engine?.trigger(id)
  }
  deleteStart(id: TrackId) {
    this.engine?.deleteStart(id)
  }
  deleteEnd(id: TrackId) {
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
      if (!t || raw.length < MIN_RECORDING_SEC * engine.sampleRate) return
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
    if (this.find(id)?.sample) this.editingId = id
  }

  closeEditor() {
    this.engine?.stopPreview()
    this.editingId = null
  }

  setTrim(id: TrackId, trimStart: number, trimEnd: number) {
    const t = this.find(id)
    if (!t?.sample) return
    t.sample.trimStart = trimStart
    t.sample.trimEnd = trimEnd
    this.schedulePush(id)
  }

  setFx(id: TrackId, key: keyof FxParams, value: number) {
    const t = this.find(id)
    if (!t?.sample) return
    t.sample.fx[key] = value
    this.schedulePush(id)
  }

  preview(id: TrackId) {
    const t = this.find(id)
    if (t?.sample) this.engine?.previewBuffer(renderSample(t.sample))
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

function newTrack(id: TrackId, name: string): Track {
  return { id, name, sample: null, hits: [], mute: false, solo: false }
}

export const studio = new Studio()

// Debug handle for the browser console during development.
if (import.meta.env.DEV) (globalThis as unknown as { studio: Studio }).studio = studio
