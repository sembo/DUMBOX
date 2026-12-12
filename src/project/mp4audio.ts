// The sound of a video, for the browsers that cannot decode a video file as audio (Safari on an iPhone refuses a .MOV
// from the camera). Reads the QuickTime / MP4 structure, takes the AAC audio track and returns it as a plain AAC
// stream (ADTS), which every browser can decode. Only the audio is read from the file, never the video.

/** Audio object types that a plain ADTS stream can carry (AAC Main, LC, SSR, LTP). SBR / HE-AAC needs more than this. */
const SUPPORTED_OBJECT_TYPES = new Set([1, 2, 3, 4])
const SAMPLE_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350]

/** Files that may be videos: by their type or name. */
export function looksLikeVideo(file: File): boolean {
  return file.type.startsWith('video/') || /\.(mov|mp4|m4v|3gp)$/i.test(file.name)
}

interface Box {
  type: string
  /** First byte of the content, after the header. */
  body: number
  end: number
}

const fourCC = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3])

/** The boxes lying side by side between `from` and `to`. */
function* boxesIn(b: Uint8Array, from: number, to: number): Generator<Box> {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  for (let at = from; at + 8 <= to; ) {
    let size = view.getUint32(at)
    let header = 8
    if (size === 1) {
      if (at + 16 > to) return
      size = view.getUint32(at + 8) * 2 ** 32 + view.getUint32(at + 12)
      header = 16
    } else if (size === 0) {
      size = to - at
    }
    if (size < header) return
    yield { type: fourCC(b, at + 4), body: at + header, end: Math.min(at + size, to) }
    at += size
  }
}

function child(b: Uint8Array, parent: Box, type: string, skip = 0): Box | undefined {
  for (const box of boxesIn(b, parent.body + skip, parent.end)) if (box.type === type) return box
  return undefined
}

function path(b: Uint8Array, parent: Box, ...types: string[]): Box | undefined {
  let box: Box | undefined = parent
  for (const type of types) {
    box = box && child(b, box, type)
  }
  return box
}

/** The AudioSpecificConfig inside an esds box: what kind of AAC, at which rate, with how many channels. */
function audioConfig(b: Uint8Array, esds: Box): { objectType: number; rateIndex: number; channels: number } | null {
  let at = esds.body + 4 // version and flags
  // Descriptors: a tag, a length (7 bits per byte, the high bit says more follow), then the content.
  const readLength = () => {
    let length = 0
    for (let i = 0; i < 4 && at < esds.end; i++) {
      const byte = b[at++]
      length = (length << 7) | (byte & 0x7f)
      if (!(byte & 0x80)) break
    }
    return length
  }
  while (at < esds.end) {
    const tag = b[at++]
    readLength()
    if (tag === 0x03) at += 3 // ES descriptor: id and flags (no dependency, URL or OCR parts are used here)
    else if (tag === 0x04) at += 13 // decoder config: object type, stream type, buffer size, bit rates
    else if (tag === 0x05) {
      // 5 bits of object type, 4 of rate index and 4 of channel layout: the first 13 bits of the descriptor.
      const bits = (b[at] << 8) | b[at + 1]
      return { objectType: bits >> 11, rateIndex: (bits >> 7) & 0xf, channels: (bits >> 3) & 0xf }
    } else return null
  }
  return null
}

interface AudioTrack {
  objectType: number
  rateIndex: number
  channels: number
  sizes: number[]
  /** Where each chunk of samples starts in the file, and how many samples it holds. */
  chunks: { offset: number; samples: number }[]
}

