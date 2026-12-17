// Platform-neutral data types shared by the engine and the app.
// Time is always measured in sample frames at the engine sample rate.

export type TrackId = string

/** A scene is one screen of tracks. The engine keeps every scene and plays one of them at a time. */
export type SceneId = string

export const INITIAL_SCENE: SceneId = 's1'

/** The note at which a sample plays at its own pitch (middle C). Other notes play it faster or slower. */
export const ROOT_NOTE = 60
/** MIDI velocity (1..127) of a hit that has none, such as a button press. Full volume. */
export const DEFAULT_VELOCITY = 127

/** One placed note. `at` is a frame: of the loop in the engine, of the base's raw recording in the app. */
export interface Hit {
  /**
   * In the engine: frame of the whole loop (every pass of an extended scene). In the app: frame of the base's
   * raw recording within the pass named by `seg`.
   */
  at: number
  /** MIDI note number, 0..127. */
  note: number
  /** MIDI velocity, 1..127. */
  vel: number
  /**
   * How long the key was held, in frames (loop frames in the engine, raw base frames in the app). Absent when the hit
   * was placed by a button, which has no note-off. At the end of it the note's release starts (if the track has one).
   */
  len?: number
  /** App only: the pass of an extended scene the hit belongs to, 0 (or absent) = the first. */
  seg?: number
}

/** A scene can be extended to this many passes of the base loop. */
export const MAX_REPEATS = 16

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
  // The envelope (see dsp/envelope.ts). These are fractions of the sample's length, and they are played by the
  // engine for each note, not rendered into the sample.
  /** Where the rise from silence ends. 0 = no attack. */
  attack: number
  /** Where the fall to `sustain` ends. 1 = the end of the sample. */
  decay: number
  /** The level the decay falls to. 1 = no decay. */
  sustain: number
  /** Fade-out length after a note-off. 0 = off: the sample plays on to its end. */
  release: number
}

/** The effects that are continuous knobs. */
export type FxKnob = Exclude<keyof FxParams, 'reverse'>

export const DEFAULT_FX: FxParams = { reverse: false, pitch: 0.5, rate: 0, crush: 0, drive: 0, fold: 0, filter: 0.5, reso: 0, level: 0.5, attack: 0, decay: 1, sustain: 1, release: 0 }

/** A recorded sample plus its non-destructive edits. The raw recording is never modified. */
export interface SampleData {
  raw: Float32Array
  sampleRate: number
  trimStart: number
  trimEnd: number
  fx: FxParams
}

/**
 * A deck's part in the MIX screen's tempo: its own (off), the one the others follow (master), or following the master
 * (synced) with its beats in line with the master's.
 */
export type SyncMode = 'off' | 'master' | 'synced'

/** Messages from the main thread to the sequencer worklet. */
export type EngineCommand =
  | { type: 'setBase'; scene: SceneId; buffer: Float32Array | null }
  | { type: 'setSample'; scene: SceneId; id: TrackId; buffer: Float32Array | null }
  | { type: 'setHits'; scene: SceneId; id: TrackId; hits: Hit[] }
  /** The envelope of a track's notes (attack, decay, sustain, release), in frames. */
  | { type: 'setEnvelope'; scene: SceneId; id: TrackId; attack: number; decay: number; sustain: number; release: number }
  | { type: 'removeTrack'; scene: SceneId; id: TrackId }
  /** Forget every scene and stop; used before a project is loaded. */
  | { type: 'reset' }
  /** Forget a scene. The app switches to another one first, so the played scene is never removed. */
  | { type: 'removeScene'; scene: SceneId }
  /** Copy a scene (samples are shared, hits and flags copied). */
  | { type: 'dupScene'; from: SceneId; to: SceneId }
  /** Play another scene from the current playhead position. Performance commands act on the played scene. */
  | { type: 'selectScene'; scene: SceneId }
  /** The scene's loop is this many passes of the base: the base is tiled, hits cover the whole length. */
  | { type: 'setRepeats'; scene: SceneId; repeats: number }
  | { type: 'play' }
  | { type: 'stop' }
  /**
   * Play a track's sample at the pitch of `note`, as loud as `velocity`. Several notes can sound at once.
   * `live` is a note the player is playing right now: it is heard even if the track is muted (or another is soloed).
   */
  | { type: 'noteOn'; id: TrackId; note: number; velocity: number; live?: boolean }
  /** A live note was released (a key lifted): its sound fades out over the track's release time, if it has one. */
  | { type: 'noteOff'; id: TrackId; note: number }
  /** While off, notes only make sound; while on, they are also placed on the loop. */
  | { type: 'setInput'; enabled: boolean }
  | { type: 'deleteStart'; id: TrackId }
  | { type: 'deleteEnd'; id: TrackId }
  | { type: 'setAudible'; scene: SceneId; audible: Record<TrackId, boolean> }
  | { type: 'setLatency'; frames: number }
  /** The click. Its tempo comes from the base loop: four beats per loop. Sounds only while the loop plays. */
  | { type: 'setMetronome'; on: boolean }
  /** Play a track's sound once from the start (editor). Never placed on the loop; ignores Mute/Solo. */
  | { type: 'audition'; id: TrackId }
  | { type: 'stopAudition' }
  /**
   * Base editor tap. First tap: loop from the start. A second tap before that first pass ends:
   * the loop ends at the point the player heard, and restarts.
   */
  | { type: 'tapBase' }
  /** Switching sync off, or giving up being master, keeps the speed the deck has. */
  | { type: 'setSync'; mode: SyncMode }
  /** The speed of the master, or of a deck on its own: 1 = its own tempo, above 1 faster (and higher). */
  | { type: 'setSpeed'; speed: number }
  /** The sequencer is no longer needed. */
  | { type: 'dispose' }
  /** Report the playback position of one track (the one being edited), or of none. */
  | { type: 'watch'; id: TrackId | null }

/** Messages from the sequencer worklet to the main thread. */
export type EngineEvent =
  /** A sound was started (scheduled into the output). For the base track: the loop wrapped to its start. */
  | { type: 'fired'; id: TrackId }
  /** The hit list of a track changed inside the engine (recorded or deleted in real time). */
  | { type: 'hits'; scene: SceneId; id: TrackId; hits: Hit[] }
  /** Playback position of the watched track, 0..1 through its rendered sample. null = not sounding. */
  | { type: 'position'; id: TrackId; progress: number | null }
  /** Where the loop is, 0..1 through the base loop, about 60 times a second while it plays. null = stopped or no base. */
  | { type: 'loop'; progress: number | null }
  /** The loop has come round to its start, whether or not the base is heard. */
  | { type: 'loopStart' }
  /** The speed the deck plays at has changed. */
  | { type: 'rate'; rate: number }
  /** A tap shortened the base loop to this many frames of the rendered loop. */
  | { type: 'loopEnd'; scene: SceneId; frames: number }
