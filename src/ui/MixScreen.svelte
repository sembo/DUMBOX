<script lang="ts">
  import { menu } from '../app/menu.svelte'
  import { hasBaseNow, studio } from '../app/studio.svelte'
  import { pickFiles } from '../project/files'
  import { clock } from './clock'
  import DeckPanel from './DeckPanel.svelte'
  import Icon from './Icon.svelte'

  // As many circles across as fit, two at least (a phone). The slot for adding one is counted too.
  let width = $state(0)
  const size = (name: string, fallback: number) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || fallback
  const min = size('--mix-min', 170)
  const gap = size('--gap', 8)
  const columns = $derived(Math.min(studio.decks.length + 1, Math.max(2, Math.floor((width + gap) / (min + gap)))))

  const anyBase = $derived(studio.decks.some(hasBaseNow))

  // The quick way in: the projects saved last open with one more tap, without a file dialog.
  function addMenu(e: MouseEvent) {
    const button = (e.currentTarget as HTMLElement).getBoundingClientRect()
    const x = e.detail === 0 ? button.left : e.clientX
    const y = e.detail === 0 ? button.top : e.clientY
    menu.show(x, y, [
      ...studio.recent.map((p) => ({
        label: p.name.replace(/\.(dumbox|drumbox)$/i, ''),
        action: () => void studio.addRecentToMix(p.name),
      })),
      {
        label: 'Open file…',
        action: () => void pickFiles().then((files) => (files.length ? studio.addToMix(files) : false)),
      },
      { label: 'New project', action: () => studio.newInMix() },
    ])
  }
</script>

<!-- Every project that is loaded, each as the base of the scene it is on. Nothing is recorded or edited here. -->
<div class="mix">
  <div class="grid" bind:clientWidth={width} style:--columns={columns}>
    {#each studio.decks as deck (deck.id)}
      <DeckPanel {deck} />
    {/each}
    <button class="add" aria-label="Add project" onclick={addMenu}>
      <Icon name="add" />
    </button>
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
