// The project file: one ZIP holding project.json (structure, names, hits, edits) and one WAV per recording (and one picture per track circle that has one).
// Platform neutral on purpose, so a native version can read and write the same files.
// Hit positions are frames of the base's raw recording (not of the trimmed loop), at the recording's own sample rate.

import { BASE_ID, DEFAULT_FX, DEFAULT_VELOCITY, MAX_REPEATS, ROOT_NOTE, type FxParams, type Hit } from '../engine/types'
import type { TrackIcon } from './icon'
import { decodeWav, encodeWav } from './wav'
import { readZip, writeZip, type ZipEntry } from './zip'

export interface ProjectSample {
  raw: Float32Array
  sampleRate: number
  trimStart: number
  trimEnd: number
  fx: FxParams
}

export interface ProjectTrack {
  id: string
  name: string
  mute: boolean
  solo: boolean
  hits: Hit[]
  sample: ProjectSample | null
  /** The picture on the track's circle, if the player chose one. */
  icon: TrackIcon | null
}

export interface ProjectScene {
  id: string
  selectedId: string
  /** Passes of the base the scene's loop lasts. */
  repeats: number
  tracks: ProjectTrack[]
}

export interface Project {
  sceneId: string
  scenes: ProjectScene[]
}

// The identifier inside the file. It predates the app's rename and stays, so files saved earlier still open.
const FORMAT = 'drumbox-project'
/**
 * Raise when the file layout changes in a way older readers cannot handle.
 * 2: a hit is { at, note, vel } instead of just its position.
 * 3: a scene has `repeats` (passes of the base), and a hit in a later pass has `seg`.
 */
const VERSION = 4

export function encodeProject(project: Project): Uint8Array {
  const audio: ZipEntry[] = []
  const fileOf = new Map<Float32Array, string>()
  // A recording shared by several scenes (a duplicated scene) is stored once.
  const store = (s: ProjectSample): string => {
    let file = fileOf.get(s.raw)
    if (!file) {
      file = `audio/${String(fileOf.size + 1).padStart(3, '0')}.wav`
      fileOf.set(s.raw, file)
      audio.push({ name: file, data: encodeWav(s.raw, s.sampleRate) })
    }
    return file
  }

  // Pictures likewise: a duplicated scene keeps pointing at the same one.
  const iconFileOf = new Map<Uint8Array, string>()
  const storeIcon = (icon: TrackIcon): string => {
    let file = iconFileOf.get(icon.bytes)
    if (!file) {
      file = `icons/${String(iconFileOf.size + 1).padStart(3, '0')}.${icon.mime === 'image/png' ? 'png' : 'jpg'}`
      iconFileOf.set(icon.bytes, file)
      audio.push({ name: file, data: icon.bytes })
    }
    return file
  }

  const doc = {
    format: FORMAT,
    version: VERSION,
    sceneId: project.sceneId,
    scenes: project.scenes.map((sc) => ({
      id: sc.id,
      selectedId: sc.selectedId,
      repeats: sc.repeats,
      tracks: sc.tracks.map((t) => ({
        id: t.id,
        name: t.name,
        mute: t.mute,
        solo: t.solo,
        hits: t.hits.map((h) => ({ at: h.at, note: h.note, vel: h.vel, ...(h.len ? { len: h.len } : {}), ...(h.seg ? { seg: h.seg } : {}) })),
        sample: t.sample && {
          file: store(t.sample),
          trimStart: t.sample.trimStart,
          trimEnd: t.sample.trimEnd,
          fx: { ...t.sample.fx },
        },
        ...(t.icon ? { icon: storeIcon(t.icon) } : {}),
      })),
    })),
  }
  const json = new TextEncoder().encode(JSON.stringify(doc, null, 1))
  return writeZip([{ name: 'project.json', data: json }, ...audio])
}

type Json = Record<string, unknown>

function fail(message: string): never {
  throw new Error(message)
}
function obj(v: unknown, what: string): Json {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Json) : fail(`${what} is missing`)
}
function list(v: unknown, what: string): unknown[] {
  return Array.isArray(v) ? v : fail(`${what} is missing`)
}
function text(v: unknown, what: string): string {
  return typeof v === 'string' && v ? v : fail(`${what} is missing`)
}
function number(v: unknown, what: string): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : fail(`${what} is not a number`)
}

/** Settings from a file, with anything missing or invalid replaced by the default (older files lack newer effects). */
function readFx(v: unknown): FxParams {
  const saved = typeof v === 'object' && v !== null ? (v as Json) : {}
  const fx: Record<string, number | boolean> = { ...DEFAULT_FX }
  for (const [key, fallback] of Object.entries(DEFAULT_FX)) {
    const value = saved[key]
    if (typeof value === typeof fallback && (typeof value !== 'number' || Number.isFinite(value))) fx[key] = value as number | boolean
  }
  return fx as unknown as FxParams
}

