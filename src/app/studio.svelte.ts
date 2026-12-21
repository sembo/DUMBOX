// App state and actions. Components read state from here and call its methods; only this file talks to the engine.

import { AudioEngine } from '../engine/AudioEngine'
import type { EngineDeck } from '../engine/EngineDeck'
import { backdrop } from './backdrop.svelte'
import { camera } from './camera.svelte'
import { listAudioDevices, onDevicesChanged, saveDevice, savedDevice, type AudioDevice, type AudioDevices } from '../engine/devices'
import { pitchRatio, renderedLength, renderSample } from '../engine/dsp/effects'
import { bakeEnvelope, envelopeOf } from '../engine/dsp/envelope'
import { mixLoop, type MixTrack } from '../engine/dsp/mixdown'
import { generateSound, SOUNDS, type SoundKind } from '../engine/dsp/generate'
import { encodeMidi } from '../midi/export'
import { midiAllowed, midiSupported, startMidi } from '../midi/midi'
import { makeIcon, makeVideoIcon, IMAGE_ACCEPT, IMAGE_FILE_ACCEPT, type TrackIcon } from '../project/icon'
import { type FileHandle, PROJECT_FILE, AUDIO_ACCEPT, MIDI_FILE, WAV_FILE, ZIP_FILE, isTouchDevice, pickFile, pickFiles, saveFile } from '../project/files'
import { addRecent, listRecent, readRecent, type RecentProject } from '../project/recent'
import { decodeProject, encodeProject, type Project } from '../project/project'
import { encodeWavPcm24 } from '../project/wav'
import { looksLikeVideo } from '../project/mp4audio'
import { writeZip } from '../project/zip'
import {
  BASE_ID,
  DEFAULT_FX,
  INITIAL_SCENE,
  type EngineEvent,
  type FxKnob,
  type FxParams,
  type Hit,
  MAX_REPEATS,
  type SampleData,
  type SceneId,
  type TrackId,
} from '../engine/types'

export interface Track {
  id: TrackId
  name: string
  sample: SampleData | null
  /**
   * Hits: a note and a velocity, placed at a frame of the base's raw recording (not of the trimmed loop),
   * so trimming or pitching the base keeps every hit locked to the same moment in the base audio.
   * Reversing the base instead keeps the pattern's timing (see setReverse).
   * Hits outside the current trim are kept and come back if the trim is widened.
   */
  hits: Hit[]
  mute: boolean
  solo: boolean
  /** A picture shown behind the track's circle. */
  icon: TrackIcon | null
}

/** Where a track's picture comes from. A phone's photo picker offers all three; a computer shows its file dialog. */
export type IconSource = 'camera' | 'library' | 'file'

/** One screen of tracks. The first track is always the base. */
export interface Scene {
  id: SceneId
  /**
   * How many passes of the base the scene's loop lasts. Each pass has its own hits (`Hit.seg`), so they
   * can differ; the base audio simply repeats.
   */
  repeats: number
  tracks: Track[]
  /** The track last operated on in this scene; keyboard controls act on it. */
  selectedId: TrackId
}

/**
 * One project that is loaded: its scenes, and its own playback. The MIX screen shows them side by side and they can
 * play at once; inside one, the screen works on it alone.
 */
export interface Deck {
  id: string
  /** File name (no folders) of the project opened or saved last. Null for a new one. */
  name: string | null
  /** What that file holds (see fingerprint), to tell whether anything has been changed since. */
  saved: string | null
  scenes: Scene[]
  /** The scene being played and edited. */
  sceneId: SceneId
  playing: boolean
  /** Where the loop is now, 0..1 through the base loop, or null when stopped. */
  loopPosition: number | null
  /** Increments each time a track sounds; the circles watch it. */
  flashes: Record<TrackId, number>
  /** Increments each time the loop starts over, heard or not; the MIX screen's circles watch it. */
  loopStarts: number
  /** The MIX screen's Mute and Solo of the whole project. They are not saved in it. */
  mute: boolean
  solo: boolean
  /** MIX: level of the volume fader, 0..1. */
  volume: number
  /** MIX: following the master's tempo. */
  synced: boolean
  /** The speed it plays at: 1 = its own tempo. */
  rate: number
  nextNumber: number
  nextScene: number
  /** Its sequencer, once the audio has started. */
  out: EngineDeck | null
}

/** Projects the MIX screen holds. */
export const MAX_DECKS = 4

/** How far a PITCH fader goes either way from a project's own tempo (0.5 = ±50%). */
export const TEMPO_RANGE = 0.5

const MAX_NAME_LENGTH = 16

/** The settings of the envelope: they are played by the engine rather than rendered into the sample. */
const ENVELOPE_KEYS: FxKnob[] = ['attack', 'decay', 'sustain', 'release']

/** Velocity of the on-screen keyboard's notes. */
const SOFT_KEY_VELOCITY = 100


/** Longest audio file accepted, so a whole song is not loaded as a loop or a sample by accident. */
const MAX_IMPORT_SEC = 60

/** LIVE stops by itself at this length, so a forgotten recording cannot fill the memory. */
const MAX_LIVE_SECONDS = 10 * 60

/** Recordings shorter than this are treated as accidental taps and ignored. */
const MIN_RECORDING_SEC = 0.03

class Studio {
  engine = $state.raw<AudioEngine | null>(null)
  /** LIVE: the output is being recorded, and for how long so far. */
  liveRecording = $state(false)
  liveSeconds = $state(0)
  private liveChunks: Float32Array[] = []
  private liveFrames = 0
  /** Stopped, and the last pieces are still on their way. */
  private liveStopping = false
  starting = $state(false)
  /** Past the first screen: a project has been started or opened. (The audio can be running before that.) */
  entered = $state(false)
  /** A project file the app was launched with (double-clicked in Finder). Waits on the first screen for a tap. */
  launchFile = $state<File | null>(null)
  /** The projects saved last, newest first: listed on the first screen. */
  recent = $state<RecentProject[]>([])
  /** The settings panel (the ⋯ button) is open. */
  settingsOpen = $state(false)
  /** The projects loaded, in the order of the MIX screen. There is always at least one. */
  decks = $state<Deck[]>([newDeck('d1')])
  /** The project the screen is inside, or the one selected on the MIX screen. */
  deckId = $state('d1')
  /** MIX: every project side by side (TOP). Otherwise inside one project. */
  view = $state<'mix' | 'project'>('project')
  /** MIX: project files being read, each shown as a pulsing circle until it is on the screen. */
  loading = $state<{ key: number; name: string }[]>([])
  private nextLoad = 1
  /** MIX: the project whose tempo the others can follow. */
  masterId = $state<string | null>(null)
  /** A project file has been read, and the player is asked where it goes. */
  openChoice = $state.raw<{ name: string; project: Project } | null>(null)
  /** A yes / no question on the screen. Not the browser's confirm(): on iOS that stops the audio until the next tap. */
  question = $state.raw<{ message: string; yes: string; action: () => void } | null>(null)
  /** Input mode: hits are placed on the loop only while this is on. Off = practice. */
  inputOn = $state(false)
  recordingId = $state<TrackId | null>(null)
  editingId = $state<TrackId | null>(null)
  /** Hit / Delete buttons currently held, by key or pointer. */
  pressed = $state<Record<TrackId, boolean>>({})
  deleting = $state<Record<TrackId, boolean>>({})
  /** Playback position of the sound in the editor, 0..1 through its trimmed range. */
  position = $state<number | null>(null)
  latencyOffsetMs = $state(0)
  /** The click. Its tempo comes from the base loop (four beats per loop), so it needs a base. */
  metronomeOn = $state(false)
  error = $state<string | null>(null)
  /** MIDI keyboard: not asked yet, asking, usable, refused, or not available in this browser. */
  midiState = $state<'off' | 'connecting' | 'ready' | 'denied' | 'unsupported'>(midiSupported() ? 'off' : 'unsupported')
  midiDevices = $state<string[]>([])
  /** What the latest key did, shown in the menu so the player can see whether keys arrive and where they go. */
  midiLast = $state<string | null>(null)
  /** The microphones and outputs the browser lists, and the chosen ones (null: the system's choice). */
  inputDevices = $state<AudioDevice[]>([])
  outputDevices = $state<AudioDevice[]>([])
  inputId = $state<string | null>(savedDevice('input'))
  outputId = $state<string | null>(savedDevice('output'))
  /** False until the microphone has been allowed once: before that the browser gives no device names. */
  devicesNamed = $state(false)
  /** Whether the browser can send the sound to a chosen output (not Safari / iPhone). */
  canChooseOutput = $state(false)
  /** A short confirmation ("Saved ..."), shown for a few seconds. */
  notice = $state<string | null>(null)

