// Main-thread facade over the audio graph. The UI talks to the engine only through this class.

import { AAC_PRIMING_FRAMES, extractAac, looksLikeVideo } from '../project/mp4audio'
import sequencerUrl from './worklets/sequencer.worklet.ts?worker&url'
import recorderUrl from './worklets/recorder.worklet.ts?worker&url'
import { listAudioDevices, type AudioDevices } from './devices'
import { EngineDeck } from './EngineDeck'

/** The captured output, piece by piece in order; null once capturing has stopped and every piece has been sent. */
type CaptureListener = (frames: Float32Array | null) => void

// Safari's Audio Session API (iOS 17+). Lets playback ignore the silent switch.
type AudioSessionType = 'playback' | 'play-and-record' | 'auto'
function setAudioSession(type: AudioSessionType) {
  const session = (navigator as Navigator & { audioSession?: { type: AudioSessionType } }).audioSession
  if (session) session.type = type
}

/**
 * Record the microphone signal as it is: all of the browser's voice processing off.
 * These are requests, so what the browser actually applied is checked after opening the mic.
 */
const RAW_AUDIO = {
  echoCancellation: false,
  noiseSuppression: false,
  autoGainControl: false,
  voiceIsolation: false,
}

type AudioContextWithSink = AudioContext & { setSinkId?: (id: string) => Promise<void> }

export class AudioEngine {
  readonly sampleRate: number
  /** Extra latency compensation set by the player, in ms (touch input delay etc.). */
  private userOffsetMs = 0
  /** One sequencer per project that is loaded. They share this context, so they stay in time with each other. */
  private decks = new Set<EngineDeck>()
  private captureListener: CaptureListener | null = null
  private stream: MediaStream | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private chunks: Float32Array[] = []
  private recordDone: (() => void) | null = null
  /** Name of the microphone used by the latest recording. */
  inputName = ''
  /** Voice processing the browser left on during the latest recording, despite RAW_AUDIO. */
  inputProcessing: string[] = []
  /** The microphone chosen by the player (a deviceId), or null for the system's choice. */
  private inputId: string | null = null

  private constructor(
    private readonly ctx: AudioContext,
    private readonly recorder: AudioWorkletNode,
    /** Where every deck's music is summed. */
    private readonly master: GainNode,
    /** A second recorder, listening to the mix (LIVE). */
    private readonly tap: AudioWorkletNode,
  ) {
    this.sampleRate = ctx.sampleRate
    tap.port.onmessage = (e: MessageEvent<Float32Array | 'done'>) => {
      this.captureListener?.(e.data === 'done' ? null : e.data)
    }
    recorder.port.onmessage = (e: MessageEvent<Float32Array | 'done'>) => {
      if (e.data === 'done') {
        this.recordDone?.()
        this.recordDone = null
      } else {
        this.chunks.push(e.data)
      }
    }
  }

