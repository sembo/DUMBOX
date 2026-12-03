// Mono WAV files for the samples inside a project.

/** 32-bit float, so a saved recording comes back bit for bit. */
export function encodeWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 4
  const out = new Uint8Array(12 + 24 + 12 + 8 + dataBytes)
  const view = new DataView(out.buffer)
  const tag = (at: number, text: string) => [...text].forEach((c, i) => (out[at + i] = c.charCodeAt(0)))

  tag(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 3, true) // IEEE float
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 32, true)
  tag(36, 'fact')
  view.setUint32(40, 4, true)
  view.setUint32(44, samples.length, true)
  tag(48, 'data')
  view.setUint32(52, dataBytes, true)
  for (let i = 0; i < samples.length; i++) view.setFloat32(56 + i * 4, samples[i], true)
  return out
}

/** 24-bit PCM, which every sampler and DAW reads. Samples beyond full scale are clipped. */
export function encodeWavPcm24(samples: Float32Array, sampleRate: number): Uint8Array {
  const dataBytes = samples.length * 3
  const out = new Uint8Array(44 + dataBytes)
  const view = new DataView(out.buffer)
  const tag = (at: number, text: string) => [...text].forEach((c, i) => (out[at + i] = c.charCodeAt(0)))

  tag(0, 'RIFF')
  view.setUint32(4, out.length - 8, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true) // PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 3, true)
  view.setUint16(32, 3, true)
  view.setUint16(34, 24, true)
  tag(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) {
    const v = Math.round(Math.max(-1, Math.min(1, samples[i])) * 8388607)
    const at = 44 + i * 3
    out[at] = v & 0xff
    out[at + 1] = (v >> 8) & 0xff
    out[at + 2] = (v >> 16) & 0xff
  }
  return out
}

/** Reads PCM (16/24/32 bit) and 32-bit float WAV files; several channels are averaged to mono. */
export function decodeWav(bytes: Uint8Array): { samples: Float32Array; sampleRate: number } {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const tag = (at: number) => String.fromCharCode(...bytes.subarray(at, at + 4))
  if (bytes.length < 12 || tag(0) !== 'RIFF' || tag(8) !== 'WAVE') throw new Error('not a WAV file')

  let format = 0
  let channels = 0
  let sampleRate = 0
  let bits = 0
  let data: Uint8Array | null = null
  for (let at = 12; at + 8 <= bytes.length; ) {
    const size = view.getUint32(at + 4, true)
    const body = at + 8
    if (tag(at) === 'fmt ') {
      format = view.getUint16(body, true)
      channels = view.getUint16(body + 2, true)
      sampleRate = view.getUint32(body + 4, true)
      bits = view.getUint16(body + 14, true)
      // "Extensible" files keep the real format in the sub-format field.
      if (format === 0xfffe && size >= 26) format = view.getUint16(body + 24, true)
    } else if (tag(at) === 'data') {
      data = bytes.subarray(body, Math.min(body + size, bytes.length))
    }
    at = body + size + (size & 1)
  }
  if (!data || channels < 1 || sampleRate < 1) throw new Error('damaged WAV file')

  const bytesPer = bits / 8
  const frames = Math.floor(data.length / (bytesPer * channels))
  const dv = new DataView(data.buffer, data.byteOffset, data.byteLength)
  const read = (at: number): number => {
    if (format === 3 && bits === 32) return dv.getFloat32(at, true)
    if (format === 1 && bits === 16) return dv.getInt16(at, true) / 32768
    if (format === 1 && bits === 24) return (((dv.getUint8(at + 2) << 16) | (dv.getUint8(at + 1) << 8) | dv.getUint8(at)) << 8 >> 8) / 8388608
    if (format === 1 && bits === 32) return dv.getInt32(at, true) / 2147483648
    throw new Error(`unsupported WAV format (${format}, ${bits} bit)`)
  }
  const samples = new Float32Array(frames)
  for (let i = 0; i < frames; i++) {
    let sum = 0
    for (let c = 0; c < channels; c++) sum += read((i * channels + c) * bytesPer)
    samples[i] = sum / channels
  }
  return { samples, sampleRate }
}