  private nextDeck = 2
  /** Which track each held MIDI key went to, so releasing it can find the track again. */
  private midiHeld = new Map<number, TrackId>()
  /** The on-screen piano keyboard. Its lowest C is the C of `keyboardOctave` (4 = middle C = the sample's own pitch). */
  keyboardOpen = $state(false)
  keyboardOctave = $state(4)
  /** Notes held on the on-screen keyboard (by mouse, finger or computer key), for showing them pressed. */
  keysDown = $state<Record<number, boolean>>({})
  /** The base editor started the loop, so closing it stops the loop again. */
  private stopAfterEditor = false
  private pendingPush = new Map<string, [string, SceneId, TrackId]>()
  private pushFrame = 0

  get deck(): Deck {
    return this.decks.find((d) => d.id === this.deckId)!
  }
  get scenes(): Scene[] {
    return this.deck.scenes
  }
  get sceneId(): SceneId {
    return this.deck.sceneId
  }
  get playing(): boolean {
    return this.deck.playing
  }
  get loopPosition(): number | null {
    return this.deck.loopPosition
  }
  get flashes(): Record<TrackId, number> {
    return this.deck.flashes
  }
  get projectName(): string | null {
    return this.deck.name
  }
  get scene(): Scene {
    return sceneById(this.deck, this.sceneId)!
  }
  get tracks(): Track[] {
    return this.scene.tracks
  }
  get selectedId(): TrackId {
    return this.scene.selectedId
  }
  get base(): Track {
    return this.tracks[0]
  }
  /** True until something has been recorded or loaded. */
  get isEmpty(): boolean {
    return isEmptyDeck(this.deck)
  }
  get hasBase(): boolean {
    return this.base.sample !== null
  }
  get editing(): Track | null {
    return this.tracks.find((t) => t.id === this.editingId) ?? null
  }

  /** The first screen's NEW PROJECT: start the audio and begin with an empty project. Call from a tap. */
  async newProject() {
    await this.start()
    if (this.engine) this.entered = true
  }

  /**
   * The first screen's OPEN PROJECT: ask for a file and start the audio. Call from a tap: both the file dialog and
   * the audio need the tap, so both are started before anything is awaited. If the dialog is cancelled or the file
   * cannot be opened, the first screen stays.
   */
  async openProjectAtStart() {
    const picking = this.launchFile ? Promise.resolve(this.launchFile) : pickFile()
    this.launchFile = null
    const starting = this.start()
    const file = await picking
    await starting
    if (file && this.engine && (await this.openProject(file))) this.entered = true
  }

  /** A project on the first screen's recent list: like OPEN PROJECT, without the file dialog. Call from a tap. */
  async openRecent(name: string) {
    const starting = this.start()
    let file: File | null = null
    try {
      file = await readRecent(name)
    } catch (e) {
      this.error = `Could not open ${name}: ${e instanceof Error ? e.message : e}`
    }
    await starting
    if (file && this.engine && (await this.openProject(file))) this.entered = true
  }

  async refreshRecent() {
    try {
      this.recent = await listRecent()
    } catch {
      // No storage (some private windows): there is just no list.
    }
  }

  private async rememberProject(name: string, bytes: Uint8Array, handle?: FileHandle) {
    try {
      await addRecent(name, bytes, handle)
    } catch {
      // The file itself is saved; it is only missing from the recent list.
    }
    await this.refreshRecent()
  }

  /**
   * A project file handed to the app by the system. Once the app is running it opens at once; on the first screen it
   * waits for a tap, because the audio can only start from one.
   */
  receiveLaunchFile(file: File) {
    if (this.entered) void this.openProject(file)
    else this.launchFile = file
  }

  async start() {
    if (this.engine || this.starting) return
    this.starting = true
    try {
      const engine = await AudioEngine.create()
      engine.onCapture((frames) => this.onCapture(frames))
      this.engine = engine
      for (const deck of this.decks) this.attach(deck)
      this.canChooseOutput = engine.canChooseOutput
      engine.setInputDevice(this.inputId)
      onDevicesChanged(() => void this.refreshDevices())
      void this.refreshDevices()
      if (this.outputId) await this.chooseOutput(this.outputId, false)
      // Once MIDI has been allowed for this site, connect without asking again.
      if (this.midiState === 'off' && (await midiAllowed())) void this.connectMidi()
    } catch (e) {
      this.error = `Audio could not start: ${String(e)}`
    } finally {
      this.starting = false
    }
  }

  /** Give a project its sequencer. */
  private attach(deck: Deck) {
    if (!this.engine) return
    const id = deck.id
    deck.out = this.engine.createDeck()
    deck.out.on((ev) => this.onEngineEvent(id, ev))
  }

  private onCapture(frames: Float32Array | null) {
    if (!frames) {
      void this.finishLive()
    } else if (this.liveRecording) {
      this.liveChunks.push(frames)
      this.liveFrames += frames.length
      this.liveSeconds = this.liveFrames / (this.engine?.sampleRate ?? 48000)
      if (this.liveSeconds >= MAX_LIVE_SECONDS) this.toggleLive()
    }
  }

  private onEngineEvent(deckId: string, ev: EngineEvent) {
    const deck = this.decks.find((d) => d.id === deckId)
    if (!deck) return
    // Show things when the sound reaches the ear, not when the engine schedules it.
    const delay = this.engine?.outputLatencyMs ?? 0
    if (ev.type === 'fired') {
      setTimeout(() => {
        deck.flashes[ev.id] = (deck.flashes[ev.id] ?? 0) + 1
        backdrop.beat('hit')
      }, delay)
    } else if (ev.type === 'loopStart') {
      setTimeout(() => {
        deck.loopStarts++
        backdrop.beat('loop')
      }, delay)
    } else if (ev.type === 'position') {
      setTimeout(() => {
        if (this.deckId === deckId && this.editingId === ev.id) this.position = ev.progress
      }, delay)
    } else if (ev.type === 'loop') {
      setTimeout(() => {
        deck.loopPosition = ev.progress
      }, delay)
    } else if (ev.type === 'rate') {
      deck.rate = ev.rate
    } else if (ev.type === 'loopEnd') {
      const sc = sceneById(deck, ev.scene)
      const s = sc?.tracks[0].sample
      if (!sc || !s) return
      const length = Math.round(ev.frames * pitchRatio(s.fx))
      // A reversed loop starts at the trim end, so ending it earlier moves the trim start.
      if (s.fx.reverse) this.trim(deck, sc, BASE_ID, Math.max(s.trimEnd - length, s.trimStart), s.trimEnd)
      else this.trim(deck, sc, BASE_ID, s.trimStart, Math.min(s.trimStart + length, s.trimEnd))
    } else if (ev.type === 'hits') {
      const sc = sceneById(deck, ev.scene)
      const t = sc?.tracks.find((x) => x.id === ev.id)
      if (!sc || !t) return
      // The engine only knows the hits inside the loop, in loop frames (every pass counted).
      const { start, end } = this.baseRange(sc)
      const length = this.loopFrames(sc)
      const outside: Hit[] = []
      // Reuse the stored hit for hits the engine already had, so conversions never accumulate error.
      const keyOf = (at: number, h: Hit) => `${at}/${h.note}/${h.vel}/${h.len ?? 0}`
      const known = new Map<string, Hit>()
      for (const h of t.hits) {
        if (h.at < start || h.at >= end) outside.push(h)
        else known.set(keyOf(this.loopFrameOf(sc, h), { ...h, len: this.loopLenOf(sc, h) }), h)
      }
      t.hits = [
        ...outside,
        ...ev.hits.map((l) => {
          const known1 = known.get(keyOf(l.at, l))
          if (known1) return known1
          const seg = Math.min(sc.repeats - 1, Math.floor(l.at / length))
          const hit: Hit = { at: this.toRaw(sc, l.at - seg * length), note: l.note, vel: l.vel }
          if (l.len) hit.len = l.len * this.baseRange(sc).ratio
          if (seg > 0) hit.seg = seg
          return hit
        }),
      ]
    }
  }

  /** The part of the base's raw recording that currently forms the loop, and how it is played. */
  private baseRange(sc: Scene): { start: number; end: number; ratio: number; reverse: boolean } {
    const s = sc.tracks[0].sample
    return s
      ? { start: s.trimStart, end: s.trimEnd, ratio: pitchRatio(s.fx), reverse: s.fx.reverse }
      : { start: 0, end: 0, ratio: 1, reverse: false }
  }

  /** Raw base frame → loop frame. */
  private toLoop(sc: Scene, hit: number): number {
    const { start, end, ratio, reverse } = this.baseRange(sc)
    return Math.round((reverse ? end - 1 - hit : hit - start) / ratio)
  }

  /** Loop frame → raw base frame. */
  private toRaw(sc: Scene, frame: number): number {
    const { start, end, ratio, reverse } = this.baseRange(sc)
    return reverse ? end - 1 - frame * ratio : start + frame * ratio
  }

  /** Frames in one pass of the loop: the length of the rendered base. */
  private loopFrames(sc: Scene): number {
    const { start, end, ratio } = this.baseRange(sc)
    return Math.max(1, Math.round((end - start) / ratio))
  }