/** The first AAC track of a `moov` box, or null. */
function findAudioTrack(b: Uint8Array, moov: Box): AudioTrack | null {
  for (const trak of boxesIn(b, moov.body, moov.end)) {
    if (trak.type !== 'trak') continue
    const hdlr = path(b, trak, 'mdia', 'hdlr')
    if (!hdlr || fourCC(b, hdlr.body + 8) !== 'soun') continue
    const stbl = path(b, trak, 'mdia', 'minf', 'stbl')
    const stsd = stbl && child(b, stbl, 'stsd')
    if (!stbl || !stsd) continue
    const view = new DataView(b.buffer, b.byteOffset, b.byteLength)

    // The first sample description: it must be "mp4a", with an esds box somewhere inside.
    const entry = [...boxesIn(b, stsd.body + 8, stsd.end)][0]
    if (!entry || entry.type !== 'mp4a') continue
    const version = view.getUint16(entry.body + 8)
    const esdsParent: Box = { type: 'mp4a', body: entry.body, end: entry.end }
    // QuickTime's newer sound descriptions carry 16 more bytes (version 1) before their child boxes.
    let esds = child(b, esdsParent, 'esds', 28 + (version === 1 ? 16 : 0))
    if (!esds) {
      const wave = child(b, esdsParent, 'wave', 28 + (version === 1 ? 16 : 0))
      esds = wave && child(b, wave, 'esds')
    }
    const config = esds && audioConfig(b, esds)
    if (!config || !SUPPORTED_OBJECT_TYPES.has(config.objectType) || config.rateIndex >= SAMPLE_RATES.length) continue

    const stsz = child(b, stbl, 'stsz')
    const stsc = child(b, stbl, 'stsc')
    const stco = child(b, stbl, 'stco')
    const co64 = child(b, stbl, 'co64')
    if (!stsz || !stsc || !(stco || co64)) continue

    const fixed = view.getUint32(stsz.body + 4)
    const count = view.getUint32(stsz.body + 8)
    const sizes = new Array<number>(count)
    for (let i = 0; i < count; i++) sizes[i] = fixed || view.getUint32(stsz.body + 12 + i * 4)

    const runs: { first: number; samples: number }[] = []
    const runCount = view.getUint32(stsc.body + 4)
    for (let i = 0; i < runCount; i++) {
      runs.push({ first: view.getUint32(stsc.body + 8 + i * 12), samples: view.getUint32(stsc.body + 12 + i * 12) })
    }

    const chunkBox = (stco ?? co64)!
    const chunkCount = view.getUint32(chunkBox.body + 4)
    const chunks: AudioTrack['chunks'] = []
    let run = 0
    for (let i = 0; i < chunkCount; i++) {
      while (run + 1 < runs.length && runs[run + 1].first <= i + 1) run++
      const offset = stco
        ? view.getUint32(chunkBox.body + 8 + i * 4)
        : view.getUint32(chunkBox.body + 8 + i * 8) * 2 ** 32 + view.getUint32(chunkBox.body + 12 + i * 8)
      chunks.push({ offset, samples: runs[run]?.samples ?? 0 })
    }
    return { ...config, sizes, chunks }
  }
  return null
}

/**
 * The audio of an MP4 / QuickTime file as an AAC (ADTS) stream, or null if the file has no AAC audio or is not
 * a file of this kind. Reads the file's table of contents and then only the audio pieces.
 */
export async function extractAac(file: Blob): Promise<{ adts: Uint8Array; sampleRate: number } | null> {
  // Find the `moov` box, which holds the table of contents, by hopping over the boxes (the video data is skipped).
  let moov: Uint8Array | null = null
  for (let at = 0; at + 8 <= file.size; ) {
    const head = new Uint8Array(await file.slice(at, at + 16).arrayBuffer())
    if (head.length < 8) return null
    const view = new DataView(head.buffer)
    let size = view.getUint32(0)
    let header = 8
    if (size === 1 && head.length >= 16) {
      size = view.getUint32(8) * 2 ** 32 + view.getUint32(12)
      header = 16
    } else if (size === 0) {
      size = file.size - at
    }
    if (size < header) return null
    const type = fourCC(head, 4)
    if (at === 0 && !/^(ftyp|moov|mdat|wide|free|skip|pnot)$/.test(type)) return null
    if (type === 'moov') {
      moov = new Uint8Array(await file.slice(at + header, at + size).arrayBuffer())
      break
    }
    at += size
  }
  if (!moov) return null

  const track = findAudioTrack(moov, { type: 'moov', body: 0, end: moov.length })
  if (!track || track.sizes.length === 0) return null

  const { objectType, rateIndex, channels, sizes, chunks } = track
  let total = 0
  for (const size of sizes) total += 7 + size
  const out = new Uint8Array(total)
  let at = 0
  let sample = 0
  for (const chunk of chunks) {
    const first = sample
    let bytes = 0
    for (let i = 0; i < chunk.samples && sample < sizes.length; i++) bytes += sizes[sample++]
    if (bytes === 0) continue
    const data = new Uint8Array(await file.slice(chunk.offset, chunk.offset + bytes).arrayBuffer())
    if (data.length < bytes) return null
    let from = 0
    for (let i = first; i < sample; i++) {
      const length = 7 + sizes[i]
      // The ADTS header: sync word, MPEG-4 AAC, no CRC, the profile, rate and channels, and the frame's length.
      out[at] = 0xff
      out[at + 1] = 0xf1
      out[at + 2] = ((objectType - 1) << 6) | (rateIndex << 2) | (channels >> 2)
      out[at + 3] = ((channels & 3) << 6) | (length >> 11)
      out[at + 4] = (length >> 3) & 0xff
      out[at + 5] = ((length & 7) << 5) | 0x1f
      out[at + 6] = 0xfc
      out.set(data.subarray(from, from + sizes[i]), at + 7)
      from += sizes[i]
      at += length
    }
  }
  return { adts: at === total ? out : out.subarray(0, at), sampleRate: SAMPLE_RATES[rateIndex] }
}

/** Frames of silence an AAC decoder produces first, while it warms up. Files carry a note to skip them; this stream does not. */
export const AAC_PRIMING_FRAMES = 1024
