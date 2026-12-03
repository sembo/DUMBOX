<script lang="ts">
  import { menu } from '../app/menu.svelte'
  import { studio, type Track } from '../app/studio.svelte'
  import { SOUNDS } from '../engine/dsp/generate'
  import { BASE_ID, MAX_REPEATS } from '../engine/types'
  import { doubleTap } from './doubleTap'
  import Icon from './Icon.svelte'
  import Led from './Led.svelte'

  let { track }: { track: Track } = $props()

  const isBase = $derived(track.id === BASE_ID)
  const recording = $derived(studio.recordingId === track.id)
  const hasSample = $derived(track.sample !== null)
  const selected = $derived(studio.selectedId === track.id)

  let panel: HTMLElement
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

  // Touching anything in the panel selects the track, except the button that removes it.
  function panelDown(e: PointerEvent) {
    if (!(e.target as Element).closest('.remove, .length')) studio.select(track.id)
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
  function recMenu(x: number, y: number) {
    if (studio.recordingId !== null) return
    menu.show(
      x,
      y,
      SOUNDS.map((s) => ({ label: `Insert ${s.label}`, action: () => studio.insertSound(track.id, s.kind) })),
    )
  }
  function recContext(e: MouseEvent) {
    e.preventDefault()
    recMenu(e.clientX, e.clientY)
  }

  const LONG_PRESS_MS = 500
  let pressTimer = 0
  /** After a long press opened the menu, the release must not also count as a tap on Rec. */
  let swallowTap = false
  function recDown(e: PointerEvent) {
    swallowTap = false
    if (e.pointerType !== 'touch') return
    const { clientX, clientY } = e
    window.clearTimeout(pressTimer)
    pressTimer = window.setTimeout(() => {
      swallowTap = true
      // A little away from the finger, so the first item is not under it.
      recMenu(clientX, clientY + 24)
    }, LONG_PRESS_MS)
  }
  function recUp() {
    window.clearTimeout(pressTimer)
  }
  function recClick() {
    if (swallowTap) {
      swallowTap = false
      return
    }
    void studio.toggleRecord(track.id)
  }
</script>

<section
  bind:this={panel}
  class="panel"
  class:base={isBase}
  class:selected
  aria-current={selected}
  onpointerdowncapture={panelDown}
>
  <header>
    <Led count={studio.flashes[track.id] ?? 0} on={recording} color={recording ? 'var(--rec)' : 'var(--led)'} />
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
    {#if !isBase}
      <button class="remove" aria-label="Remove {track.name}" onclick={() => studio.removeTrack(track.id)}>
        <Icon name="close" size={14} />
      </button>
    {:else}
      <!-- The scene's length: + pastes a copy of the last pass after the end of the loop, - removes the last copy. -->
      <div class="length" role="group" aria-label="Scene length">
        <button
          class="btn"
          aria-label="Remove last copy"
          disabled={studio.scene.repeats <= 1 || studio.recordingId !== null}
          onclick={() => studio.shrinkScene()}
        >
          <Icon name="minus" size={16} />
        </button>
        <button
          class="btn"
          aria-label="Copy scene and append"
          disabled={!studio.hasBase || studio.recordingId !== null || studio.scene.repeats >= MAX_REPEATS}
          onclick={() => studio.extendScene()}
        >
          <Icon name="add" size={16} />
        </button>
      </div>
    {/if}
  </header>

  <div class="buttons">
    <button
      class="btn rec"
      class:active={recording}
      aria-label="Rec"
      onclick={recClick}
      oncontextmenu={recContext}
      onpointerdown={recDown}
      onpointerup={recUp}
      onpointercancel={recUp}
      onpointerleave={recUp}
    >
      <Icon name="rec" />
    </button>
    <button class="btn" aria-label="Edit" disabled={!hasSample} onclick={() => studio.openEditor(track.id)}>
      <Icon name="edit" />
    </button>

    {#if !isBase}
      <button
        class="btn hit"
        class:active={studio.pressed[track.id]}
        aria-label="Play"
        disabled={!hasSample}
        onpointerdown={hitDown}
      >
        <Icon name="hit" />
      </button>
      <button
        class="btn"
        class:active={studio.deleting[track.id]}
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
    {/if}

    <button class="btn latch" class:active={track.mute} aria-label="Mute" onclick={() => studio.toggleMute(track.id)}>
      <Icon name="mute" />
    </button>
    <button class="btn latch" class:active={track.solo} aria-label="Solo" onclick={() => studio.toggleSolo(track.id)}>
      <Icon name="solo" />
    </button>
  </div>

  {#if isBase && hasSample}
    <!-- Where the loop is now: a marker only. Display only. Delayed to match what is heard, like the LED. -->
    <div class="seek" role="progressbar" aria-label="Loop position" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round((studio.loopPosition ?? 0) * 100)}>
      {#if studio.loopPosition !== null}
        <div class="marker" style:left="{studio.loopPosition * 100}%"></div>
      {/if}
    </div>
  {/if}
</section>

<style>
  .panel {
    background: var(--panel);
    border-radius: var(--radius);
    padding: var(--gap);
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }
  .panel.base {
    background: var(--panel-base);
  }
  .panel.selected {
    box-shadow: inset 0 0 0 1px var(--selected);
  }
  .panel.selected .name {
    color: var(--selected);
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .name {
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .rename {
    width: 14ch;
    min-width: 0;
    /* Same footprint as the label, so the panel does not grow while editing. */
    margin: -4px 0;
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
  .remove {
    width: 32px;
    height: 28px;
    /* Larger touch area than the header, without making the panel taller. */
    margin: -7px -6px -7px auto;
    display: flex;
    align-items: center;
    justify-content: center;
    background: none;
    border: none;
    border-radius: var(--radius);
    padding: 0;
    color: var(--text-dim);
  }
  .remove:active {
    background: var(--btn-active);
    color: var(--text);
  }
  .length {
    /* Slightly taller than the header, without making the panel grow much, and a little in from the panel's edge. */
    margin: -4px -2px -4px auto;
    display: flex;
    gap: 6px;
  }
  .length .btn {
    width: 40px;
    height: 24px;
    border-radius: 8px;
    color: var(--text);
  }
  .buttons {
    display: flex;
    gap: var(--gap);
  }
  .btn {
    flex: 1;
    min-width: 0;
  }
  .hit {
    flex: 2;
  }
  .seek {
    position: relative;
    height: var(--seek-height);
    border-radius: calc(var(--seek-height) / 2);
    background: var(--btn);
    overflow: hidden;
  }
  .marker {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--playhead);
  }
  /* Mute and Solo stay on until pressed again, so while on they are bright: a light button with a dark icon. */
  .latch.active {
    background: var(--latch-on);
    color: var(--latch-on-icon);
  }
  .rec.active {
    color: var(--rec);
  }
</style>
