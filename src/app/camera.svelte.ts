// Taking a picture with the computer's webcam, for a track's icon. A phone or tablet uses its own camera app instead
// (see Studio.chooseIcon). CameraCapture.svelte draws the preview; only this file talks to the camera.

class Camera {
  /** The picture-taking window is showing. */
  open = $state(false)
  /** The live picture; null while the camera is still starting. */
  stream = $state.raw<MediaStream | null>(null)
  /** The preview's video element, set by CameraCapture.svelte. */
  video: HTMLVideoElement | null = null
  private done: ((file: File | null) => void) | null = null

  get available(): boolean {
    return typeof navigator.mediaDevices?.getUserMedia === 'function'
  }

  /**
   * Open the camera and wait for the player to take a picture. Resolves to the picture (as seen in the preview), or
   * null if they cancel. Rejects if the camera cannot be used (no camera, or permission refused).
   */
  shoot(): Promise<File | null> {
    if (this.open) return Promise.resolve(null)
    return new Promise((resolve, reject) => {
      this.open = true
      this.done = resolve
      navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(
        (stream) => {
          // Cancelled while the browser was asking for permission.
          if (!this.open) return stop(stream)
          this.stream = stream
        },
        (e) => {
          // Not through done(): that would settle the promise as "cancelled" before the rejection.
          this.done = null
          this.close(null)
          reject(e)
        },
      )
    })
  }

  /** Take the picture now. */
  async snap() {
    const video = this.video
    if (!this.open || !video || video.videoWidth === 0) return
    const canvas = document.createElement('canvas')
    canvas.width = video.videoWidth
    canvas.height = video.videoHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    // The preview is a mirror, and so is the picture: what is seen is what is kept.
    ctx.translate(canvas.width, 0)
    ctx.scale(-1, 1)
    ctx.drawImage(video, 0, 0)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92))
    if (blob && this.open) this.close(new File([blob], 'Camera.jpg', { type: 'image/jpeg' }))
  }

  cancel() {
    this.close(null)
  }

  private close(file: File | null) {
    if (this.stream) stop(this.stream)
    this.stream = null
    this.open = false
    const done = this.done
    this.done = null
    done?.(file)
  }
}

function stop(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop()
}

export const camera = new Camera()
