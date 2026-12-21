// Keyboard control. All key bindings live here; they act on the selected track.

import { BASE_ID } from '../engine/types'
import { camera } from './camera.svelte'
import { menu } from './menu.svelte'
import { studio } from './studio.svelte'

/** What a key does on key-down. May return what releasing the key must undo. */
type Action = () => void | (() => void)

/** Keys held down right now, with their release actions. */
const held = new Map<string, () => void>()

/** Keys that keep acting while held down. */
const REPEATABLE = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'])

/** True while the player is typing into a text field (renaming a track): the keys are theirs then. */
function isTyping(e: KeyboardEvent): boolean {
  const t = e.target
  return t instanceof HTMLTextAreaElement || (t instanceof HTMLInputElement && t.type === 'text')
}

/**
 * The on-screen keyboard's computer keys, as semitones above its lowest C. Two rows laid out like a piano:
 * the Z row is the white keys, and the A row above it holds the black keys between them (S is C#, D is D#, ...).
 */
export const NOTE_KEYS = [
  { code: 'KeyZ', offset: 0, label: 'Z' },
  { code: 'KeyS', offset: 1, label: 'S' },
  { code: 'KeyX', offset: 2, label: 'X' },
  { code: 'KeyD', offset: 3, label: 'D' },
  { code: 'KeyC', offset: 4, label: 'C' },
  { code: 'KeyV', offset: 5, label: 'V' },
  { code: 'KeyG', offset: 6, label: 'G' },
  { code: 'KeyB', offset: 7, label: 'B' },
  { code: 'KeyH', offset: 8, label: 'H' },
  { code: 'KeyN', offset: 9, label: 'N' },
  { code: 'KeyJ', offset: 10, label: 'J' },
  { code: 'KeyM', offset: 11, label: 'M' },
  { code: 'Comma', offset: 12, label: ',' },
  { code: 'KeyL', offset: 13, label: 'L' },
  { code: 'Period', offset: 14, label: '.' },
  { code: 'Semicolon', offset: 15, label: ';' },
  { code: 'Slash', offset: 16, label: '/' },
]
const NOTE_OF_KEY = new Map(NOTE_KEYS.map((k) => [k.code, k.offset]))

/** While the keyboard is open: the octave keys (by the character, so they work on any layout) and the note keys. */
function keyboardAction(code: string, e: KeyboardEvent): Action | null {
  if (e.key === '-' || e.key === '_' || code === 'NumpadSubtract') return () => studio.shiftOctave(-1)
  if (e.key === '+' || e.key === '=' || code === 'NumpadAdd') return () => studio.shiftOctave(1)
  const offset = NOTE_OF_KEY.get(code)
  if (offset === undefined) return null
  const note = studio.keyboardBase + offset
  if (note > 127) return null
  return () => {
    studio.softKeyOn(note)
    return () => studio.softKeyOff(note)
  }
}

/** The number keys (also on the numeric pad) as their digit: 0 is the base, 1-9 are the first nine tracks above it. */
function digitOf(code: string): number | null {
  const m = /^(?:Digit|Numpad)([0-9])$/.exec(code)
  return m ? Number(m[1]) : null
}

/** The MIX screen: the keys act on whole projects, the selected one or, for 1 - 9, by their place in the list. */
function mixAction(code: string): Action | null {
  const id = studio.deckId
  const digit = digitOf(code)
  if (digit !== null) {
    const deck = studio.decks[digit - 1]
    return deck ? () => studio.toggleDeckMute(deck.id) : null
  }
  switch (code) {
    case 'Space':
    case 'Enter':
    case 'NumpadEnter':
      return () => studio.toggleDeckPlay(id)
    case 'ArrowUp': // the list reads downward, so up is the previous project
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight': {
      const delta = code === 'ArrowUp' || code === 'ArrowLeft' ? -1 : 1
      const next = studio.decks[studio.decks.findIndex((d) => d.id === id) + delta]
      return next ? () => studio.selectDeck(next.id) : null
    }
    case 'KeyS':
      return () => studio.toggleDeckSolo(id)
    case 'KeyM':
      return () => studio.toggleDeckMute(id)
    case 'KeyE':
      return () => studio.enterDeck(id)
    default:
      return null
  }
}

