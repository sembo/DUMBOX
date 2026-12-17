<script lang="ts">
  import { MAX_DECKS, hasBaseNow, studio } from '../app/studio.svelte'
  import { clock } from './format'
  import DeckPanel from './DeckPanel.svelte'
  import Icon from './Icon.svelte'

  // What is on the screen: the projects, a circle for each still loading, and the slot for adding one while there is room.
  const decks = $derived(studio.mixDecks)
  const room = $derived(decks.length + studio.loading.length < MAX_DECKS)
  const items = $derived(decks.length + studio.loading.length + (room ? 1 : 0))

  // As many circles across as fit, two at least (a phone).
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
    const fit = Math.min(items, Math.max(2, Math.floor((width + gap) / (min + gap))))
    // Four in rows of three would leave one alone: two by two instead.
    return items === 4 && fit === 3 ? 2 : fit
  })

  // Sizes to fit the height, so that the screen does not have to be scrolled to mix: the faders take what the rows
  // leave, and on a short screen the circles give up some of their size (down to where their buttons still fit).
  const fit = $derived.by(() => {
    const rows = Math.ceil(items / columns)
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
    {#each decks as deck (deck.id)}
      <DeckPanel {deck} />
    {/each}
    {#each studio.loading as file (file.key)}
      <div class="loading" role="status" aria-label={`Loading ${file.name}`}>
        <div class="circle"></div>
        <span class="name">{file.name}</span>
      </div>
    {/each}
    {#if room}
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
  /* A project on its way: its circle breathes until it arrives. Opacity only, which goes on while the app is busy. */
  .loading {
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    animation: breathe 1.2s ease-in-out infinite;
  }
  .circle {
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    background: var(--btn-active);
  }
  .loading .name {
    height: var(--dial-label);
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    line-height: var(--dial-label);
    font-size: 12px;
    letter-spacing: 0.08em;
    color: var(--text-dim);
  }
  @keyframes breathe {
    0%,
    100% {
      opacity: 0.3;
    }
    50% {
      opacity: 1;
    }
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
