// Platform-neutral data types shared by the engine and the app.
// Time is always measured in sample frames at the engine sample rate.

export type TrackId = string

export const BASE_ID: TrackId = 'base'

/** Effect parameters. Every value is normalized 0..1 so the UI and a future native port stay simple. */
export interface FxParams {
  /** Sample-rate reduction (sample & hold). 0 = off. */
  rate: number
  /** Bit-depth reduction. 0 = off (16 bit), 1 = 1 bit. */
  crush: number
  /** Saturating distortion. 0 = off. */
  drive: number
  /** Wavefolder. 0 = off. */
  fold: number
  /** Output level. 0.5 = unity, 1 = +6 dB. */
  level: number
}

export const DEFAULT_FX: FxParams = { rate: 0, crush: 0, drive: 0, fold: 0, level: 0.5 }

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
  | { type: 'deleteStart'; id: TrackId }
  | { type: 'deleteEnd'; id: TrackId }
  | { type: 'setAudible'; audible: Record<TrackId, boolean> }
  | { type: 'setLatency'; frames: number }

/** Messages from the sequencer worklet to the main thread. */
export type EngineEvent =
  /** A sound was started (scheduled into the output). For the base track: the loop wrapped to its start. */
  | { type: 'fired'; id: TrackId }
  /** The hit list of a track changed inside the engine (recorded or deleted in real time). */
  | { type: 'hits'; id: TrackId; hits: number[] }
