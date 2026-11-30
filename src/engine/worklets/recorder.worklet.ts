// Runs on the audio thread. Captures the first input channel and posts it in chunks.

const CHUNK_FRAMES = 4096

class RecorderProcessor extends AudioWorkletProcessor {
  private recording = false
  private chunk = new Float32Array(CHUNK_FRAMES)
  private fill = 0

  constructor() {
    super()
    this.port.onmessage = (e: MessageEvent<'start' | 'stop'>) => {
      if (e.data === 'start') {
        this.recording = true
        this.fill = 0
      } else {
        this.recording = false
        this.flush()
        this.port.postMessage('done')
      }
    }
  }

  private flush() {
    if (this.fill === 0) return
    this.port.postMessage(this.chunk.slice(0, this.fill))
    this.fill = 0
  }

  process(inputs: Float32Array[][]): boolean {
    const input = inputs[0]?.[0]
    if (!this.recording || !input) return true
    for (let i = 0; i < input.length; i++) {
      this.chunk[this.fill++] = input[i]
      if (this.fill === CHUNK_FRAMES) this.flush()
    }
    return true
  }
}

registerProcessor('drumbox-recorder', RecorderProcessor)
