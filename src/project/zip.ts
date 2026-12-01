// A minimal ZIP reader/writer, so a project is one ordinary file that other tools can open.
// Writes uncompressed ("stored") entries; reads stored and deflated ones.

export interface ZipEntry {
  name: string
  data: Uint8Array
}

const crcTable = new Uint32Array(256).map((_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff
  for (const byte of data) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

const LOCAL = 0x04034b50
const CENTRAL = 0x02014b50
const END = 0x06054b50
const UTF8_NAMES = 0x0800

export function writeZip(entries: ZipEntry[]): Uint8Array {
  const encoder = new TextEncoder()
  const now = new Date()
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)
  const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()

  const named = entries.map((e) => ({ ...e, nameBytes: encoder.encode(e.name), crc: crc32(e.data) }))
  const localSize = named.reduce((n, e) => n + 30 + e.nameBytes.length + e.data.length, 0)
  const centralSize = named.reduce((n, e) => n + 46 + e.nameBytes.length, 0)
  const out = new Uint8Array(localSize + centralSize + 22)
  const view = new DataView(out.buffer)

  let at = 0
  const offsets: number[] = []
  for (const e of named) {
    offsets.push(at)
    view.setUint32(at, LOCAL, true)
    view.setUint16(at + 4, 20, true) // version needed
    view.setUint16(at + 6, UTF8_NAMES, true)
    view.setUint16(at + 8, 0, true) // stored
    view.setUint16(at + 10, dosTime, true)
    view.setUint16(at + 12, dosDate, true)
    view.setUint32(at + 14, e.crc, true)
    view.setUint32(at + 18, e.data.length, true)
    view.setUint32(at + 22, e.data.length, true)
    view.setUint16(at + 26, e.nameBytes.length, true)
    view.setUint16(at + 28, 0, true) // extra
    out.set(e.nameBytes, at + 30)
    out.set(e.data, at + 30 + e.nameBytes.length)
    at += 30 + e.nameBytes.length + e.data.length
  }

  const centralStart = at
  named.forEach((e, i) => {
    view.setUint32(at, CENTRAL, true)
    view.setUint16(at + 4, 20, true) // version made by
    view.setUint16(at + 6, 20, true) // version needed
    view.setUint16(at + 8, UTF8_NAMES, true)
    view.setUint16(at + 10, 0, true)
    view.setUint16(at + 12, dosTime, true)
    view.setUint16(at + 14, dosDate, true)
    view.setUint32(at + 16, e.crc, true)
    view.setUint32(at + 20, e.data.length, true)
    view.setUint32(at + 24, e.data.length, true)
    view.setUint16(at + 28, e.nameBytes.length, true)
    // extra, comment, disk, internal and external attributes stay 0
    view.setUint32(at + 42, offsets[i], true)
    out.set(e.nameBytes, at + 46)
    at += 46 + e.nameBytes.length
  })

  view.setUint32(at, END, true)
  view.setUint16(at + 8, named.length, true)
  view.setUint16(at + 10, named.length, true)
  view.setUint32(at + 12, centralSize, true)
  view.setUint32(at + 16, centralStart, true)
  return out
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([new Uint8Array(data)]).stream().pipeThrough(new DecompressionStream('deflate-raw'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

/** All files in a ZIP, by name. Throws if the data is not a ZIP this reader understands. */
export async function readZip(bytes: Uint8Array): Promise<Map<string, Uint8Array>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const decoder = new TextDecoder()

  // The end record sits at the end, after an optional comment of up to 64 KiB.
  let end = -1
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === END) {
      end = i
      break
    }
  }
  if (end < 0) throw new Error('not a ZIP file')

  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    if (view.getUint32(at, true) !== CENTRAL) throw new Error('damaged ZIP directory')
    const method = view.getUint16(at + 10, true)
    const size = view.getUint32(at + 20, true)
    const nameLength = view.getUint16(at + 28, true)
    const extraLength = view.getUint16(at + 30, true)
    const commentLength = view.getUint16(at + 32, true)
    const local = view.getUint32(at + 42, true)
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength))
    at += 46 + nameLength + extraLength + commentLength

    if (view.getUint32(local, true) !== LOCAL) throw new Error('damaged ZIP entry')
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true)
    const stored = bytes.subarray(start, start + size)
    if (stored.length !== size) throw new Error('truncated ZIP')
    if (method === 0) files.set(name, stored)
    else if (method === 8) files.set(name, await inflateRaw(stored))
    else throw new Error(`unsupported ZIP compression (${method})`)
  }
  return files
}
