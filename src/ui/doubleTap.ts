// A Svelte action: run `handler` when the element is double-clicked or double-tapped.
// Done with pointer events because a double-tap does not reliably produce a "dblclick" on phones.

const MAX_GAP_MS = 400
/** A tap that moves more than this is a drag (of a slider thumb, say), not a tap. */
const MAX_MOVE_PX = 6

export function doubleTap(node: HTMLElement, handler: () => void) {
  let run = handler
  let downX = 0
  let downY = 0
  let lastTap = 0

  const down = (e: PointerEvent) => {
    if (e.button !== 0) return
    downX = e.clientX
    downY = e.clientY
  }
  const up = (e: PointerEvent) => {
    // Only the primary button: a right-click opens a menu, it is not half of a double click.
    if (e.button !== 0) return
    if (Math.hypot(e.clientX - downX, e.clientY - downY) > MAX_MOVE_PX) {
      lastTap = 0
      return
    }
    const now = performance.now()
    if (now - lastTap < MAX_GAP_MS) {
      lastTap = 0
      run()
    } else {
      lastTap = now
    }
  }

  node.addEventListener('pointerdown', down)
  node.addEventListener('pointerup', up)
  return {
    update(next: () => void) {
      run = next
    },
    destroy() {
      node.removeEventListener('pointerdown', down)
      node.removeEventListener('pointerup', up)
    },
  }
}
