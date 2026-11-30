// Platform-neutral data types shared by the engine and the app.
// Time is always measured in sample frames at the engine sample rate.

export type TrackId = string

export const BASE_ID: TrackId = 'base'

/** Effect parameters. Every knob is normalized 0..1 so the UI and a future native port stay simple. */
export interface FxParams {
  /** Play the trimmed sample backwards. */
  reverse: boolean
  /** Varispeed pitch: changes pitch and length together. 0.5 = original, 0..1 = -24..+24 semitones. */
  pitch: number
  /** Sample-rate reduction (sample & hold). 0 = off. */
  rate: number
  /** Bit-depth reduction. 0 = off (16 bit), 1 = 1 bit. */
  crush: number
  /** Saturating distortion. 0 = off. */
  drive: number
  /** Wavefolder. 0 = off. */
  fold: number
  /** One-knob filter. 0.5 = off, below = low-pass (closing toward 0), above = high-pass (rising toward 1). */
  filter: number
  /** Filter resonance. */
  reso: number
  /** Output level. 0.5 = unity, 1 = +6 dB. */
  level: number
}

/** The effects that are continuous knobs. */
export type FxKnob = Exclude<keyof FxParams, 'reverse'>

export const DEFAULT_FX: FxParams = { reverse: false, pitch: 0.5, rate: 0, crush: 0, drive: 0, fold: 0, filter: 0.5, reso: 0, level: 0.5 }

/** A recorded sample plus its non-destructive edits. The raw recording is never modified. */
export interface SampleData {
  raw: Float32Array
  sampleRate: number
  trimStart: number
  trimEnd: number
  fx: FxParams
}

/** Messages from the main thread to the sequencer worklet. */
export type EngineCommand =
  | { type: 'setBase'; buffer: Float32Array | null }
  | { type: 'setSample'; id: TrackId; buffer: Float32Array | null }
  | { type: 'setHits'; id: TrackId; hits: number[] }
  | { type: 'removeTrack'; id: TrackId }
  | { type: 'play' }
  | { type: 'stop' }
  | { type: 'trigger'; id: TrackId }
  /** While off, triggers only make sound; while on, they are also placed on the loop. */
  | { type: 'setInput'; enabled: boolean }
  | { type: 'deleteStart'; id: TrackId }
  | { type: 'deleteEnd'; id: TrackId }
  | { type: 'setAudible'; audible: Record<TrackId, boolean> }
  | { type: 'setLatency'; frames: number }
  /** Play a track's sound once from the start (editor). Never placed on the loop; ignores Mute/Solo. */
  | { type: 'audition'; id: TrackId }
  | { type: 'stopAudition' }
  /**
   * Base editor tap. First tap: loop from the start. A second tap before that first pass ends:
   * the loop ends at the point the player heard, and restarts.
   */
  | { type: 'tapBase' }
  /** Report the playback position of one track (the one being edited), or of none. */
  | { type: 'watch'; id: TrackId | null }

/** Messages from the sequencer worklet to the main thread. */
export type EngineEvent =
  /** A sound was started (scheduled into the output). For the base track: the loop wrapped to its start. */
  | { type: 'fired'; id: TrackId }
  /** The hit list of a track changed inside the engine (recorded or deleted in real time). */
  | { type: 'hits'; id: TrackId; hits: number[] }
  /** Playback position of the watched track, 0..1 through its rendered sample. null = not sounding. */
  | { type: 'position'; id: TrackId; progress: number | null }
  /** A tap shortened the base loop to this many frames of the rendered loop. */
  | { type: 'loopEnd'; frames: number }
