// What a Rec button does besides recording: a right-click (or a long press with a finger) opens a menu that fills
// the track with a generated sound or an audio file instead, or sets the picture on the circle. Shared by the Rec button on a track's circle and the one in the editor.

import { menu } from '../app/menu.svelte'
import { studio } from '../app/studio.svelte'
import { SOUNDS } from '../engine/dsp/generate'
import type { TrackId } from '../engine/types'

/** How long a finger must stay down for a long press. */
export const LONG_PRESS_MS = 500

/** The event handlers of one Rec button, for the track `id()` gives. */
export function recPress(id: () => TrackId) {
  let timer = 0
  /** After a long press opened the menu, the release must not also count as a tap on Rec. */
  let swallowTap = false

  function open(x: number, y: number) {
    if (studio.recordingId !== null) return
    menu.show(x, y, [
      ...SOUNDS.map((s) => ({ label: `Insert ${s.label}`, action: () => studio.insertSound(id(), s.kind) })),
      { label: 'Import sample…', action: () => void studio.importSample(id()) },
      { label: 'Set Icon…', action: () => iconMenu(x, y) },
      ...(studio.tracks.find((t) => t.id === id())?.icon ? [{ label: 'Remove Icon', action: () => studio.clearIcon(id()) }] : []),
    ])
  }

  /** Where the picture comes from. Opens in the same place, as the next step of "Set Icon…". */
  function iconMenu(x: number, y: number) {
    menu.show(x, y, [
      { label: 'Take Photo', action: () => void studio.chooseIcon(id(), 'camera') },
      { label: 'Photo Library', action: () => void studio.chooseIcon(id(), 'library') },
      { label: 'Choose File', action: () => void studio.chooseIcon(id(), 'file') },
    ])
  }

  return {
    context(e: MouseEvent) {
      e.preventDefault()
      open(e.clientX, e.clientY)
    },
    down(e: PointerEvent) {
      swallowTap = false
      if (e.pointerType !== 'touch') return
      const { clientX, clientY } = e
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        swallowTap = true
        // A little away from the finger, so the first item is not under it.
        open(clientX, clientY + 24)
      }, LONG_PRESS_MS)
    },
    up() {
      window.clearTimeout(timer)
    },
    click() {
      if (swallowTap) {
        swallowTap = false
        return
      }
      void studio.toggleRecord(id())
    },
  }
}
