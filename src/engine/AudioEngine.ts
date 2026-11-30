// Main-thread facade over the audio graph. The UI talks to the engine only through this class.

import sequencerUrl from './worklets/sequencer.worklet.ts?worker&url'
import recorderUrl from './worklets/recorder.worklet.ts?worker&url'
import type { EngineCommand, EngineEvent, TrackId } from './types'

type Listener = (ev: EngineEvent) => void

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

export class AudioEngine {
  readonly sampleRate: number
  /** Extra latency compensation set by the player, in ms (touch input delay etc.). */
  private userOffsetMs = 0
  private listeners = new Set<Listener>()
  private stream: MediaStream | null = null
  private micSource: MediaStreamAudioSourceNode | null = null
  private chunks: Float32Array[] = []
  private recordDone: (() => void) | null = null
  /** Name of the microphone used by the latest recording. */
  inputName = ''
  /** Voice processing the browser left on during the latest recording, despite RAW_AUDIO. */
  inputProcessing: string[] = []

  private constructor(
    private readonly ctx: AudioContext,
    private readonly sequencer: AudioWorkletNode,
    private readonly recorder: AudioWorkletNode,
  ) {
    this.sampleRate = ctx.sampleRate
    sequencer.port.onmessage = (e: MessageEvent<EngineEvent>) => {
      for (const l of this.listeners) l(e.data)
    }
    recorder.port.onmessage = (e: MessageEvent<Float32Array | 'done'>) => {
      if (e.data === 'done') {
        this.recordDone?.()
        this.recordDone = null
      } else {
        this.chunks.push(e.data)
      }
    }
    this.sendLatency()
  }

  /** Must be called from a user gesture (tap/click) so the browser allows audio. */
  static async create(): Promise<AudioEngine> {
    setAudioSession('playback')
    const ctx = new AudioContext({ latencyHint: 'interactive' })
    await ctx.audioWorklet.addModule(sequencerUrl)
    await ctx.audioWorklet.addModule(recorderUrl)
    const sequencer = new AudioWorkletNode(ctx, 'drumbox-sequencer', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    sequencer.connect(ctx.destination)
    const recorder = new AudioWorkletNode(ctx, 'drumbox-recorder', {
      numberOfInputs: 1,
      numberOfOutputs: 1,
      outputChannelCount: [1],
    })
    // Keep the recorder pulled by the graph without making it audible.
    const silent = ctx.createGain()
    silent.gain.value = 0
    recorder.connect(silent).connect(ctx.destination)
    await ctx.resume()
    return new AudioEngine(ctx, sequencer, recorder)
  }

  on(listener: Listener): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private send(cmd: EngineCommand, transfer: Transferable[] = []) {
    this.sequencer.port.postMessage(cmd, transfer)
  }

  // --- Sequencer ---------------------------------------------------------

  setBase(buffer: Float32Array | null) {
    this.send({ type: 'setBase', buffer })
  }
  setSample(id: TrackId, buffer: Float32Array | null) {
    this.send({ type: 'setSample', id, buffer })
  }
  setHits(id: TrackId, hits: number[]) {
    this.send({ type: 'setHits', id, hits })
  }
  removeTrack(id: TrackId) {
    this.send({ type: 'removeTrack', id })
  }
  play() {
    this.send({ type: 'play' })
  }
  stop() {
    this.send({ type: 'stop' })
  }
  trigger(id: TrackId) {
    this.send({ type: 'trigger', id })
  }
  setInput(enabled: boolean) {
    this.send({ type: 'setInput', enabled })
  }
  deleteStart(id: TrackId) {
    this.send({ type: 'deleteStart', id })
  }
  deleteEnd(id: TrackId) {
    this.send({ type: 'deleteEnd', id })
  }
  setAudible(audible: Record<TrackId, boolean>) {
    this.send({ type: 'setAudible', audible })
  }

  /** 'running' when audio is being processed; anything else means nothing can be recorded or heard. */
  get state(): string {
    return this.ctx.state
  }

  // --- Editor ------------------------------------------------------------

  audition(id: TrackId) {
    this.send({ type: 'audition', id })
  }
  stopAudition() {
    this.send({ type: 'stopAudition' })
  }
  tapBase() {
    this.send({ type: 'tapBase' })
  }
  watch(id: TrackId | null) {
    this.send({ type: 'watch', id })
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
  private sendLatency() {
    const ms = Math.max(0, this.outputLatencyMs + this.userOffsetMs)
    this.send({ type: 'setLatency', frames: (ms / 1000) * this.sampleRate })
  }

  // --- Recording ---------------------------------------------------------

  get isRecording(): boolean {
    return this.stream !== null
  }

  async startRecording(): Promise<void> {
    if (this.stream) return
    setAudioSession('play-and-record')
    const stream = await navigator.mediaDevices.getUserMedia({ audio: RAW_AUDIO })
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
