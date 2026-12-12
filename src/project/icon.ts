// The picture on a track's circle: chosen by the player, shrunk to a small square, and kept inside the project file.

/** A picture as stored: the bytes of a JPEG or PNG file. */
export interface TrackIcon {
  bytes: Uint8Array
  mime: 'image/jpeg' | 'image/png'
}

/** Pixels on a side. The circle is at most about 300 px wide, so this stays sharp on a 1.5x screen and keeps the file small. */
const ICON_SIZE = 512

/** Pictures the file dialog offers. */
export const IMAGE_ACCEPT = 'image/*'
/** For a file chosen from the disk: the same, plus the extensions, for systems that do not match files by type. */
export const IMAGE_FILE_ACCEPT = 'image/*,.png,.jpg,.jpeg,.gif,.webp,.heic,.heif,.avif'

function load(file: File): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  const img = new Image()
  img.src = url
  // decode() also applies the photo's rotation, so a phone picture is not drawn sideways.
  return img.decode().then(
    () => {
      URL.revokeObjectURL(url)
      return img
    },
    () => {
      URL.revokeObjectURL(url)
      throw new Error('not an image')
    },
  )
}

/** Cut the middle square out of a picture and shrink it. Photos become JPEG; anything that may be transparent stays PNG. */
export async function makeIcon(file: File): Promise<TrackIcon> {
  const img = await load(file)
  const side = Math.min(img.naturalWidth, img.naturalHeight)
  if (side < 1) throw new Error('empty image')
  const size = Math.min(ICON_SIZE, side)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, size, size)
  const mime = /^image\/(jpeg|heic|heif)$/.test(file.type) || /\.(jpe?g|heic|heif)$/i.test(file.name) ? 'image/jpeg' : 'image/png'
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.85))
  if (!blob) throw new Error('could not encode the image')
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type === 'image/png' ? 'image/png' : 'image/jpeg' }
}

const urls = new WeakMap<Uint8Array, string>()

/** An address the page can draw (a data: URL, so there is nothing to free later). Made once per picture. */
export function iconUrl(icon: TrackIcon): string {
  let url = urls.get(icon.bytes)
  if (!url) {
    let binary = ''
    for (let i = 0; i < icon.bytes.length; i += 0x8000) binary += String.fromCharCode(...icon.bytes.subarray(i, i + 0x8000))
    url = `data:${icon.mime};base64,${btoa(binary)}`
    urls.set(icon.bytes, url)
  }
  return url
}