/** A track's picture from a file. A missing or unreadable one only costs the picture, not the project. */
function readIcon(v: unknown, files: Map<string, Uint8Array>, known: Map<string, TrackIcon>): TrackIcon | null {
  if (typeof v !== 'string') return null
  const have = known.get(v)
  if (have) return have
  const bytes = files.get(v)
  if (!bytes || bytes.length === 0) return null
  const icon: TrackIcon = { bytes, mime: /\.png$/i.test(v) ? 'image/png' : 'image/jpeg' }
  known.set(v, icon)
  return icon
}

/** A hit from a file. Version 1 files hold just the position, as a number. */
function readHit(v: unknown): Hit {
  if (typeof v === 'number') return { at: number(v, 'hit'), note: ROOT_NOTE, vel: DEFAULT_VELOCITY }
  const h = obj(v, 'hit')
  const whole = (x: unknown, lo: number, hi: number, fallback: number) =>
    typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : fallback
  const seg = whole(h.seg, 0, MAX_REPEATS - 1, 0)
  const len = typeof h.len === 'number' && Number.isFinite(h.len) && h.len > 0 ? h.len : 0
  return {
    at: number(h.at, 'hit position'),
    note: whole(h.note, 0, 127, ROOT_NOTE),
    vel: whole(h.vel, 1, 127, DEFAULT_VELOCITY),
    ...(len ? { len } : {}),
    ...(seg > 0 ? { seg } : {}),
  }
}

export async function decodeProject(bytes: Uint8Array): Promise<Project> {
  // A cloud drive can keep the name of a file whose contents never arrived.
  if (bytes.length === 0) fail('the file is empty (0 bytes): saving, copying or syncing it did not finish')
  let files: Map<string, Uint8Array>
  try {
    files = await readZip(bytes)
  } catch (e) {
    throw new Error(`not a DUMBOX project (${e instanceof Error ? e.message : e})`)
  }
  const jsonBytes = files.get('project.json') ?? fail('not a DUMBOX project (no project.json)')
  let doc: Json
  try {
    doc = obj(JSON.parse(new TextDecoder().decode(jsonBytes)), 'project')
  } catch {
    throw new Error('project.json is damaged')
  }
  if (doc.format !== FORMAT) fail('not a DUMBOX project')
  if (number(doc.version, 'version') > VERSION) fail('made by a newer version of DUMBOX')

  const recordings = new Map<string, { samples: Float32Array; sampleRate: number }>()
  const recording = (file: string) => {
    let r = recordings.get(file)
    if (!r) {
      const bytes = files.get(file) ?? fail(`${file} is missing`)
      r = decodeWav(bytes)
      recordings.set(file, r)
    }
    return r
  }

  const icons = new Map<string, TrackIcon>()
  const scenes: ProjectScene[] = list(doc.scenes, 'scenes').map((rawScene) => {
    const sc = obj(rawScene, 'scene')
    const tracks: ProjectTrack[] = list(sc.tracks, 'tracks').map((rawTrack) => {
      const t = obj(rawTrack, 'track')
      let sample: ProjectSample | null = null
      if (t.sample) {
        const s = obj(t.sample, 'sample')
        const { samples, sampleRate } = recording(text(s.file, 'sample file'))
        const trimStart = Math.min(Math.max(0, Math.round(number(s.trimStart, 'trimStart'))), samples.length - 1)
        const trimEnd = Math.min(Math.max(trimStart + 1, Math.round(number(s.trimEnd, 'trimEnd'))), samples.length)
        sample = { raw: samples, sampleRate, trimStart, trimEnd, fx: readFx(s.fx) }
      }
      return {
        id: text(t.id, 'track id'),
        name: text(t.name, 'track name'),
        mute: t.mute === true,
        solo: t.solo === true,
        hits: list(t.hits ?? [], 'hits').map(readHit),
        sample,
        icon: readIcon(t.icon, files, icons),
      }
    })
    if (tracks[0]?.id !== BASE_ID) fail('a scene does not start with the base')
    if (new Set(tracks.map((t) => t.id)).size !== tracks.length) fail('a scene has two tracks with the same id')
    const selected = typeof sc.selectedId === 'string' ? sc.selectedId : BASE_ID
    // Older files have no repeats: one pass. A hit in a pass the scene does not have could never sound, so it is dropped.
    const repeats =
      typeof sc.repeats === 'number' && Number.isFinite(sc.repeats) ? Math.min(MAX_REPEATS, Math.max(1, Math.round(sc.repeats))) : 1
    for (const t of tracks) t.hits = t.hits.filter((h) => (h.seg ?? 0) < repeats)
    return {
      id: text(sc.id, 'scene id'),
      selectedId: tracks.some((t) => t.id === selected) ? selected : BASE_ID,
      repeats,
      tracks,
    }
  })
  if (scenes.length === 0) fail('the project has no scenes')
  if (new Set(scenes.map((s) => s.id)).size !== scenes.length) fail('two scenes have the same id')
  const sceneId = typeof doc.sceneId === 'string' && scenes.some((s) => s.id === doc.sceneId) ? doc.sceneId : scenes[0].id
  return { sceneId, scenes }
}
