<script lang="ts">
  import { deckLabel, studio } from '../app/studio.svelte'

  const name = $derived(studio.openChoice?.name ?? '')
</script>

<!-- A project was opened from inside another: does it take its place, or join it on the MIX screen? -->
{#if studio.openChoice}
  <div class="backdrop">
    <div class="box" role="dialog" aria-modal="true" aria-label="Open {name}">
      <span class="file">{name}</span>
      <button class="btn" onclick={() => studio.answerOpen('replace')}>REPLACE {deckLabel(studio.deck)}</button>
      <button class="btn" disabled={studio.mixFull} onclick={() => studio.answerOpen('mix')}>
        {studio.mixFull ? 'MIX IS FULL' : 'ADD TO MIX'}
      </button>
      <button class="btn cancel" onclick={() => studio.answerOpen(null)}>CANCEL</button>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 35;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: var(--gap);
    background: var(--backdrop);
  }
  .box {
    width: min(100%, 320px);
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: 16px;
    background: var(--panel);
    border: 1px solid var(--outline);
    border-radius: var(--radius);
  }
  .file {
    overflow-wrap: anywhere;
    text-align: center;
    font-size: 12px;
    color: var(--text-dim);
    padding-bottom: 4px;
  }
  .btn {
    padding: 0 12px;
    overflow: hidden;
    white-space: nowrap;
    font-size: 11px;
    letter-spacing: 0.16em;
  }
  .cancel {
    background: transparent;
    color: var(--text-dim);
  }
</style>
