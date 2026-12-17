<script lang="ts">
  import { studio } from '../app/studio.svelte'
  import { percent } from './format'
  import Icon from './Icon.svelte'

  const inProject = $derived(studio.view === 'project')
  /** Inside a project, the others that are sounding are out of sight: say how many there are. */
  const others = $derived(
    inProject ? studio.decks.filter((d) => d.id !== studio.deckId && d.playing && studio.heard(d)).length : 0,
  )
  const silenced = $derived(inProject && !studio.heard(studio.deck))
  /** The MIX screen's tempo acts on this project too: why it sounds faster or slower (and higher or lower). */
  const tempo = $derived.by(() => {
    const deck = studio.deck
    const role = studio.masterId === deck.id ? 'MASTER' : deck.synced ? 'SYNC' : ''
    const change = percent(deck.rate)
    return [role, change === '0.0%' ? '' : change].filter(Boolean).join(' ')
  })
</script>

<!-- Where the screen is: TOP (every project), or inside one of them. -->
<nav class="nav" aria-label="Location">
  <button
    class="top"
    aria-current={inProject ? undefined : 'page'}
    disabled={studio.recordingId !== null}
    onclick={() => studio.showMix()}
  >
    TOP
  </button>
  {#if inProject}
    <span class="sep">&gt;</span>
    <span class="file" aria-current="page">{studio.projectName ?? 'UNTITLED'}</span>
    <!-- Muted (or another is soloed) on the MIX screen: that is why nothing is heard. -->
    {#if tempo}<span class="badge">{tempo}</span>{/if}
    {#if silenced}<span class="badge"><Icon name="mute" size={14} /> MUTED IN MIX</span>{/if}
    {#if others > 0}
      <span class="others" title="Other projects are playing"><Icon name="play" size={10} /> {others}</span>
    {/if}
  {/if}
</nav>

<style>
  .nav {
    display: flex;
    align-items: center;
    gap: var(--gap);
    min-height: 32px;
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .top {
    min-height: 32px;
    padding: 0 8px;
    font-size: 12px;
    letter-spacing: 0.2em;
    color: var(--text);
    background: none;
    border: none;
    border-radius: var(--radius);
  }
  .top:active {
    background: var(--btn);
  }
  .top:disabled {
    opacity: 0.3;
    cursor: default;
  }
  .top[aria-current] {
    cursor: default;
  }
  .file {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
    letter-spacing: 0.06em;
  }
  .badge,
  .others {
    flex-shrink: 0;
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 10px;
  }
  .others {
    margin-left: auto;
    padding-right: 8px;
    color: var(--playhead);
  }
</style>
