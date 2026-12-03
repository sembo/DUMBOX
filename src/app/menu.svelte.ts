// The context menu (right-click, or a long press on a phone). One at a time; App.svelte draws it.

export interface MenuItem {
  label: string
  action: () => void
}

class Menu {
  shown = $state(false)
  x = $state(0)
  y = $state(0)
  items = $state.raw<MenuItem[]>([])

  show(x: number, y: number, items: MenuItem[]) {
    this.x = x
    this.y = y
    this.items = items
    this.shown = true
  }

  close() {
    this.shown = false
  }

  /** Choose an item: the menu closes first, so the action sees a clean screen. */
  choose(item: MenuItem) {
    this.close()
    item.action()
  }
}

export const menu = new Menu()