  /** Must be called from a user gesture (tap/click) so the browser allows audio. */
  static async create(): Promise<AudioEngine> {
    setAudioSession('playback')
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    await ctx.audioWorklet.addModule(sequencerUrl)
    await ctx.audioWorklet.addModule(recorderUrl)
    // Keep the recorders pulled by the graph without making them audible.
    const silent = ctx.createGain()
    silent.gain.value = 0
    silent.connect(ctx.destination)
    const recorderNode = () => {
      const node = new AudioWorkletNode(ctx, 'dumbox-recorder', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] })
      node.connect(silent)
      return node
    }
    const master = ctx.createGain()
    master.connect(ctx.destination)
    const tap = recorderNode()
    master.connect(tap)
    await ctx.resume()
    return new AudioEngine(ctx, recorderNode(), master, tap)
  }

  // --- Decks ---------------------------------------------------------------

  /** A new, empty sequencer of its own for one project. */
  createDeck(): EngineDeck {
    const deck: EngineDeck = new EngineDeck(this.ctx, this.master, () => this.decks.delete(deck))
    this.decks.add(deck)
    deck.setLatency(this.latencyFrames)
    return deck
  }

  /** Capture what the decks play (the clicks excluded) until `capture(false)`. */
  capture(on: boolean) {
    this.tap.port.postMessage(on ? 'start' : 'stop')
  }
  onCapture(listener: CaptureListener) {
    this.captureListener = listener
  }

  /** 'running' when audio is being processed; anything else means nothing can be recorded or heard. */
  get state(): string {
    return this.ctx.state
  }

  /**
   * Start the audio again if the system stopped it. iOS does this when the camera or another app takes over the
   * audio (after "Take Video" in a file dialog, say), and does not start it again by itself. Call from a tap.
   * A system that is still busy never answers, so this gives up waiting after a moment.
   */
  async wake(): Promise<void> {
    if (this.ctx.state === 'running') return
    await Promise.race([this.ctx.resume().catch(() => {}), new Promise((resolve) => setTimeout(resolve, 1000))])
  }

  // --- Files -------------------------------------------------------------

  /**
   * Decode an audio file to mono at the engine's sample rate. Throws if the browser cannot read it.
   * A video (the camera's .MOV) gives its sound: Safari cannot decode those files itself, so the audio track is taken
   * out and decoded alone.
   */
  async decodeFile(file: File): Promise<Float32Array> {
    let decoded: AudioBuffer | null = null
    let skip = 0
    if (looksLikeVideo(file)) {
      try {
        const aac = await extractAac(file)
        if (aac) {
          decoded = await this.ctx.decodeAudioData(aac.adts.buffer as ArrayBuffer)
          // The decoder's warm-up silence, which a video file says to skip and a bare stream cannot (counted at this rate).
          skip = Math.min(decoded.length - 1, Math.round((AAC_PRIMING_FRAMES * decoded.sampleRate) / aac.sampleRate))
        }
      } catch {
        // Fall through to the browser's own decoder.
      }
    }
    decoded ??= await this.ctx.decodeAudioData(await file.arrayBuffer())
    const out = new Float32Array(decoded.length - skip)
    const channels = decoded.numberOfChannels
    for (let c = 0; c < channels; c++) {
      const data = decoded.getChannelData(c)
      for (let i = 0; i < out.length; i++) out[i] += data[i + skip] / channels
    }
    return out
  }

  /** Convert a recording to this engine's sample rate (a project saved on another device). */
  async resampleToEngineRate(raw: Float32Array, from: number): Promise<Float32Array> {
    if (from === this.sampleRate) return raw
    const length = Math.max(1, Math.round((raw.length * this.sampleRate) / from))
    const offline = new OfflineAudioContext(1, length, this.sampleRate)
    const buffer = offline.createBuffer(1, raw.length, from)
    buffer.copyToChannel(raw as Float32Array<ArrayBuffer>, 0)
    const source = offline.createBufferSource()
    source.buffer = buffer
    source.connect(offline.destination)
    source.start()
    return (await offline.startRendering()).getChannelData(0).slice()
  }

  // --- Latency -----------------------------------------------------------

  /** Time from the engine producing a sound to the player hearing it, in ms. */
  get outputLatencyMs(): number {
    return ((this.ctx.baseLatency ?? 0) + (this.ctx.outputLatency ?? 0)) * 1000
  }
  get latencyOffsetMs(): number {
    return this.userOffsetMs
  }
  set latencyOffsetMs(ms: number) {
    this.userOffsetMs = ms
    this.sendLatency()
  }
  private get latencyFrames(): number {
    return (Math.max(0, this.outputLatencyMs + this.userOffsetMs) / 1000) * this.sampleRate
  }
  private sendLatency() {
    for (const deck of this.decks) deck.setLatency(this.latencyFrames)
  }

  // --- Recording ---------------------------------------------------------

  get isRecording(): boolean {
    return this.stream !== null
  }

  async startRecording(): Promise<void> {
    if (this.stream) return
    setAudioSession('play-and-record')
    await this.wake()
    const stream = await this.openMic()
    this.stream = stream
    const track = stream.getAudioTracks()[0]
    this.inputName = track?.label || 'unknown input'
    const applied = (track?.getSettings() ?? {}) as Record<string, unknown>
    this.inputProcessing = Object.keys(RAW_AUDIO).filter((key) => applied[key])
    this.micSource = this.ctx.createMediaStreamSource(stream)
    this.micSource.connect(this.recorder)
    this.chunks = []
    this.recorder.port.postMessage('start')
  }

  /** Open the chosen microphone, or the system's if none is chosen or the chosen one is gone (unplugged). */
  private async openMic(): Promise<MediaStream> {
    if (this.inputId) {
      try {
        return await navigator.mediaDevices.getUserMedia({ audio: { ...RAW_AUDIO, deviceId: { exact: this.inputId } } })
      } catch (e) {
        // Only a missing device falls back; a refused permission would be refused again.
        if (!(e instanceof DOMException) || (e.name !== 'OverconstrainedError' && e.name !== 'NotFoundError')) throw e
      }
    }
    return navigator.mediaDevices.getUserMedia({ audio: RAW_AUDIO })
  }

  /**
   * Ask for the microphone once, only so that the browser shows the device names, and list the devices while it is open
   * (Safari may hide the names again once it is closed). Nothing is recorded.
   */
  async showDeviceNames(): Promise<AudioDevices> {
    if (this.stream) return listAudioDevices()
    // Capture is refused while the session is playback-only.
    setAudioSession('play-and-record')
    try {
      const probe = await navigator.mediaDevices.getUserMedia({ audio: true })
      try {
        return await listAudioDevices()
      } finally {
        for (const track of probe.getTracks()) track.stop()
      }
    } finally {
      setAudioSession('playback')
      this.sendLatency()
    }
  }

  /** Choose the microphone for the next recordings (null: the system's choice). */
  setInputDevice(id: string | null) {
    this.inputId = id
  }

  /** True if this browser can send the sound to a chosen output (Chrome; not Safari / iPhone). */
  get canChooseOutput(): boolean {
    return typeof (this.ctx as AudioContextWithSink).setSinkId === 'function'
  }

  /** Send the sound to this output (null: the system's choice). Throws if the device cannot be opened. */
  async setOutputDevice(id: string | null): Promise<void> {
    const ctx = this.ctx as AudioContextWithSink
    if (!ctx.setSinkId) return
    await ctx.setSinkId(id ?? '')
    // Another output has another latency.
    this.sendLatency()
  }

  async stopRecording(): Promise<Float32Array> {
    if (!this.stream) return new Float32Array(0)
    await new Promise<void>((resolve) => {
      this.recordDone = resolve
      this.recorder.port.postMessage('stop')
    })
    this.micSource?.disconnect()
    this.micSource = null
    for (const track of this.stream.getTracks()) track.stop()
    this.stream = null
    setAudioSession('playback')
    // Re-apply latency: the audio route may have changed.
    this.sendLatency()
    return concat(this.chunks)
  }
}

function concat(chunks: Float32Array[]): Float32Array {
  const total = chunks.reduce((n, c) => n + c.length, 0)
  const out = new Float32Array(total)
  let at = 0
  for (const c of chunks) {
    out.set(c, at)
    at += c.length
  }
  return out
}