function actionFor(code: string, e: KeyboardEvent): Action | null {
  if (studio.view === 'mix') return mixAction(code)
  const editing = studio.editingId
  const id = studio.selectedId

  // With the keyboard open its keys come first: S and M play notes instead of Solo and Mute.
  if (studio.keyboardOpen) {
    const action = keyboardAction(code, e)
    if (action) return action
  }

  // 0-9 switch Mute of the base and the first nine tracks, whichever is selected. Further tracks have no key.
  const digit = digitOf(code)
  if (digit !== null) {
    const target = studio.tracks[digit]
    return target ? () => studio.toggleMute(target.id) : null
  }

  switch (code) {
    case 'Space':
      if (editing) return () => studio.preview(editing)
      // The base has no hit button, so Space runs the loop while it is selected.
      if (id === BASE_ID) return () => studio.togglePlay()
      return () => {
        studio.pressStart(id)
        return () => studio.pressEnd(id)
      }
    case 'Enter':
    case 'NumpadEnter':
      return editing ? null : () => studio.togglePlay()
    case 'Backspace': // the "delete" key on Mac keyboards
    case 'Delete':
      if (editing || id === BASE_ID) return null
      return () => {
        studio.deleteStart(id)
        return () => studio.deleteEnd(id)
      }
    case 'KeyR':
      // While something is recording, R stops it, whichever track is selected. In the editor it records that track.
      return () => void studio.toggleRecord(studio.recordingId ?? editing ?? id)
    case 'ArrowUp': // the stack grows upward, so up is the next track
    case 'ArrowDown':
      // A focused slider keeps its own arrow keys.
      if (editing || e.target instanceof HTMLInputElement) return null
      return () => studio.moveSelection(code === 'ArrowUp' ? 1 : -1)
    case 'KeyS':
      return () => studio.toggleSolo(id)
    case 'KeyM':
      return () => studio.toggleMute(id)
    case 'KeyE':
      return () => (editing ? studio.closeEditor() : studio.openEditor(id))
    case 'Escape': // up to the MIX screen (TOP); INPUT is switched by its button only
      return () => studio.showMix()
    default:
      return null
  }
}

export function keyDown(e: KeyboardEvent) {
  // A yes / no question is the only thing to answer while it is up: Escape says no.
  if (studio.question) {
    if (e.code === 'Escape') studio.answerQuestion(false)
    if (e.metaKey || e.ctrlKey) e.preventDefault()
    return
  }
  // The "replace or add to MIX?" question is the only thing to answer while it is up.
  if (studio.openChoice) {
    if (e.code === 'Escape') studio.answerOpen(null)
    if (e.metaKey || e.ctrlKey) e.preventDefault()
    return
  }
  // Cmd/Ctrl+S saves the project and Cmd/Ctrl+O opens one.
  if (studio.engine && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey && (e.code === 'KeyS' || e.code === 'KeyO')) {
    e.preventDefault()
    if (e.repeat) return
    if (e.code === 'KeyS') void studio.saveProject()
    else void studio.pickProject()
    return
  }
  // While the camera window is open its keys are the only ones: Space or Enter takes the picture, Escape cancels.
  if (camera.open) {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    e.preventDefault()
    if (e.repeat) return
    if (e.code === 'Escape') camera.cancel()
    else if (e.code === 'Space' || e.code === 'Enter' || e.code === 'NumpadEnter') void camera.snap()
    return
  }
  // An open menu takes Escape for itself (the key that usually goes up to TOP); other keys carry on as usual.
  if (menu.shown && e.code === 'Escape') {
    e.preventDefault()
    menu.close()
    return
  }
  // Leave other browser shortcuts such as Cmd+R alone.
  if (!studio.engine || e.metaKey || e.ctrlKey || e.altKey || isTyping(e)) return
  const action = actionFor(e.code, e)
  if (!action) return
  // Also stops a focused button or slider from reacting to the key.
  e.preventDefault()
  if ((e.repeat && !REPEATABLE.has(e.code)) || held.has(e.code)) return
  const release = action()
  if (release) held.set(e.code, release)
}

export function keyUp(e: KeyboardEvent) {
  if (!studio.engine || isTyping(e)) return
  // Some browsers click a focused button when Space is released.
  if (e.code === 'Space') e.preventDefault()
  held.get(e.code)?.()
  held.delete(e.code)
}

/** The window lost focus, so no key-up will arrive. */
export function releaseAll() {
  for (const release of held.values()) release()
  held.clear()
}
