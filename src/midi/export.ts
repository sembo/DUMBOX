// Standard MIDI File (format 1) writer. Pure data in, bytes out: no browser or engine types.
// A pass of the loop becomes one bar of 4/4 (an extended scene has several bars). DUMBOX has no tempo setting; the metronome counts four beats
// per base loop, so the file's tempo is whatever makes four beats last as long as the loop.

const PPQ = 480
const BEATS = 4
const LOOP_TICKS = PPQ * BEATS
/** Length of a placed note that has no recorded length (placed by a button): a sixteenth. */
const NOTE_TICKS = PPQ / 4
/** Channel 10 (index 9) is the drum channel; these notes are pitched, so it is left out. */
const CHANNELS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15]

export interface MidiNote {
  /** Frame within the whole loop (every bar), 0 <= at < bars * loopFrames. */
  at: number
  /** MIDI note number, 0..127. */
  note: number
  /** MIDI velocity, 1..127. */
  vel: number
  /** How long the key was held, in frames. Absent = a short trigger. */
  len?: number
}

export interface MidiTrack {
  name: string
  /** The base plays every bar: it is written as one note held for each bar. */
  isBase: boolean
  notes: MidiNote[]
}

export interface MidiExport {
  /** Name of the file's first (tempo) track. */
  title: string
  /** Frames in one pass of the loop (one bar). */
  loopFrames: number
  /** Passes of the loop (bars). */
  bars: number
  sampleRate: number
  tracks: MidiTrack[]
}

/** Tempo in beats per minute for a loop that lasts `loopSeconds` and counts four beats. */
export function tempoOf(loopSeconds: number): number {
  return (60 * BEATS) / loopSeconds
}

interface Event {
  tick: number
  /** Note-offs sort before note-ons at the same tick, so a repeated note is cleanly re-struck. */
  order: number
  bytes: number[]
}

export function encodeMidi(m: MidiExport): Uint8Array {
  const loopSeconds = m.loopFrames / m.sampleRate
  const microsPerBeat = Math.min(0xffffff, Math.max(1, Math.round((loopSeconds / BEATS) * 1e6)))

  const conductor: number[] = [
    ...delta(0),
    ...meta(0x03, text(m.title)),
    ...delta(0),
    ...meta(0x51, [(microsPerBeat >> 16) & 0xff, (microsPerBeat >> 8) & 0xff, microsPerBeat & 0xff]),
    // 4/4, 24 clocks per click, 8 thirty-seconds per quarter.
    ...delta(0),
    ...meta(0x58, [BEATS, 2, 24, 8]),
    ...delta(0),
    ...meta(0x2f, []),
  ]

  const chunks = [trackChunk(conductor)]
  m.tracks.forEach((t, i) => chunks.push(trackChunk(noteTrack(t, CHANNELS[i % CHANNELS.length], m.loopFrames, m.bars))))

  const header = [...ascii('MThd'), ...u32(6), ...u16(1), ...u16(chunks.length), ...u16(PPQ)]
  return Uint8Array.from([...header, ...chunks.flat()])
}

function noteTrack(t: MidiTrack, channel: number, loopFrames: number, bars: number): number[] {
  const total = LOOP_TICKS * bars
  const events: Event[] = [{ tick: 0, order: 0, bytes: meta(0x03, text(t.name)) }]
  const on = 0x90 | channel
  const off = 0x80 | channel

  if (t.isBase) {
    for (let bar = 0; bar < bars; bar++) {
      events.push({ tick: bar * LOOP_TICKS, order: 2, bytes: [on, 60, 127] })
      events.push({ tick: (bar + 1) * LOOP_TICKS, order: 1, bytes: [off, 60, 0] })
    }
  } else {
    const placed = t.notes
      .map((n) => ({ ...n, tick: Math.min(total - 1, Math.max(0, Math.round((n.at / loopFrames) * LOOP_TICKS))) }))
      .sort((a, b) => a.tick - b.tick)
    // The note lasts as long as the key was held (a sixteenth if that is not known), and ends at the next hit of the same
    // note if that comes sooner, or at the end of the loop.
    const lastOfNote = new Map<number, number>()
    const length: number[] = []
    for (let i = placed.length - 1; i >= 0; i--) {
      const next = lastOfNote.get(placed[i].note)
      const held = placed[i].len ? Math.max(1, Math.round((placed[i].len! / loopFrames) * LOOP_TICKS)) : NOTE_TICKS
      length[i] = next === undefined ? held : Math.min(held, next - placed[i].tick)
      lastOfNote.set(placed[i].note, placed[i].tick)
    }
    placed.forEach((n, i) => {
      if (length[i] <= 0) return // two hits of one note on the same tick: only one is kept
      const note = clamp(n.note, 0, 127)
      events.push({ tick: n.tick, order: 2, bytes: [on, note, clamp(n.vel, 1, 127)] })
      events.push({ tick: Math.min(total, n.tick + length[i]), order: 1, bytes: [off, note, 0] })
    })
  }

  events.sort((a, b) => a.tick - b.tick || a.order - b.order)
  const out: number[] = []
  let at = 0
  for (const e of events) {
    out.push(...delta(e.tick - at), ...e.bytes)
    at = e.tick
  }
  out.push(...delta(0), ...meta(0x2f, []))
  return out
}

function trackChunk(data: number[]): number[] {
  return [...ascii('MTrk'), ...u32(data.length), ...data]
}

const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, Math.round(n)))
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))
const text = (s: string) => [...new TextEncoder().encode(s)]
const u16 = (n: number) => [(n >> 8) & 0xff, n & 0xff]
const u32 = (n: number) => [(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]

/** A meta event. The length is a variable-length number, as for delta times. */
function meta(type: number, data: number[]): number[] {
  return [0xff, type, ...vlq(data.length), ...data]
}

const delta = (ticks: number) => vlq(ticks)

/** Variable-length quantity: 7 bits per byte, the high bit set on all but the last. */
function vlq(value: number): number[] {
  let v = Math.max(0, Math.round(value))
  const bytes = [v & 0x7f]
  while ((v >>= 7) > 0) bytes.unshift((v & 0x7f) | 0x80)
  return bytes
}
