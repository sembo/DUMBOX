<script lang="ts">
  import { menu } from '../app/menu.svelte'
  import { studio, type Track } from '../app/studio.svelte'
  import { BASE_ID, MAX_REPEATS } from '../engine/types'
  import { at } from './at'
  import Dial from './Dial.svelte'
  import { doubleTap } from './doubleTap'
  import Icon from './Icon.svelte'
  import { LONG_PRESS_MS, recPress } from './recPress'

  let { track }: { track: Track } = $props()

  const isBase = $derived(track.id === BASE_ID)
  const recording = $derived(studio.recordingId === track.id)
  const hasSample = $derived(track.sample !== null)
  const selected = $derived(studio.selectedId === track.id)

  let panel = $state<HTMLElement>()
  // Keep the selected track in view when the arrow keys move it.
  $effect(() => {
    if (selected) panel?.scrollIntoView({ block: 'nearest' })
  })

  // Renaming: double-click (or double-tap) the name.
  let renaming = $state(false)
  let lastTap = 0
  function nameTap() {
    const now = performance.now()
    if (now - lastTap < 400) {
      lastTap = 0
      renaming = true
    } else {
      lastTap = now
    }
  }
  function focusAll(input: HTMLInputElement) {
    input.focus()
    input.select()
  }
  function commitName(input: HTMLInputElement) {
    if (!renaming) return
    renaming = false
    studio.rename(track.id, input.value)
  }
  function nameKey(e: KeyboardEvent) {
    if (e.isComposing) return
    if (e.key === 'Enter') commitName(e.currentTarget as HTMLInputElement)
    else if (e.key === 'Escape') renaming = false
  }

  // Touching anything in the panel selects the track, except the scene length buttons.
  function panelDown(e: PointerEvent) {
    if (!(e.target as Element).closest('.length')) studio.select(track.id)
  }

  // Pointer-down (not click) so the hit lands the moment the finger touches.
  function hitDown(e: PointerEvent) {
    e.preventDefault()
    studio.trigger(track.id)
  }

  function eraseDown(e: PointerEvent) {
    // Only the primary button (a right-click opens the menu); Ctrl+click is a right-click on a Mac.
    if (e.button !== 0 || e.ctrlKey) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    studio.deleteStart(track.id)
  }
  function eraseUp() {
    studio.deleteEnd(track.id)
  }

  // Menus. Right-click, or on a phone (no right button) a long press on Rec.
  function eraseMenu(e: MouseEvent) {
    e.preventDefault()
    menu.show(e.clientX, e.clientY, [{ label: 'Delete All', action: () => studio.clearHits(track.id) }])
  }
  const rec = recPress(() => track.id)

  // The circle itself (not a button on it): right-click, or a long press with a finger, opens a menu with Delete Track.
  function dialMenu(x: number, y: number) {
    menu.show(x, y, [{ label: 'Delete Track', action: () => studio.removeTrack(track.id) }])
  }
  function dialContext(e: MouseEvent) {
    if ((e.target as Element).closest('button')) return
    e.preventDefault()
    dialMenu(e.clientX, e.clientY)
  }
  let dialTimer = 0
  let dialFrom = { x: 0, y: 0 }
  function dialDown(e: PointerEvent) {
    if (isBase || e.button !== 0 || e.ctrlKey || (e.target as Element).closest('button')) return
    dialFrom = { x: e.clientX, y: e.clientY }
    window.clearTimeout(dialTimer)
    dialTimer = window.setTimeout(() => dialMenu(dialFrom.x, dialFrom.y + 24), LONG_PRESS_MS)
  }
  function dialMove(e: PointerEvent) {
    // A finger that has moved is scrolling, not pressing.
    if (Math.hypot(e.clientX - dialFrom.x, e.clientY - dialFrom.y) > 10) window.clearTimeout(dialTimer)
  }
  function dialUp() {
    window.clearTimeout(dialTimer)
  }
</script>

