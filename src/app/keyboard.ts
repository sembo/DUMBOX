// Keyboard control. All key bindings live here; they act on the selected track.

import { BASE_ID } from '../engine/types'
import { studio } from './studio.svelte'

/** What a key does on key-down. May return what releasing the key must undo. */
type Action = () => void | (() => void)

/** Keys held down right now, with their release actions. */
const held = new Map<string, () => void>()

function actionFor(code: string): Action | null {
  const editing = studio.editingId
  const id = studio.selectedId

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
      // While something is recording, R stops it, whichever track is selected.
      return editing ? null : () => void studio.toggleRecord(studio.recordingId ?? id)
    case 'KeyE':
      return () => (editing ? studio.closeEditor() : studio.openEditor(id))
    case 'Escape':
      return () => studio.toggleInput()
    default:
      return null
  }
}

export function keyDown(e: KeyboardEvent) {
  // Leave browser shortcuts such as Cmd+R alone.
  if (!studio.engine || e.metaKey || e.ctrlKey || e.altKey) return
  const action = actionFor(e.code)
  if (!action) return
  // Also stops a focused button or slider from reacting to the key.
  e.preventDefault()
  if (e.repeat || held.has(e.code)) return
  const release = action()
  if (release) held.set(e.code, release)
}

export function keyUp(e: KeyboardEvent) {
  if (!studio.engine) return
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
