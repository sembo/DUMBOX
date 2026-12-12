// The picture on a track's circle: chosen by the player (or taken from an imported video), shrunk to a small square, and kept inside the project file.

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

/** Cut the middle square out of a picture and shrink it. */
async function squareIcon(source: CanvasImageSource, width: number, height: number, mime: TrackIcon['mime']): Promise<TrackIcon> {
  const side = Math.min(width, height)
  if (side < 1) throw new Error('empty image')
  const size = Math.min(ICON_SIZE, side)
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('no canvas')
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(source, (width - side) / 2, (height - side) / 2, side, side, 0, 0, size, size)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, 0.85))
  if (!blob) throw new Error('could not encode the image')
  return { bytes: new Uint8Array(await blob.arrayBuffer()), mime: blob.type === 'image/png' ? 'image/png' : 'image/jpeg' }
}

/** An icon from a picture file. Photos become JPEG; anything that may be transparent stays PNG. */
export async function makeIcon(file: File): Promise<TrackIcon> {
  const img = await load(file)
  const mime = /^image\/(jpeg|heic|heif)$/.test(file.type) || /\.(jpe?g|heic|heif)$/i.test(file.name) ? 'image/jpeg' : 'image/png'
  return squareIcon(img, img.naturalWidth, img.naturalHeight, mime)
}

/** Wait for an event of a video, but not forever: a file the browser cannot show may never send it. */
function once(video: HTMLVideoElement, event: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(`no ${event}`)), 5000)
    video.addEventListener(event, () => (window.clearTimeout(timer), resolve()), { once: true })
    video.addEventListener('error', () => (window.clearTimeout(timer), reject(new Error('not a video'))), { once: true })
  })
}

/**
 * An icon from one still frame of a video, taken a little way in (the first frame is often black or blurred).
 * Null if there is no picture to be had: a file without video, or one the browser cannot show.
 */
export async function makeVideoIcon(file: File): Promise<TrackIcon | null> {
  const url = URL.createObjectURL(file)
  const video = document.createElement('video')
  video.muted = true
  video.playsInline = true
  video.preload = 'auto'
  // An iPhone loads the frames only of a video that is in the page, so it is put there, out of sight.
  video.style.cssText = 'position:fixed;width:1px;height:1px;opacity:0;pointer-events:none'
  document.body.append(video)
  try {
    const loaded = once(video, 'loadeddata')
    video.src = url
    // Likewise, some phones load nothing until the video is played. It is muted, so this is silent.
    void video.play().then(() => video.pause(), () => {})
    await loaded
    video.pause()
    const at = Number.isFinite(video.duration) ? Math.min(1, video.duration / 4) : 0
    if (at > 0) {
      const sought = once(video, 'seeked')
      video.currentTime = at
      await sought
    }
    // The new frame can arrive a moment after the seek reports done.
    await new Promise((resolve) => setTimeout(resolve, 100))
    if (!video.videoWidth) return null
    return await squareIcon(video, video.videoWidth, video.videoHeight, 'image/jpeg')
  } catch {
    return null
  } finally {
    video.removeAttribute('src')
    video.load()
    video.remove()
    URL.revokeObjectURL(url)
  }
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