<Dial
  bind:element={panel}
  large={isBase}
  {selected}
  {recording}
  icon={track.icon}
  flash={studio.flashes[track.id] ?? 0}
  loop={isBase && hasSample ? studio.loopPosition : undefined}
  onpointerdowncapture={panelDown}
  dial={{
    oncontextmenu: isBase ? undefined : dialContext,
    onpointerdown: dialDown,
    onpointermove: dialMove,
    onpointerup: dialUp,
    onpointercancel: dialUp,
  }}
>
    {#if isBase || !hasSample}
      <button
        class="btn center rec"
        class:active={recording}
        aria-label="Rec"
        onclick={rec.click}
        oncontextmenu={rec.context}
        onpointerdown={rec.down}
        onpointerup={rec.up}
        onpointercancel={rec.up}
        onpointerleave={rec.up}
      >
        <Icon name="rec" size={30} />
      </button>
    {:else}
      <!-- Once there is a sound, the middle is the Play button. -->
      <button
        class="btn center hit"
        class:active={studio.pressed[track.id]}
        aria-label="Play"
        onpointerdown={hitDown}
      >
        <Icon name="hit" size={30} />
      </button>
    {/if}

    <button class="btn" style={at(0)} aria-label="Edit" disabled={!hasSample} onclick={() => studio.openEditor(track.id)}>
      <Icon name="edit" />
    </button>

    {#if isBase}
      <!-- Base: 3 solo, 5 longer scene, 7 shorter scene, 9 mute. The scene's length: + pastes a copy of the last pass after the end of the loop, - removes the last copy. -->
      <button
        class="btn length"
        style={at(150)}
        aria-label="Copy scene and append"
        disabled={!studio.hasBase || studio.recordingId !== null || studio.scene.repeats >= MAX_REPEATS}
        onclick={() => studio.extendScene()}
      >
        <Icon name="add" />
      </button>
      <button class="btn latch" class:active={track.solo} style={at(90)} aria-label="Solo" onclick={() => studio.toggleSolo(track.id)}>
        <Icon name="solo" />
      </button>
      <button class="btn latch" class:active={track.mute} style={at(270)} aria-label="Mute" onclick={() => studio.toggleMute(track.id)}>
        <Icon name="mute" />
      </button>
      <button
        class="btn length"
        style={at(210)}
        aria-label="Remove last copy"
        disabled={studio.scene.repeats <= 1 || studio.recordingId !== null}
        onclick={() => studio.shrinkScene()}
      >
        <Icon name="minus" />
      </button>
    {:else}
      <!-- Track: 3 solo, 6 erase, 9 mute. -->
      <button class="btn latch" class:active={track.solo} style={at(90)} aria-label="Solo" onclick={() => studio.toggleSolo(track.id)}>
        <Icon name="solo" />
      </button>
      <button
        class="btn"
        class:active={studio.deleting[track.id]}
        style={at(180)}
        aria-label="Delete"
        disabled={!hasSample}
        onpointerdown={eraseDown}
        oncontextmenu={eraseMenu}
        use:doubleTap={() => studio.clearHits(track.id)}
        onpointerup={eraseUp}
        onpointercancel={eraseUp}
        onlostpointercapture={eraseUp}
      >
        <Icon name="erase" />
      </button>
      <button class="btn latch" class:active={track.mute} style={at(270)} aria-label="Mute" onclick={() => studio.toggleMute(track.id)}>
        <Icon name="mute" />
      </button>
    {/if}

  {#snippet label()}
    {#if renaming}
      <input
        class="rename"
        type="text"
        maxlength="16"
        aria-label="Track name"
        value={track.name}
        use:focusAll
        onkeydown={nameKey}
        onblur={(e) => commitName(e.currentTarget)}
      />
    {:else}
      <!-- A pointer gesture with no keyboard equivalent, so it is not exposed as a control. -->
      <!-- svelte-ignore a11y_no_static_element_interactions -->
      <span class="name" title="Double-click to rename" onpointerup={nameTap}>{track.name}</span>
    {/if}
  {/snippet}
</Dial>

<style>
  .name {
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .rename {
    width: 10ch;
    min-width: 0;
    margin: 0;
    padding: 3px 6px;
    font: inherit;
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text);
    background: var(--btn);
    border: 1px solid var(--text-dim);
    border-radius: 6px;
    outline: none;
  }
</style>
