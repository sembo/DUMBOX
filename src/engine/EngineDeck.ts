// One project's sequencer on the audio thread, with a level of its own in the mix. Made by AudioEngine.createDeck.

import { DEFAULT_VELOCITY, ROOT_NOTE, type EngineCommand, type EngineEvent, type Hit, type SceneId, type SyncMode, type TrackId } from './types'

type Listener = (ev: EngineEvent) => void

/** Time constant of a level change, so that muting a whole project does not click. */
const FADE_SEC = 0.005

export class EngineDeck {
  private readonly node: AudioWorkletNode
  private readonly level: GainNode
  private listener: Listener | null = null

  constructor(
    private readonly ctx: AudioContext,
    mix: AudioNode,
    private readonly onDispose: () => void,
  ) {
    // Output 0 is the music, which goes into the mix; output 1 is the click, which goes straight to the speakers.
    this.node = new AudioWorkletNode(ctx, 'dumbox-sequencer', {
      numberOfInputs: 0,
      numberOfOutputs: 2,
      outputChannelCount: [2, 2],
    })
    this.level = ctx.createGain()
    this.node.connect(this.level, 0).connect(mix)
    this.node.connect(ctx.destination, 1)
    this.node.port.onmessage = (e: MessageEvent<EngineEvent>) => this.listener?.(e.data)
  }

  on(listener: Listener) {
    this.listener = listener
  }

  /** The project's level in the mix: 1 = as it is, 0 = not heard (the MIX screen's volume, Mute and Solo). */
  setLevel(gain: number) {
    this.level.gain.setTargetAtTime(gain, this.ctx.currentTime, FADE_SEC)
  }

  setSync(mode: SyncMode) {
    this.send({ type: 'setSync', mode })
  }
  /** The speed while master or on its own (1 = its own tempo). A synced deck takes the master's instead. */
  setSpeed(speed: number) {
    this.send({ type: 'setSpeed', speed })
  }

  /** Stop for good and free the node. */
  dispose() {
    this.listener = null
    this.send({ type: 'dispose' })
    this.node.disconnect()
    this.level.disconnect()
    this.onDispose()
  }

  private send(cmd: EngineCommand) {
    this.node.port.postMessage(cmd)
  }

  // --- Sequencer ---------------------------------------------------------

  setBase(scene: SceneId, buffer: Float32Array | null) {
    this.send({ type: 'setBase', scene, buffer })
  }
  setSample(scene: SceneId, id: TrackId, buffer: Float32Array | null) {
    this.send({ type: 'setSample', scene, id, buffer })
  }
  setHits(scene: SceneId, id: TrackId, hits: Hit[]) {
    this.send({ type: 'setHits', scene, id, hits })
  }
  setEnvelope(scene: SceneId, id: TrackId, e: { attack: number; decay: number; sustain: number; release: number }) {
    this.send({ type: 'setEnvelope', scene, id, ...e })
  }
  noteOff(id: TrackId, note: number) {
    this.send({ type: 'noteOff', id, note })
  }
  removeTrack(scene: SceneId, id: TrackId) {
    this.send({ type: 'removeTrack', scene, id })
  }
  reset() {
    this.send({ type: 'reset' })
  }
  removeScene(scene: SceneId) {
    this.send({ type: 'removeScene', scene })
  }
  dupScene(from: SceneId, to: SceneId) {
    this.send({ type: 'dupScene', from, to })
  }
  selectScene(scene: SceneId) {
    this.send({ type: 'selectScene', scene })
  }
  setRepeats(scene: SceneId, repeats: number) {
    this.send({ type: 'setRepeats', scene, repeats })
  }
  play() {
    this.send({ type: 'play' })
  }
  stop() {
    this.send({ type: 'stop' })
  }
  noteOn(id: TrackId, note: number, velocity: number, live = false) {
    this.send({ type: 'noteOn', id, note, velocity, live })
  }
  /** A hit with no note of its own (a button): the sample at its own pitch, full volume. Played live, like a key. */
  trigger(id: TrackId) {
    this.noteOn(id, ROOT_NOTE, DEFAULT_VELOCITY, true)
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
  setAudible(scene: SceneId, audible: Record<TrackId, boolean>) {
    this.send({ type: 'setAudible', scene, audible })
  }
  setLatency(frames: number) {
    this.send({ type: 'setLatency', frames })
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

  // --- Metronome ---------------------------------------------------------

  setMetronome(on: boolean) {
    this.send({ type: 'setMetronome', on })
  }
}
