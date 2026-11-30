<script lang="ts">
  import { studio, type Track } from '../app/studio.svelte'
  import { BASE_ID } from '../engine/types'
  import Icon from './Icon.svelte'
  import Led from './Led.svelte'

  let { track }: { track: Track } = $props()

  const isBase = $derived(track.id === BASE_ID)
  const recording = $derived(studio.recordingId === track.id)
  const hasSample = $derived(track.sample !== null)
  let deleting = $state(false)

  // Pointer-down (not click) so the hit lands the moment the finger touches.
  function hitDown(e: PointerEvent) {
    e.preventDefault()
    studio.trigger(track.id)
  }

  function eraseDown(e: PointerEvent) {
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    deleting = true
    studio.deleteStart(track.id)
  }
  function eraseUp() {
    if (!deleting) return
    deleting = false
    studio.deleteEnd(track.id)
  }
</script>

<section class="panel" class:base={isBase}>
  <header>
    <Led count={studio.flashes[track.id] ?? 0} on={recording} color={recording ? 'var(--rec)' : 'var(--led)'} />
    <span class="name">{track.name}</span>
  </header>

  <div class="buttons">
    <button class="btn rec" class:active={recording} aria-label="Rec" onclick={() => studio.toggleRecord(track.id)}>
      <Icon name="rec" />
    </button>
    <button class="btn" aria-label="Edit" disabled={!hasSample} onclick={() => studio.openEditor(track.id)}>
      <Icon name="edit" />
    </button>

    {#if !isBase}
      <button class="btn hit" aria-label="Play" disabled={!hasSample} onpointerdown={hitDown}>
        <Icon name="hit" />
      </button>
      <button
        class="btn"
        class:active={deleting}
        aria-label="Delete"
        disabled={!hasSample}
        onpointerdown={eraseDown}
        onpointerup={eraseUp}
        onpointercancel={eraseUp}
        onlostpointercapture={eraseUp}
      >
        <Icon name="erase" />
      </button>
    {/if}

    <button class="btn" class:active={track.mute} aria-label="Mute" onclick={() => studio.toggleMute(track.id)}>
      <Icon name="mute" />
    </button>
    <button class="btn" class:active={track.solo} aria-label="Solo" onclick={() => studio.toggleSolo(track.id)}>
      <Icon name="solo" />
    </button>
  </div>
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
  .rec.active {
    color: var(--rec);
  }
</style>
