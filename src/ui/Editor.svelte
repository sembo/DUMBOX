<script lang="ts">
  import { studio, type Track } from '../app/studio.svelte'
  import { BASE_ID, type FxParams } from '../engine/types'
  import Icon from './Icon.svelte'
  import Waveform from './Waveform.svelte'

  let { track }: { track: Track } = $props()

  const FX: { key: keyof FxParams; label: string }[] = [
    { key: 'rate', label: 'RATE' },
    { key: 'crush', label: 'BITS' },
    { key: 'drive', label: 'DRIVE' },
    { key: 'fold', label: 'FOLD' },
    { key: 'level', label: 'LEVEL' },
  ]

  const sample = $derived(track.sample!)
  const isBase = $derived(track.id === BASE_ID)
  // Keep at least 10 ms so a trim can never produce an empty loop.
  const minFrames = $derived(Math.round(sample.sampleRate * 0.01))
  const seconds = $derived(((sample.trimEnd - sample.trimStart) / sample.sampleRate).toFixed(2))
</script>

<div class="backdrop">
  <div class="sheet" role="dialog" aria-label="Edit {track.name}">
    <header>
      <span class="name">{track.name}</span>
      <span class="len">{seconds}s</span>
      <button class="btn icon" aria-label="Close" onclick={() => studio.closeEditor()}>
        <Icon name="close" />
      </button>
    </header>

    <Waveform
      raw={sample.raw}
      trimStart={sample.trimStart}
      trimEnd={sample.trimEnd}
      {minFrames}
      onchange={(s, e) => studio.setTrim(track.id, s, e)}
    />

    {#if !isBase}
      <button class="btn preview" aria-label="Preview" onpointerdown={() => studio.preview(track.id)}>
        <Icon name="play" />
      </button>
    {/if}

    <div class="fx">
      {#each FX as f (f.key)}
        <label>
          <span>{f.label}</span>
          <input
            type="range"
            min="0"
            max="1"
            step="0.001"
            value={sample.fx[f.key]}
            oninput={(e) => studio.setFx(track.id, f.key, e.currentTarget.valueAsNumber)}
          />
        </label>
      {/each}
    </div>

    {#if !isBase}
      <button class="btn remove" aria-label="Remove track" onclick={() => studio.removeTrack(track.id)}>
        <Icon name="trash" />
      </button>
    {/if}
  </div>
</div>

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    background: var(--backdrop);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    z-index: 10;
  }
  .sheet {
    width: 100%;
    max-width: var(--max-width);
    background: var(--panel);
    border-radius: var(--radius) var(--radius) 0 0;
    padding: var(--gap);
    padding-bottom: calc(var(--gap) + env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .name,
  .len {
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .len {
    flex: 1;
    font-variant-numeric: tabular-nums;
  }
  .icon {
    width: var(--btn-height);
  }
  .fx {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  label {
    display: grid;
    grid-template-columns: 56px 1fr;
    align-items: center;
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
  }
  .remove {
    color: var(--text-dim);
  }
</style>