  /** Where a hit sits in the engine's loop, counting every pass of an extended scene. */
  private loopFrameOf(sc: Scene, h: Hit): number {
    const length = this.loopFrames(sc)
    return Math.min(length - 1, this.toLoop(sc, h.at)) + (h.seg ?? 0) * length
  }

  /** How long a hit's key was held, in loop frames (0 = not recorded). */
  private loopLenOf(sc: Scene, h: Hit): number {
    return h.len ? Math.max(1, Math.round(h.len / this.baseRange(sc).ratio)) : 0
  }

  /** Convert a track's hits to loop frames for the engine, dropping those outside the trim. */
  private loopHits(sc: Scene, t: Track): Hit[] {
    const { start, end } = this.baseRange(sc)
    return t.hits
      .filter((h) => h.at >= start && h.at < end && (h.seg ?? 0) < sc.repeats)
      .map((h) => {
        const len = this.loopLenOf(sc, h)
        return { at: this.loopFrameOf(sc, h), note: h.note, vel: h.vel, ...(len ? { len } : {}) }
      })
  }

  // --- Extending the scene ----------------------------------------------

  /** Another pass: a copy of the last pass, pasted at the end of the loop (passes 1 and 2 become 1, 2, 2). */
  extendScene() {
    const sc = this.scene
    if (!this.engine || !this.hasBase || this.recordingId || sc.repeats >= MAX_REPEATS) return
    for (const t of sc.tracks) {
      if (t.id === BASE_ID) continue
      t.hits.push(...t.hits.filter((h) => (h.seg ?? 0) === sc.repeats - 1).map((h) => ({ ...h, seg: sc.repeats })))
    }
    sc.repeats++
    this.pushRepeats(this.deck, sc)
  }

  /** Remove the last pass, with whatever is in it. */
  shrinkScene() {
    const sc = this.scene
    if (!this.engine || this.recordingId || sc.repeats <= 1) return
    sc.repeats--
    for (const t of sc.tracks) t.hits = t.hits.filter((h) => (h.seg ?? 0) < sc.repeats)
    this.pushRepeats(this.deck, sc)
  }

  /** Tell the engine the scene's length, then place every track's hits again over it. */
  private pushRepeats(deck: Deck, sc: Scene) {
    const out = deck.out
    if (!out) return
    out.setRepeats(sc.id, sc.repeats)
    for (const t of sc.tracks) if (t.id !== BASE_ID) out.setHits(sc.id, t.id, this.loopHits(sc, t))
  }

  private find(id: TrackId): Track | undefined {
    return this.tracks.find((t) => t.id === id)
  }

  // --- Transport ---------------------------------------------------------

  togglePlay() {
    this.toggleDeckPlay(this.deckId)
    // Play or Stop pressed while the base is edited: the loop stays as the player left it.
    this.stopAfterEditor = false
  }

