<script lang="ts">
  import { menu } from '../app/menu.svelte'
  import { studio, type Track } from '../app/studio.svelte'
  import { SOUNDS } from '../engine/dsp/generate'
  import { BASE_ID, MAX_REPEATS } from '../engine/types'
  import { doubleTap } from './doubleTap'
  import Icon from './Icon.svelte'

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

  // Every track is a dial. Its buttons sit on a circle, placed by their angle in degrees clockwise from 12 o'clock.
  const RING_RADIUS = 37 // percent of the dial's width, from the center to the middle of a button
  function at(deg: number): string {
    const rad = (deg * Math.PI) / 180
    return `left:${50 + RING_RADIUS * Math.sin(rad)}%;top:${50 - RING_RADIUS * Math.cos(rad)}%`
  }
  const loopAngle = $derived((studio.loopPosition ?? 0) * 360)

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
  class="unit"
  class:base={isBase}
  class:selected
  aria-current={selected}
  onpointerdowncapture={panelDown}
>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="dial"
    class:small={!isBase}
    class:recording
    oncontextmenu={isBase ? undefined : dialContext}
    onpointerdown={dialDown}
    onpointermove={dialMove}
    onpointerup={dialUp}
    onpointercancel={dialUp}
  >
    <!-- Every time a sound starts (the loop's start, for the base), the whole circle lights up once and fades.
         A new element each time, so the animation starts over. -->
    {#key studio.flashes[track.id] ?? 0}
      {#if (studio.flashes[track.id] ?? 0) > 0}
        <div class="glow"></div>
      {/if}
    {/key}

    <!-- The base's marker goes once round the rim, clockwise from 12 o'clock (display only, delayed to match what is heard, like the LED). -->
    {#if isBase && hasSample}
      <svg
        class="rim"
        viewBox="0 0 100 100"
        role="progressbar"
        aria-label="Loop position"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round((studio.loopPosition ?? 0) * 100)}
      >
        {#if studio.loopPosition !== null}
          <line class="marker" x1="50" y1="2" x2="50" y2="7.5" transform="rotate({loopAngle} 50 50)" />
        {/if}
      </svg>
    {/if}

    {#if isBase || !hasSample}
      <button
        class="btn center rec"
        class:active={recording}
        aria-label="Rec"
        onclick={recClick}
        oncontextmenu={recContext}
        onpointerdown={recDown}
        onpointerup={recUp}
        onpointercancel={recUp}
        onpointerleave={recUp}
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
      <!-- Base: 3 longer scene, 5 solo, 7 mute, 9 shorter scene. The scene's length: + pastes a copy of the last pass after the end of the loop, - removes the last copy. -->
      <button
        class="btn length"
        style={at(90)}
        aria-label="Copy scene and append"
        disabled={!studio.hasBase || studio.recordingId !== null || studio.scene.repeats >= MAX_REPEATS}
        onclick={() => studio.extendScene()}
      >
        <Icon name="add" />
      </button>
      <button class="btn latch" class:active={track.solo} style={at(150)} aria-label="Solo" onclick={() => studio.toggleSolo(track.id)}>
        <Icon name="solo" />
      </button>
      <button class="btn latch" class:active={track.mute} style={at(210)} aria-label="Mute" onclick={() => studio.toggleMute(track.id)}>
        <Icon name="mute" />
      </button>
      <button
        class="btn length"
        style={at(270)}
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
  </div>

  <div class="name-row">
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
  </div>
</section>

<style>
  /* Every track is a round panel with its name under it. Buttons are placed on a circle by their inline left / top. */
  .unit {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .unit.base {
    width: min(100%, var(--dial-size));
    margin: 0 auto;
  }
  .dial {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    /* The same color for the base and every track. */
    background: var(--panel-base);
  }
  /* The selected track glows around its edge. */
  .unit.selected .dial {
    box-shadow: var(--selected-glow);
  }
  .unit.selected .name {
    color: var(--selected);
  }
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
  .dial .btn {
    position: absolute;
    flex: none;
    /* Transparent until pressed, so the circle's own color (and its glow) shows. */
    background: transparent;
    width: var(--dial-btn);
    height: var(--dial-btn);
    border-radius: 50%;
    transform: translate(-50%, -50%);
  }
  /* The smaller track dials: the buttons grow with the circle, but stay big enough to touch. */
  .dial.small .btn {
    width: max(44px, 24%);
    height: auto;
    aspect-ratio: 1;
  }
  .dial .btn.center {
    left: 50%;
    top: 50%;
    width: 36%;
    height: auto;
    aspect-ratio: 1;
  }
  /* The name sits under the circle. */
  .name-row {
    height: var(--dial-label);
    display: flex;
    align-items: center;
  }
  .rim {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    pointer-events: none;
  }
  /* While recording the whole circle is red, even when the middle button is already the Play button. */
  .unit .dial.recording {
    background: var(--rec);
  }
  .glow {
    position: absolute;
    inset: 0;
    border-radius: 50%;
    background: var(--playhead);
    pointer-events: none;
    animation: glow 320ms ease-out forwards;
  }
  @keyframes glow {
    from {
      opacity: 0.6;
    }
    to {
      opacity: 0;
    }
  }
  .rim .marker {
    stroke: var(--playhead);
    stroke-width: 1.6;
    stroke-linecap: round;
  }
  /* Mute and Solo stay on until pressed again, so while on they are bright: a light button with a dark icon. */
  .dial .btn:active,
  .dial .btn.active {
    background: var(--btn-active);
  }
  .dial .latch.active {
    background: var(--latch-on);
    color: var(--latch-on-icon);
  }
  /* The Rec button is a red dot; on the red circle of a recording it turns white. */
  .rec {
    color: var(--rec);
  }
  .dial.recording .rec {
    color: var(--text);
  }
  .dial.recording .btn.rec.active {
    background: transparent;
  }
</style>
