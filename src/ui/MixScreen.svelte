<script lang="ts">
  import { hasBaseNow, studio } from '../app/studio.svelte'
  import { clock } from './format'
  import DeckPanel from './DeckPanel.svelte'
  import Icon from './Icon.svelte'

  // As many circles across as fit, two at least (a phone). The slot for adding one is counted while there is room for it.
  let width = $state(0)
  let height = $state(0)
  const size = (name: string, fallback: number) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || fallback
  const min = size('--mix-min', 170)
  const gap = size('--gap', 8)
  const max = size('--mix-size', 240)
  const label = size('--dial-label', 24)
  const MIN_CIRCLE = 136
  const MIN_FADERS = 110
  const columns = $derived.by(() => {
    const items = studio.decks.length + (studio.mixFull ? 0 : 1)
    const fit = Math.min(items, Math.max(2, Math.floor((width + gap) / (min + gap))))
    // Four in rows of three would leave one alone: two by two instead.
    return items === 4 && fit === 3 ? 2 : fit
  })

  // Sizes to fit the height, so that the screen does not have to be scrolled to mix: the faders take what the rows
  // leave, and on a short screen the circles give up some of their size (down to where their buttons still fit).
  const fit = $derived.by(() => {
    const rows = Math.ceil((studio.decks.length + (studio.mixFull ? 0 : 1)) / columns)
    const row = (height - gap * 2 - gap * 2 * (rows - 1)) / rows
    const across = Math.min(max, (width - gap * (columns - 1)) / columns)
    const circle = Math.floor(Math.min(across, Math.max(MIN_CIRCLE, row - label - MIN_FADERS)))
    const faders = Math.floor(Math.min(260, Math.max(100, row - circle - label)))
    return { circle, faders }
  })

  const anyBase = $derived(studio.decks.some(hasBaseNow))
</script>

<!-- Every project that is loaded, each as the base of the scene it is on. Nothing is recorded or edited here. -->
<div class="mix" bind:clientHeight={height}>
  <div
    class="grid"
    bind:clientWidth={width}
    style:--columns={columns}
    style:--mix-size="{fit.circle || max}px"
    style:--faders="{fit.faders}px"
  >
    {#each studio.decks as deck (deck.id)}
      <DeckPanel {deck} />
    {/each}
    {#if !studio.mixFull}
      <button class="add" aria-label="Open project" onclick={() => void studio.pickProject()}>
        <Icon name="add" />
      </button>
    {/if}
  </div>
</div>

<!-- LIVE records the whole mix, as it is played. -->
<div class="toolbar">
  <button
    class="btn live"
    class:on={studio.liveRecording}
    aria-pressed={studio.liveRecording}
    disabled={!anyBase && !studio.liveRecording}
    onclick={() => studio.toggleLive()}
  >
    LIVE{studio.liveRecording ? ` ${clock(studio.liveSeconds)}` : ''}
  </button>
</div>

<style>
  .mix {
    /* Room around the circles for the selected one's glow, which the scrolling box would cut off. The margin cancels the padding. */
    margin: calc(var(--gap) * -1);
    padding: var(--gap);
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    justify-content: center;
    justify-content: safe center;
    overflow-y: auto;
  }
  /* Two across on a phone, more in a wider window. */
  .grid {
    flex-shrink: 0;
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, var(--mix-size)));
    justify-content: center;
    align-items: start;
    gap: calc(var(--gap) * 2) var(--gap);
  }
  .add {
    width: 100%;
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--panel-next);
    color: var(--panel-next-icon);
    border: none;
    border-radius: 50%;
    padding: 0;
  }
  .add:active {
    background: var(--btn);
  }
  .toolbar {
    display: flex;
    justify-content: flex-end;
  }
  .live {
    min-width: 96px;
    padding: 0 16px;
    font-size: 11px;
    letter-spacing: 0.16em;
    font-variant-numeric: tabular-nums;
  }
  /* The same red as the record dot. */
  .live.on {
    background: var(--rec);
    color: #fff;
  }
</style>