  /** Start or stop one project; the others carry on. */
  toggleDeckPlay(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck?.out) return
    if (deck.playing) this.stopDeck(deck)
    else if (hasBaseNow(deck)) {
      deck.out.play()
      deck.playing = true
    }
  }

  private stopDeck(deck: Deck) {
    deck.out?.stop()
    deck.playing = false
  }

  // --- MIX -----------------------------------------------------------------

  /** TOP: go up to the MIX screen. Everything that plays keeps playing. */
  showMix() {
    if (this.view === 'mix') return
    if (this.recordingId) {
      this.error = 'Finish recording first'
      return
    }
    this.leaveProject()
    this.view = 'mix'
  }

  /** Go into a project from the MIX screen. */
  enterDeck(id: string) {
    if (this.recordingId || !this.decks.some((d) => d.id === id)) return
    if (this.view === 'project') this.leaveProject()
    this.deckId = id
    this.view = 'project'
    // The click sounds only inside a project.
    this.deck.out?.setMetronome(this.metronomeOn)
  }

  selectDeck(id: string) {
    if (this.view === 'mix' && this.decks.some((d) => d.id === id)) this.deckId = id
  }

  /** Let go of everything that acts on the project being left: nothing is placed or erased from the MIX screen. */
  private leaveProject() {
    if (this.editingId) this.closeEditor()
    for (const trackId of Object.keys(this.deleting)) this.deleteEnd(trackId)
    for (const note of Object.keys(this.keysDown)) this.softKeyOff(Number(note))
    for (const note of [...this.midiHeld.keys()]) this.midiNoteOff(note)
    this.pressed = {}
    if (this.inputOn) this.toggleInput()
    this.deck.out?.setMetronome(false)
    this.settingsOpen = false
  }

  toggleDeckMute(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck) return
    deck.mute = !deck.mute
    this.syncHeard()
  }

  toggleDeckSolo(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck) return
    deck.solo = !deck.solo
    this.syncHeard()
  }

  /** The MIX screen's volume fader, 0..1. */
  setVolume(id: string, volume: number) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck) return
    deck.volume = Math.min(1, Math.max(0, volume))
    this.syncHeard()
  }

  /** Whether the MIX screen's volume, Mute and Solo let a project be heard. */
  heard(deck: Deck): boolean {
    return !deck.mute && deck.volume > 0 && (!this.decks.some((d) => d.solo) || deck.solo)
  }

  private syncHeard() {
    // The square of the fader's position: the middle of its travel is then heard as about half as loud.
    for (const deck of this.decks) deck.out?.setLevel(this.heard(deck) ? deck.volume ** 2 : 0)
  }

  get master(): Deck | null {
    return this.decks.find((d) => d.id === this.masterId) ?? null
  }

  get mixFull(): boolean {
    return this.decks.length >= MAX_DECKS
  }

  /** The projects on the MIX screen. A lone untouched new one steps aside for the first that is being loaded. */
  get mixDecks(): Deck[] {
    return this.loading.length > 0 && this.decks.length === 1 && isBlankDeck(this.decks[0]) ? [] : this.decks
  }

  /** M: make a project the master, or stop being it (which switches every Sync off). Nothing changes speed by itself. */
  toggleMaster(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck?.out) return
    if (this.masterId === id) this.releaseMaster()
    else if (this.masterId === null && hasBaseNow(deck)) {
      this.masterId = id
      deck.out.setSync('master')
    }
  }

  private releaseMaster() {
    const master = this.master
    this.masterId = null
    master?.out?.setSync('off')
    for (const deck of this.decks) {
      if (!deck.synced) continue
      deck.synced = false
      deck.out?.setSync('off')
    }
  }

  /** S: follow the master's tempo and beats, or go on alone at the speed reached. */
  toggleSync(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck?.out || this.masterId === null || this.masterId === id) return
    deck.synced = !deck.synced
    deck.out.setSync(deck.synced ? 'synced' : 'off')
  }

  /**
   * A project's PITCH fader: its speed, around its own tempo. The master's takes the synced ones with it; theirs
   * cannot be moved.
   */
  setSpeed(id: string, rate: number) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck?.out || deck.synced) return
    deck.rate = Math.min(1 + TEMPO_RANGE, Math.max(1 - TEMPO_RANGE, rate))
    deck.out.setSpeed(deck.rate)
  }

  /** A project's tempo as it plays, taking its base loop as four beats (as the metronome does). Null without one. */
  bpm(deck: Deck): number | null {
    const sc = sceneById(deck, deck.sceneId)
    const sample = sc?.tracks[0].sample
    return sc && sample ? (60 * 4 * sample.sampleRate * deck.rate) / this.loopFrames(sc) : null
  }

  /** A new project at the end of the MIX screen, or null if it is full. */
  private addDeck(): Deck | null {
    if (this.mixFull) {
      this.error = `MIX holds up to ${MAX_DECKS} projects`
      return null
    }
    const id = `d${this.nextDeck++}`
    this.decks.push(newDeck(id))
    // The one in the list, not the plain object: changes to it must be seen.
    const deck = this.decks[this.decks.length - 1]
    this.attach(deck)
    this.syncHeard()
    return deck
  }

  /** Take a project off the MIX screen. */
  removeDeck(id: string) {
    const deck = this.decks.find((d) => d.id === id)
    if (!deck || this.recordingId) return
    // Ask first if there is something to lose: there is no undo. A project as it was opened or saved is in its file.
    const unsaved = !isEmptyDeck(deck) && fingerprint(deck) !== deck.saved
    if (!unsaved) this.dropDeck(id)
    else this.ask(`Remove ${deckLabel(deck)} from MIX? Anything not saved will be lost.`, 'REMOVE', () => this.dropDeck(id))
  }

  private dropDeck(id: string) {
    const index = this.decks.findIndex((d) => d.id === id)
    if (index < 0 || this.recordingId) return
    const deck = this.decks[index]
    if (this.masterId === id) this.releaseMaster()
    deck.out?.dispose()
    this.decks.splice(index, 1)
    // There is always one.
    if (this.decks.length === 0) this.addDeck()
    if (this.deckId === id) this.deckId = this.decks[Math.min(index, this.decks.length - 1)].id
    this.syncHeard()
    // Whatever else is playing carries on; if the system had stopped the audio meanwhile, start it again (this runs from a tap).
    void this.engine?.wake()
  }

  /** Put a question on the screen; `action` runs if the player says yes. */
  ask(message: string, yes: string, action: () => void) {
    this.question = { message, yes, action }
  }

  answerQuestion(yes: boolean) {
    const q = this.question
    this.question = null
    if (yes) q?.action()
  }

  // --- Tracks ------------------------------------------------------------

  select(id: TrackId) {
    this.scene.selectedId = id
  }

  // --- Scenes ------------------------------------------------------------

  /** Play another scene right away, from the playhead position the current one has reached. */
  selectScene(id: SceneId) {
    // Not while recording: that belongs to the scene it started in.
    const deck = this.deck
    if (id === deck.sceneId || !sceneById(deck, id) || this.recordingId) return
    // The editor works on a track of the scene being left.
    if (this.editingId) this.closeEditor()
    for (const trackId of Object.keys(this.deleting)) this.deleteEnd(trackId)
    deck.sceneId = id
    deck.out?.selectScene(id)
    // A scene with no base has no loop: nothing to play until one is recorded.
    if (deck.playing && !this.hasBase) this.stopDeck(deck)
  }

  /** Copy the current scene to a new last scene and switch to it. The copy sounds the same, so the switch is seamless. */
  duplicateScene() {
    const deck = this.deck
    if (!deck.out || !this.hasBase || this.recordingId) return
    // Before copying: the base editor makes a muted base heard until it is closed.
    if (this.editingId) this.closeEditor()
    const from = this.scene
    const copy: Scene = {
      id: `s${deck.nextScene++}`,
      repeats: from.repeats,
      selectedId: from.selectedId,
      tracks: from.tracks.map(cloneTrack),
    }
    deck.out.dupScene(from.id, copy.id)
    deck.scenes.push(copy)
    this.selectScene(copy.id)
  }

  /** Add an empty scene (just the base slot) after the last one and switch to it. */
  addScene() {
    if (!this.engine || this.recordingId) return
    const scene = newScene(`s${this.deck.nextScene++}`)
    this.deck.scenes.push(scene)
    this.selectScene(scene.id)
  }

  /** Throw a scene away, with its recordings and hits. There is always at least one scene. */
  removeScene(id: SceneId) {
    const index = this.scenes.findIndex((s) => s.id === id)
    if (index < 0 || this.scenes.length < 2 || this.recordingId) return
    // Ask first if there is something to lose: there is no undo.
    const used = this.scenes[index].tracks.some((t) => t.sample)
    if (!used) this.dropScene(id)
    else this.ask(`Delete scene ${index + 1}? Its recordings and hits will be lost.`, 'DELETE', () => this.dropScene(id))
  }

  private dropScene(id: SceneId) {
    const index = this.scenes.findIndex((s) => s.id === id)
    if (index < 0 || this.scenes.length < 2 || this.recordingId) return
    // Leaving the scene being played: go to the one before it (the next one, if it was the first).
    if (id === this.sceneId) this.selectScene(this.scenes[index > 0 ? index - 1 : 1].id)
    this.deck.out?.removeScene(id)
    this.deck.scenes = this.scenes.filter((s) => s.id !== id)
  }

  /** Move the selection along the stack: +1 is the track above, -1 the one below. */
  moveSelection(delta: 1 | -1) {
    const index = this.tracks.findIndex((t) => t.id === this.selectedId)
    const next = this.tracks[Math.min(this.tracks.length - 1, Math.max(0, index + delta))]
    this.select(next.id)
  }

  rename(id: TrackId, name: string) {
    const t = this.find(id)
    const clean = name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_LENGTH)
    if (t && clean) t.name = clean
  }

  addTrack() {
    if (!this.hasBase) return
    this.createTrack(this.deck, this.scene)
  }

  private createTrack(deck: Deck, sc: Scene): Track {
    const n = deck.nextNumber++
    const t = newTrack(`t${n}`, `T${n}`)
    sc.tracks.push(t)
    sc.selectedId = t.id
    this.pushAudible(deck, sc)
    // The one in the list, not the plain object.
    return sc.tracks[sc.tracks.length - 1]
  }

  removeTrack(id: TrackId) {
    if (id === BASE_ID) return
    if (this.recordingId === id) void this.toggleRecord(id)
    if (this.editingId === id) this.closeEditor()
    this.deck.out?.removeTrack(this.sceneId, id)
    const index = this.tracks.findIndex((t) => t.id === id)
    this.scene.tracks = this.tracks.filter((t) => t.id !== id)
    // Selection moves to the track underneath.
    if (this.selectedId === id) this.select(this.tracks[Math.max(0, index - 1)].id)
    delete this.pressed[id]
    delete this.deleting[id]
    this.syncAudible()
  }

  toggleMute(id: TrackId) {
    const t = this.find(id)
    if (!t) return
    t.mute = !t.mute
    this.syncAudible()
  }

  toggleSolo(id: TrackId) {
    const t = this.find(id)
    if (!t) return
    t.solo = !t.solo
    this.syncAudible()
  }

  private syncAudible() {
    this.pushAudible(this.deck, this.scene)
  }

  private pushAudible(deck: Deck, sc: Scene) {
    const anySolo = sc.tracks.some((t) => t.solo)
    const audible: Record<TrackId, boolean> = {}
    for (const t of sc.tracks) audible[t.id] = !t.mute && (!anySolo || t.solo)
    // The base is always heard while it is being edited.
    if (deck.id === this.deckId && sc.id === deck.sceneId && this.editingId === BASE_ID) audible[BASE_ID] = true
    deck.out?.setAudible(sc.id, audible)
  }

  // --- Performing --------------------------------------------------------

  toggleMetronome() {
    if (!this.hasBase) return
    this.metronomeOn = !this.metronomeOn
    this.deck.out?.setMetronome(this.metronomeOn)
  }

  toggleInput() {
    this.inputOn = !this.inputOn
    this.deck.out?.setInput(this.inputOn)
  }

  trigger(id: TrackId) {
    this.deck.out?.trigger(id)
  }
  // --- MIDI keyboard -----------------------------------------------------

  /** Ask for MIDI access (the browser asks the player once) and start listening to the keyboards. */
  async connectMidi() {
    if (this.midiState === 'unsupported' || this.midiState === 'connecting') return
    this.midiState = 'connecting'
    try {
      await startMidi({
        noteOn: (note, velocity) => this.midiNoteOn(note, velocity),
        noteOff: (note) => this.midiNoteOff(note),
        devices: (names) => (this.midiDevices = names),
      })
      this.midiState = 'ready'
    } catch {
      this.midiState = 'denied'
    }
  }

  /** A key plays the selected track's sample at that pitch and loudness (the base has no notes to play). */
  private midiNoteOn(note: number, velocity: number) {
    const id = this.selectedId
    const key = noteName(note)
    if (this.view === 'mix') {
      this.midiLast = `${key}: open a project to play it`
      return
    }
    const track = this.find(id)
    if (id === BASE_ID || !track?.sample) {
      // No pop-up: it would come up on every key. The ⋯ menu's MIDI row shows it.
      this.midiLast = `${key}: select a track that has a sound (not BASE)`
      return
    }
    this.midiLast = `${key} vel ${velocity} → ${track.name}`
    // Played live, so it is heard even when the track is muted (the notes already placed stay silent).
    this.deck.out?.noteOn(id, note, velocity, true)
    this.midiHeld.set(note, id)
    this.pressed[id] = true
  }

  /** Lowest note of the on-screen keyboard (a C). */
  get keyboardBase(): number {
    return 12 * (this.keyboardOctave + 1)
  }

  toggleKeyboard() {
    this.keyboardOpen = !this.keyboardOpen
    if (!this.keyboardOpen) for (const note of Object.keys(this.keysDown)) this.softKeyOff(Number(note))
  }

  /** The keyboard spans two octaves and a C; the top key must stay a valid MIDI note. */
  canShiftOctave(delta: 1 | -1): boolean {
    const octave = this.keyboardOctave + delta
    return octave >= 0 && 12 * (octave + 1) + 24 <= 127
  }

  shiftOctave(delta: 1 | -1) {
    if (this.canShiftOctave(delta)) this.keyboardOctave += delta
  }

  /** A key of the on-screen keyboard (or its computer key) is pressed: it plays like a MIDI key at a fixed velocity. */
  softKeyOn(note: number) {
    this.keysDown[note] = true
    this.midiNoteOn(note, SOFT_KEY_VELOCITY)
  }
  softKeyOff(note: number) {
    if (!this.keysDown[note]) return
    delete this.keysDown[note]
    this.midiNoteOff(note)
  }

  /** Samples play to their end, so releasing a key only clears the pressed look of the button. */
  private midiNoteOff(note: number) {
    const id = this.midiHeld.get(note)
    this.midiHeld.delete(note)
    // The sound fades out over the track's release time (if it has one; otherwise it plays on).
    if (id) this.deck.out?.noteOff(id, note)
    if (id && ![...this.midiHeld.values()].includes(id)) this.pressed[id] = false
  }

  /** Hit button held by a key: sound once and show it pressed. */
  pressStart(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.pressed[id] = true
    this.trigger(id)
  }
  pressEnd(id: TrackId) {
    if (this.pressed[id]) this.pressed[id] = false
  }
  deleteStart(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.deleting[id] = true
    this.deck.out?.deleteStart(id)
  }
  deleteEnd(id: TrackId) {
    if (!this.deleting[id]) return
    this.deleting[id] = false
    this.deck.out?.deleteEnd(id)
  }

  // --- Recording ---------------------------------------------------------

  async toggleRecord(id: TrackId) {
    const engine = this.engine
    if (!engine) return
    const deck = this.deck
    const sc = this.scene
    const t = this.find(id)

    if (this.recordingId === id) {
      this.recordingId = null
      const raw = await engine.stopRecording()
      // The track may have been removed while its recording was being stopped.
      if (!t || !sc.tracks.some((x) => x.id === id)) return
      const problem =
        recordingProblem(raw, engine.sampleRate) ??
        (engine.inputProcessing.length ? `Browser processing still on: ${engine.inputProcessing.join(', ')}` : null)
      if (problem) this.error = `${problem} — input: ${engine.inputName} / audio: ${engine.state}`
      if (raw.length < MIN_RECORDING_SEC * engine.sampleRate) return
      this.assignSample(deck, sc, t, raw)
      return
    }

    if (this.recordingId) await this.toggleRecord(this.recordingId)
    if (id === BASE_ID) this.stopDeck(deck)
    try {
      this.recordingId = id
      await engine.startRecording()
    } catch (e) {
      this.recordingId = null
      this.error = `Microphone unavailable: ${String(e)}`
    }
  }

  /** Erase every hit of a track, in every pass of the scene (what the Delete button does, for everything at once). */
  clearHits(id: TrackId) {
    const sc = this.scene
    const t = this.find(id)
    if (!t || id === BASE_ID || t.hits.length === 0) return
    t.hits = []
    this.deck.out?.setHits(sc.id, id, [])
    this.showNotice(`Deleted all of ${t.name}`)
  }

  /** Put a generated sound (a tone or noise) in a track instead of a recording. */
  insertSound(id: TrackId, kind: SoundKind) {
    const engine = this.engine
    const t = this.find(id)
    if (!engine || !t || this.recordingId) return
    this.assignSample(this.deck, this.scene, t, generateSound(kind, engine.sampleRate))
    this.showNotice(`Inserted ${SOUNDS.find((s) => s.kind === kind)?.label ?? kind} in ${t.name}`)
  }

  /** Ask for a picture and put it behind a track's circle. Call straight from a click. */
  async chooseIcon(id: TrackId, source: IconSource) {
    const sc = this.scene
    let file: File | null
    if (source === 'camera' && !isTouchDevice() && camera.available) {
      // A computer has no camera app to hand over to: take the picture here, with the webcam.
      try {
        file = await camera.shoot()
      } catch (e) {
        this.error = `Camera unavailable: ${e instanceof Error ? e.message : e}`
        return
      }
    } else if (source === 'camera') {
      file = await pickFile(IMAGE_ACCEPT, 'environment')
    } else {
      file = await pickFile(source === 'file' ? IMAGE_FILE_ACCEPT : IMAGE_ACCEPT)
    }
    if (!file) return
    try {
      const icon = await makeIcon(file)
      const t = sc.tracks.find((x) => x.id === id)
      if (!t) return
      t.icon = icon
      this.showNotice(`Set the icon of ${t.name}`)
    } catch {
      this.error = `Could not read ${file.name} as a picture`
    }
  }

  clearIcon(id: TrackId) {
    const t = this.find(id)
    if (t?.icon) t.icon = null
  }

  /** Make a recording or a file the sound of a track. */
  private assignSample(deck: Deck, sc: Scene, t: Track, raw: Float32Array) {
    t.sample = {
      raw,
      sampleRate: this.engine!.sampleRate,
      trimStart: 0,
      trimEnd: raw.length,
      fx: { ...DEFAULT_FX },
    }
    this.pushSample(deck, sc, t)
    // A finished base starts looping right away.
    if (t.id === BASE_ID && !deck.playing) this.toggleDeckPlay(deck.id)
  }

  // --- Projects ----------------------------------------------------------

  /** Everything worth keeping, as plain data. */
  private exportProject(deck: Deck): Project {
    return {
      sceneId: deck.sceneId,
      scenes: deck.scenes.map((sc) => ({
        id: sc.id,
        selectedId: sc.selectedId,
        repeats: sc.repeats,
        tracks: sc.tracks.map((t) => ({
          id: t.id,
          name: t.name,
          mute: t.mute,
          solo: t.solo,
          icon: t.icon,
          hits: t.hits.map((h) => ({ ...h })),
          sample: t.sample && {
            raw: t.sample.raw,
            sampleRate: t.sample.sampleRate,
            trimStart: t.sample.trimStart,
            trimEnd: t.sample.trimEnd,
            fx: { ...t.sample.fx },
          },
        })),
      })),
    }
  }

  /** "2026-12-02 21-05", for file names. */
  private stamp(): string {
    const now = new Date()
    const pad = (n: number) => String(n).padStart(2, '0')
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}-${pad(now.getMinutes())}`
  }

  async saveProject() {
    if (this.view === 'mix') {
      this.showNotice('Open a project to save it')
      return
    }
    const deck = this.deck
    if (isEmptyDeck(deck)) return
    const name = `DUMBOX ${this.stamp()}.dumbox`
    try {
      const bytes = encodeProject(this.exportProject(deck))
      // Of what is written: the player may go on while the file dialog is open.
      const written = fingerprint(deck)
      let handle: FileHandle | undefined
      const saved = await saveFile(bytes, name, PROJECT_FILE, (h) => (handle = h))
      if (saved) {
        deck.name = saved
        deck.saved = written
        this.showNotice(`Saved ${saved}`)
        void this.rememberProject(saved, bytes, handle)
      }
    } catch (e) {
      this.error = `Could not save: ${e instanceof Error ? e.message : e}`
    }
  }

  /**
   * What the exports of a scene contain: the base, and every track with a sound that has notes in the loop.
   * Names are numbered in stack order, and are used for both the WAV files and the MIDI tracks so they pair up.
   */
  private exportedTracks(sc: Scene): { name: string; sample: SampleData; notes: Hit[]; isBase: boolean }[] {
    const used: { name: string; sample: SampleData; notes: Hit[]; isBase: boolean }[] = []
    for (const t of sc.tracks) {
      const isBase = t.id === BASE_ID
      const notes = isBase ? [] : this.loopHits(sc, t)
      if (!t.sample || (!isBase && notes.length === 0)) continue
      // Characters that file systems do not accept.
      const clean = t.name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_').trim() || 'Track'
      used.push({ name: `${String(used.length + 1).padStart(2, '0')} ${clean}`, sample: t.sample, notes, isBase })
    }
    return used
  }

  /**
   * The current scene as a MIDI file: one bar per pass of the loop, one MIDI track per track, tempo from the base loop.
   * Hits are written where they sit in the loop (so Mute and Solo do not matter), with their note and velocity.
   */
  async exportMidi() {
    const sc = this.scene
    const base = sc.tracks[0].sample
    if (!base) return
    const loopFrames = this.loopFrames(sc)
    const tracks = this.exportedTracks(sc).map((t) => ({ name: t.name, isBase: t.isBase, notes: t.notes }))
    const name = `DUMBOX ${this.stamp()}.mid`
    try {
      const bytes = encodeMidi({ title: 'DUMBOX', loopFrames, bars: sc.repeats, sampleRate: base.sampleRate, tracks })
      const saved = await saveFile(bytes, name, MIDI_FILE)
      if (saved) this.showNotice(`Exported ${saved}`)
    } catch (e) {
      this.error = `Could not export: ${e instanceof Error ? e.message : e}`
    }
  }

  /** A sound as heard at its own pitch: everything applied, including the attack and decay (the release needs a note-off). */
  private renderForExport(sample: SampleData, isBase: boolean): Float32Array {
    const buffer = renderSample(sample)
    if (!isBase) bakeEnvelope(buffer, sample.fx)
    return buffer
  }

  /**
   * Every sound of the current scene as a WAV file with all its edits applied (trim, reverse, pitch and effects),
   * in one ZIP. Meant to be loaded into a sampler and played by the MIDI export: note 60 is the file as it is.
   */
  async exportSamples() {
    const sc = this.scene
    if (!sc.tracks[0].sample) return
    const name = `DUMBOX ${this.stamp()} WAV.zip`
    try {
      const entries = this.exportedTracks(sc).map((t) => ({
        name: `${t.name}.wav`,
        data: encodeWavPcm24(this.renderForExport(t.sample, t.isBase), t.sample.sampleRate),
      }))
      const saved = await saveFile(writeZip(entries), name, ZIP_FILE)
      if (saved) this.showNotice(`Exported ${saved}`)
    } catch (e) {
      this.error = `Could not export: ${e instanceof Error ? e.message : e}`
    }
  }

  /**
   * One loop of what is playing now as a single WAV file: the base and every track's hits mixed, with Mute and Solo
   * as they are and every edit applied. All passes of an extended scene are included. 24-bit mono; the metronome is not.
   */
  async exportLoop() {
    const sc = this.scene
    const baseTrack = sc.tracks[0]
    if (!baseTrack.sample) return
    const anySolo = sc.tracks.some((t) => t.solo)
    const audible = (t: Track) => !t.mute && (!anySolo || t.solo)
    const frames = this.loopFrames(sc)
    const mix: MixTrack[] = []
    for (const t of sc.tracks) {
      if (t.id === BASE_ID || !t.sample || !audible(t)) continue
      const sample = renderSample(t.sample)
      mix.push({ sample, env: envelopeOf(t.sample.fx, sample.length), hits: this.loopHits(sc, t) })
    }
    const base = audible(baseTrack) ? renderSample(baseTrack.sample) : null
    const name = `DUMBOX ${this.stamp()} LOOP.wav`
    try {
      const loop = mixLoop(base, frames, sc.repeats, mix)
      if (!loop.some((x) => x !== 0)) {
        this.error = 'Nothing is audible to export'
        return
      }
      const saved = await saveFile(encodeWavPcm24(loop, baseTrack.sample.sampleRate), name, WAV_FILE)
      if (saved) this.showNotice(`Exported ${saved}`)
    } catch (e) {
      this.error = `Could not export: ${e instanceof Error ? e.message : e}`
    }
  }

  /** LIVE: the first press starts recording what is played; the next one stops it and saves it as a WAV file. */
  toggleLive() {
    const engine = this.engine
    if (!engine || this.liveStopping) return
    if (!this.liveRecording) {
      this.liveChunks = []
      this.liveFrames = 0
      this.liveSeconds = 0
      this.liveRecording = true
      engine.capture(true)
    } else {
      this.liveStopping = true
      engine.capture(false)
    }
  }

  /** Every piece has arrived: join them and save. */
  private async finishLive() {
    const engine = this.engine
    const chunks = this.liveChunks
    const frames = this.liveFrames
    this.liveChunks = []
    this.liveRecording = false
    this.liveStopping = false
    if (!engine || frames === 0) return
    const live = new Float32Array(frames)
    let at = 0
    for (const c of chunks) {
      live.set(c, at)
      at += c.length
    }
    if (!live.some((x) => x !== 0)) {
      this.error = 'Nothing was played to export'
      return
    }
    try {
      const saved = await saveFile(encodeWavPcm24(live, engine.sampleRate), `DUMBOX ${this.stamp()} LIVE.wav`, WAV_FILE)
      if (saved) this.showNotice(`Exported ${saved}`)
    } catch (e) {
      this.error = `Could not export: ${e instanceof Error ? e.message : e}`
    }
  }

  /** Ask for a project file and open it (on the MIX screen, as many as are chosen). Call straight from a click or key press. */
  async pickProject() {
    if (this.view === 'mix') {
      const files = await pickFiles()
      if (files.length) await this.addToMix(files)
      return
    }
    const file = await pickFile()
    if (file) await this.openProject(file)
  }

  /**
   * Open a project file. On the MIX screen it is added there. Inside a project the player is asked whether it takes
   * that project's place or goes to the MIX screen, unless there is nothing to replace yet.
   * Returns whether the file could be read.
   */
  async openProject(file: File): Promise<boolean> {
    if (this.inMix()) return this.addToMix([file])
    const project = await this.readProject(file)
    if (!project) return false
    // Where the player is by now: reading takes a moment.
    if (this.inMix()) this.addLoaded(file.name, project)
    else if (isBlankDeck(this.deck)) this.replaceProject(file.name, project)
    else this.openChoice = { name: file.name, project }
    return true
  }

  /** A method, so that the view is read again after an await (the player can move on while a file is read). */
  private inMix(): boolean {
    return this.view === 'mix'
  }

  /** The answer to "replace or add to MIX?" (null: neither). */
  answerOpen(answer: 'replace' | 'mix' | null) {
    const choice = this.openChoice
    this.openChoice = null
    if (!choice || !answer) return
    if (this.recordingId) {
      this.error = 'Finish recording first'
      return
    }
    if (answer === 'replace') this.replaceProject(choice.name, choice.project)
    else {
      this.showMix()
      this.addLoaded(choice.name, choice.project)
    }
  }

  /** Add project files to the MIX screen. What is playing carries on. Returns whether any was added. */
  async addToMix(files: File[]): Promise<boolean> {
    // A circle for each file there is room for, before the reading starts.
    const taken = this.decks.length === 1 && isBlankDeck(this.decks[0]) ? 0 : this.decks.length
    const room = Math.max(0, MAX_DECKS - taken - this.loading.length)
    const waiting = files.map((f, i) => (i < room ? { key: this.nextLoad++, name: projectLabel(f.name) } : null))
    this.loading.push(...waiting.filter((w) => w !== null))
    const done = (i: number) => (this.loading = this.loading.filter((l) => l.key !== waiting[i]?.key))

    let added = false
    try {
      // Let the circles be drawn: unpacking a project holds up the screen for a moment.
      if (room > 0) await new Promise((resolve) => setTimeout(resolve, 50))
      for (const [i, file] of files.entries()) {
        const project = await this.readProject(file)
        done(i)
        if (!project) continue
        // Full: the rest are left out, and the message says why.
        if (!this.addLoaded(file.name, project)) break
        added = true
      }
    } finally {
      files.forEach((_, i) => done(i))
    }
    return added
  }

  /** Read a project file, at the engine's sample rate. Reports the problem and returns null if it cannot be opened. */
  private async readProject(file: File): Promise<Project | null> {
    const engine = this.engine
    if (!engine) {
      this.error = 'Start the app first, then open the project'
      return null
    }
    if (this.recordingId) {
      this.error = 'Finish recording first'
      return null
    }
    try {
      return await this.atEngineRate(await decodeProject(new Uint8Array(await file.arrayBuffer())), engine)
    } catch (e) {
      this.error = `Could not open ${file.name}: ${e instanceof Error ? e.message : e}`
      return null
    }
  }

  /** Put a project in the place of the one the screen is inside. */
  private replaceProject(name: string, project: Project) {
    this.leaveProject()
    this.loadInto(this.deck, name, project)
    this.deck.out?.setMetronome(this.metronomeOn)
    this.showNotice(`Opened ${name}`)
  }

  /** Put a project on the MIX screen and select it. An untouched new project, alone there, makes way for it. */
  private addLoaded(name: string, project: Project): boolean {
    const deck = this.decks.length === 1 && isBlankDeck(this.decks[0]) ? this.decks[0] : this.addDeck()
    if (!deck) return false
    this.loadInto(deck, name, project)
    if (this.view === 'mix') this.deckId = deck.id
    this.showNotice(`Added ${name} to MIX`)
    return true
  }

  /** A project saved at another sample rate: convert its recordings, and the frame positions that go with them. */
  private async atEngineRate(project: Project, engine: AudioEngine): Promise<Project> {
    const converted = new Map<Float32Array, Float32Array>()
    for (const sc of project.scenes) {
      // Hits are frames of the base recording, so they scale with the base's rate.
      const baseRate = sc.tracks[0].sample?.sampleRate ?? engine.sampleRate
      for (const t of sc.tracks) {
        const scale = engine.sampleRate / baseRate
        t.hits = t.hits.map((h) => ({ ...h, at: h.at * scale, ...(h.len ? { len: h.len * scale } : {}) }))
        const s = t.sample
        if (!s || s.sampleRate === engine.sampleRate) continue
        const factor = engine.sampleRate / s.sampleRate
        let raw = converted.get(s.raw)
        if (!raw) {
          raw = await engine.resampleToEngineRate(s.raw, s.sampleRate)
          converted.set(s.raw, raw)
        }
        t.sample = {
          ...s,
          raw,
          sampleRate: engine.sampleRate,
          trimStart: Math.round(s.trimStart * factor),
          trimEnd: Math.min(raw.length, Math.round(s.trimEnd * factor)),
        }
      }
    }
    return project
  }

  /** Replace everything in a deck with a loaded project. It starts stopped. */
  private loadInto(deck: Deck, name: string, project: Project) {
    const out = deck.out!
    this.stopDeck(deck)
    // A new project starts at its own tempo, on its own (until it is made to follow the master, below).
    if (this.masterId === deck.id) this.releaseMaster()
    deck.synced = false
    deck.rate = 1
    out.reset()
    for (const [key, [deckId]] of this.pendingPush) if (deckId === deck.id) this.pendingPush.delete(key)

    deck.name = name
    deck.scenes = project.scenes.map((sc) => ({
      id: sc.id,
      selectedId: sc.selectedId,
      repeats: sc.repeats,
      tracks: sc.tracks.map((t) => ({
        ...t,
        sample: t.sample && { ...t.sample, fx: { ...t.sample.fx } },
      })),
    }))
    deck.sceneId = project.sceneId
    deck.flashes = {}
    deck.loopPosition = null
    // Numbering carries on after the highest number in the file.
    const highest = (prefix: string, ids: string[]) =>
      ids.reduce((m, id) => (id.startsWith(prefix) && /^\d+$/.test(id.slice(1)) ? Math.max(m, Number(id.slice(1))) : m), 0)
    deck.nextNumber = highest('t', deck.scenes.flatMap((sc) => sc.tracks.map((t) => t.id))) + 1
    deck.nextScene = Math.max(2, highest('s', deck.scenes.map((sc) => sc.id)) + 1)

    for (const sc of deck.scenes) {
      out.setRepeats(sc.id, sc.repeats)
      // The base first: it also places the other tracks' hits.
      for (const t of sc.tracks) if (t.sample) this.pushSample(deck, sc, t)
      this.pushAudible(deck, sc)
    }
    out.selectScene(deck.sceneId)
    // With a master on the MIX screen, a project that is opened follows it from the start (S can switch it off).
    if (this.masterId !== null && this.masterId !== deck.id && hasBaseNow(deck)) {
      deck.synced = true
      out.setSync('synced')
    }
    deck.saved = fingerprint(deck)
  }

  private showNotice(message: string) {
    this.notice = message
    setTimeout(() => {
      if (this.notice === message) this.notice = null
    }, 3000)
  }

  /** Dropped audio files: the first becomes the base if there is none yet; every other file becomes a new track. */
  async importFiles(files: File[]) {
    const engine = this.engine
    if (!engine) {
      this.error = 'Start a project first, then drop the file'
      return
    }
    if (this.recordingId) {
      this.error = 'Finish recording first'
      return
    }
    // Project files: on the MIX screen they are all added; inside a project the first is opened. Anything else
    // dropped with them is ignored.
    const projects = files.filter((f) => /\.(dumbox|drumbox)$/i.test(f.name))
    if (projects.length) {
      if (this.view === 'mix') await this.addToMix(projects)
      else await this.openProject(projects[0])
      return
    }
    if (this.view === 'mix') {
      this.error = 'Open a project first, then drop the audio'
      return
    }
    const deck = this.deck
    for (const file of files) {
      const raw = await this.readAudio(file)
      if (!raw) continue
      const sc = sceneById(deck, deck.sceneId)!
      let t = sc.tracks[0]
      if (t.sample) {
        t = this.createTrack(deck, sc)
        t.name = trackNameFor(file.name, t.name)
      }
      this.assignSample(deck, sc, t, raw)
      await this.iconFromVideo(file, t)
    }
  }

  /** A video's picture becomes the icon of the track that got its sound. Anything else leaves the icon as it was. */
  private async iconFromVideo(file: File, t: Track) {
    if (!looksLikeVideo(file)) return
    const icon = await makeVideoIcon(file)
    if (icon) t.icon = icon
  }

  /** Decode an audio file for use as a sample. Reports the problem and returns null if it cannot be used. */
  private async readAudio(file: File): Promise<Float32Array | null> {
    const engine = this.engine
    if (!engine) return null
    try {
      const raw = await engine.decodeFile(file)
      if (raw.length > MAX_IMPORT_SEC * engine.sampleRate) {
        this.error = `${file.name} is longer than ${MAX_IMPORT_SEC} s`
        return null
      }
      if (raw.length < MIN_RECORDING_SEC * engine.sampleRate) {
        this.error = `${file.name} is empty`
        return null
      }
      return raw
    } catch {
      this.error = `Could not read ${file.name}`
      return null
    }
  }

  /** Ask for an audio file and make it the sound of a track (the Rec menu's Import sample). Call straight from a click. */
  async importSample(id: TrackId) {
    if (!this.engine || this.recordingId) return
    const deck = this.deck
    const sc = this.scene
    const file = await pickFile(AUDIO_ACCEPT)
    if (!file) return
    const raw = await this.readAudio(file)
    const t = sc.tracks.find((x) => x.id === id)
    if (!raw || !t || this.recordingId) return
    this.assignSample(deck, sc, t, raw)
    this.showNotice(`Imported ${file.name} in ${t.name}`)
    // After the sound, so that it does not have to wait for the picture.
    await this.iconFromVideo(file, t)
  }

  // --- Editing -----------------------------------------------------------

  /** The ⋯ button. The settings are under the tracks, so an open editor makes way for them. */
  toggleSettings() {
    if (this.editingId) this.closeEditor()
    this.settingsOpen = !this.settingsOpen
  }

  openEditor(id: TrackId) {
    if (!this.find(id)?.sample) return
    this.select(id)
    this.settingsOpen = false
    this.editingId = id
    this.position = null
    this.deck.out?.watch(id)
    // The base editor works on the running loop.
    if (id === BASE_ID) {
      this.syncAudible()
      const startsLoop = !this.playing
      if (startsLoop) this.togglePlay()
      this.stopAfterEditor = startsLoop
    }
  }

  closeEditor() {
    this.deck.out?.stopAudition()
    this.deck.out?.watch(null)
    this.editingId = null
    this.position = null
    if (this.stopAfterEditor) this.stopDeck(this.deck)
    this.stopAfterEditor = false
    this.syncAudible()
  }

  setTrim(id: TrackId, trimStart: number, trimEnd: number) {
    this.trim(this.deck, this.scene, id, trimStart, trimEnd)
  }

  private trim(deck: Deck, sc: Scene, id: TrackId, trimStart: number, trimEnd: number) {
    const t = sc.tracks.find((x) => x.id === id)
    if (!t?.sample) return
    t.sample.trimStart = trimStart
    t.sample.trimEnd = trimEnd
    this.schedulePush(deck, sc, id)
  }

  /** Whether the trim points cut anything off the recording (what the Trim button works on). */
  isTrimmed(id: TrackId): boolean {
    const s = this.find(id)?.sample
    return !!s && (s.trimStart > 0 || s.trimEnd < s.raw.length)
  }

  /**
   * Throw away what lies outside the trim points, so the recording becomes just the part between them.
   * The sound stays exactly as it is heard; only the unused ends are gone (and with them the room to widen the trim).
   */
  trimToSelection(id: TrackId) {
    const t = this.find(id)
    const s = t?.sample
    if (!t || !s || !this.isTrimmed(id) || this.recordingId) return
    const start = Math.max(0, Math.min(s.trimStart, s.raw.length))
    const end = Math.max(start + 1, Math.min(s.trimEnd, s.raw.length))
    if (id === BASE_ID) {
      // The hits of every track are placed in the base's raw frames: move them with it, and drop those that were
      // outside the loop, as they could never play again.
      for (const other of this.tracks) {
        other.hits = other.hits
          .filter((h) => h.at >= start && h.at < end)
          .map((h) => ({ ...h, at: h.at - start }))
      }
    }
    s.raw = s.raw.slice(start, end)
    s.trimStart = 0
    s.trimEnd = s.raw.length
    this.pushSample(this.deck, this.scene, t)
    this.showNotice(`Trimmed ${t.name}`)
  }

  /** One sound as a WAV file with all its edits applied (trim, reverse, pitch, effects and envelope). */
  async exportSample(id: TrackId) {
    const t = this.find(id)
    if (!t?.sample) return
    const name = `${t.name.replace(/[\\/:*?"<>|]/g, '_') || 'sample'}.wav`
    try {
      const bytes = encodeWavPcm24(this.renderForExport(t.sample, id === BASE_ID), t.sample.sampleRate)
      const saved = await saveFile(bytes, name, WAV_FILE)
      if (saved) this.showNotice(`Exported ${saved}`)
    } catch (e) {
      this.error = `Could not export: ${e instanceof Error ? e.message : e}`
    }
  }

  setReverse(id: TrackId, reverse: boolean) {
    const t = this.find(id)
    if (!t?.sample || t.sample.fx.reverse === reverse) return
    if (id === BASE_ID) {
      // Mirror the hits inside the loop so each keeps its place in time while the audio under it flips.
      const { start, end } = this.baseRange(this.scene)
      for (const other of this.tracks) {
        other.hits = other.hits.map((h) =>
          h.at >= start && h.at < end ? { ...h, at: Math.max(start, start + end - 1 - h.at) } : h,
        )
      }
    }
    t.sample.fx.reverse = reverse
    this.schedulePush(this.deck, this.scene, id)
  }

  setFx(id: TrackId, key: FxKnob, value: number) {
    const t = this.find(id)
    if (!t?.sample) return
    t.sample.fx[key] = value
    // The envelope is played by the engine, so changing it needs no new render.
    if (ENVELOPE_KEYS.includes(key)) this.pushEnvelope(this.deck, this.scene, t)
    else this.schedulePush(this.deck, this.scene, id)
  }

  /** Change several envelope settings at once (a drag on the waveform moves two at a time). */
  setEnvelope(id: TrackId, patch: Partial<Pick<FxParams, 'attack' | 'decay' | 'sustain' | 'release'>>) {
    const t = this.find(id)
    if (!t?.sample || id === BASE_ID) return
    Object.assign(t.sample.fx, patch)
    this.pushEnvelope(this.deck, this.scene, t)
  }

  /** Send a track's envelope to the engine, in frames of its rendered sample. */
  private pushEnvelope(deck: Deck, sc: Scene, t: Track) {
    if (!t.sample || t.id === BASE_ID) return
    deck.out?.setEnvelope(sc.id, t.id, envelopeOf(t.sample.fx, renderedLength(t.sample)))
  }

  /**
   * The editor's play action (Space or the play button).
   * Base: restart the loop; a second call before it reaches the end sets the loop end there.
   * Other tracks: play the sound once from the start. With INPUT on while the loop runs it is a hit like any other,
   * placed on the loop.
   */
  preview(id: TrackId) {
    // Not while recording: the loop would leak into the microphone, and a base tap would restart it.
    if (!this.engine || this.recordingId) return
    if (id === BASE_ID) {
      this.deck.out?.tapBase()
      this.deck.playing = true
    } else if (this.inputOn && this.playing) {
      this.deck.out?.trigger(id)
    } else {
      this.deck.out?.audition(id)
    }
  }

  // --- Settings ----------------------------------------------------------

  setLatencyOffset(ms: number) {
    this.latencyOffsetMs = ms
    if (this.engine) this.engine.latencyOffsetMs = ms
  }

  /** Read the list of inputs and outputs again (at start, and when something is plugged in or out). */
  async refreshDevices() {
    try {
      const found = await listAudioDevices()
      // Once the names have been shown, a list without them (Safari hides them while no microphone is open) is not newer news.
      if (found.named || !this.devicesNamed) this.applyDevices(found)
    } catch {
      // No list: the choices stay as they are.
    }
  }

  private applyDevices(found: AudioDevices) {
    this.inputDevices = found.inputs
    this.outputDevices = found.outputs
    this.devicesNamed = found.named
  }

  /** Show the device names: the browser hides them until the microphone has been allowed once. */
  async allowDevices() {
    try {
      const found = await this.engine?.showDeviceNames()
      if (found) this.applyDevices(found)
    } catch (e) {
      this.error = `Microphone unavailable: ${String(e)}`
    }
  }

  /** Record from this microphone (null: the system's choice). Takes effect at the next recording. */
  chooseInput(id: string | null) {
    this.inputId = id
    saveDevice('input', id)
    this.engine?.setInputDevice(id)
  }

  /** Play through this output (null: the system's choice). */
  async chooseOutput(id: string | null, remember = true) {
    try {
      await this.engine?.setOutputDevice(id)
      this.outputId = id
      if (remember) saveDevice('output', id)
    } catch (e) {
      // The saved device is gone or refused: go back to the system's choice.
      this.outputId = null
      saveDevice('output', null)
      this.error = `Output unavailable: ${String(e)}`
    }
  }

  // --- Engine sync -------------------------------------------------------

  /** Coalesce rapid edits (slider drags) into one render per animation frame. */
  private schedulePush(deck: Deck, sc: Scene, id: TrackId) {
    this.pendingPush.set(`${deck.id}/${sc.id}/${id}`, [deck.id, sc.id, id])
    if (this.pushFrame) return
    this.pushFrame = requestAnimationFrame(() => {
      this.pushFrame = 0
      for (const [deckId, sceneId, trackId] of this.pendingPush.values()) {
        const owner = this.decks.find((d) => d.id === deckId)
        const target = owner && sceneById(owner, sceneId)
        const t = target?.tracks.find((x) => x.id === trackId)
        if (owner && target && t) this.pushSample(owner, target, t)
      }
      this.pendingPush.clear()
    })
  }

  private pushSample(deck: Deck, sc: Scene, t: Track) {
    const out = deck.out
    if (!out) return
    // Svelte does not proxy typed arrays, so reading the raw buffer here is cheap.
    const buffer = t.sample ? renderSample(t.sample) : null
    if (t.id === BASE_ID) {
      out.setBase(sc.id, buffer)
      // The loop moved inside the raw recording: re-place every track's hits.
      for (const other of sc.tracks) {
        if (other.id !== BASE_ID) out.setHits(sc.id, other.id, this.loopHits(sc, other))
      }
    } else {
      out.setSample(sc.id, t.id, buffer)
      // The length the envelope is measured against may have changed with the trim or pitch.
      this.pushEnvelope(deck, sc, t)
    }
  }
}

/** Peaks below this (-60 dB) are treated as silence. */
const SILENCE_PEAK = 0.001

/** Describe why a recording is unusable, or return null if it is fine. */
function recordingProblem(raw: Float32Array, sampleRate: number): string | null {
  if (raw.length < MIN_RECORDING_SEC * sampleRate) return `No audio captured (${raw.length} samples)`
  let peak = 0
  for (const v of raw) peak = Math.max(peak, Math.abs(v))
  return peak < SILENCE_PEAK ? 'Recording is silent' : null
}

function sceneById(deck: Deck, id: SceneId): Scene | undefined {
  return deck.scenes.find((s) => s.id === id)
}

/** Whether the scene a project is on has a loop to play. */
export function hasBaseNow(deck: Deck): boolean {
  return !!sceneById(deck, deck.sceneId)?.tracks[0].sample
}

/** Nothing has been recorded or loaded in any scene. */
function isEmptyDeck(deck: Deck): boolean {
  return deck.scenes.every((sc) => sc.tracks.every((t) => !t.sample))
}

const arrayIds = new WeakMap<object, number>()
let nextArrayId = 1

/**
 * Everything of a project that is saved in its file, as a string to compare. Which scene and track are selected is
 * left out: looking around is not a change. Recordings are compared by identity, as they are never written over.
 */
function fingerprint(deck: Deck): string {
  const scenes = deck.scenes.map((sc) => [
    sc.id,
    sc.repeats,
    sc.tracks.map((t) => [t.id, t.name, t.mute, t.solo, t.icon, t.hits, t.sample]),
  ])
  return JSON.stringify(scenes, (_, value: unknown) => {
    if (!ArrayBuffer.isView(value)) return value
    let id = arrayIds.get(value)
    if (id === undefined) arrayIds.set(value, (id = nextArrayId++))
    return id
  })
}

/** A new project nobody has put anything in: another one can take its place without asking. */
function isBlankDeck(deck: Deck): boolean {
  return deck.name === null && deck.scenes.length === 1 && deck.scenes[0].tracks.length === 1 && isEmptyDeck(deck)
}

/** A project's name as shown, without the extension. */
export function deckLabel(deck: Deck): string {
  return deck.name === null ? 'UNTITLED' : projectLabel(deck.name)
}

function projectLabel(fileName: string): string {
  return fileName.replace(/\.(dumbox|drumbox)$/i, '')
}

function newDeck(id: string): Deck {
  return {
    id,
    name: null,
    saved: null,
    scenes: [newScene(INITIAL_SCENE)],
    sceneId: INITIAL_SCENE,
    playing: false,
    loopPosition: null,
    flashes: {},
    loopStarts: 0,
    mute: false,
    solo: false,
    volume: 1,
    synced: false,
    rate: 1,
    nextNumber: 1,
    nextScene: 2,
    out: null,
  }
}

function newTrack(id: TrackId, name: string): Track {
  return { id, name, sample: null, hits: [], mute: false, solo: false, icon: null }
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

/** "C4" for note 60 (middle C). */
function noteName(note: number): string {
  return `${NOTE_NAMES[note % 12]}${Math.floor(note / 12) - 1}`
}

/** The file name without its extension, as a track name. */
function trackNameFor(fileName: string, fallback: string): string {
  const name = fileName.replace(/\.[^.]*$/, '').replace(/\s+/g, ' ').trim().slice(0, MAX_NAME_LENGTH)
  return name || fallback
}

function newScene(id: SceneId): Scene {
  return { id, repeats: 1, tracks: [newTrack(BASE_ID, 'BASE')], selectedId: BASE_ID }
}

/** A copy that shares the recording (never modified) but not the edits or hits. */
function cloneTrack(t: Track): Track {
  return {
    ...t,
    sample: t.sample ? { ...t.sample, fx: { ...t.sample.fx } } : null,
    hits: t.hits.map((h) => ({ ...h })),
  }
}

export const studio = new Studio()

// Debug handle for the browser console during development.
if (import.meta.env.DEV) (globalThis as unknown as { studio: Studio }).studio = studio
