<script lang="ts">
  import { menu } from '../app/menu.svelte'
  import { deckLabel, hasBaseNow, studio, TEMPO_RANGE, type Deck } from '../app/studio.svelte'
  import { BASE_ID } from '../engine/types'
  import { at } from './at'
  import Dial from './Dial.svelte'
  import Fader from './Fader.svelte'
  import { percent } from './format'
  import Icon from './Icon.svelte'
  import { LONG_PRESS_MS } from './recPress'

  /** One project on the MIX screen: the base of the scene it is on, to play and to go into. */
  let { deck }: { deck: Deck } = $props()

  const scene = $derived(deck.scenes.find((s) => s.id === deck.sceneId)!)
  const base = $derived(scene.tracks[0])
  const hasBase = $derived(hasBaseNow(deck))
  const selected = $derived(studio.deckId === deck.id)
  const name = $derived(deckLabel(deck))

  // The button at 6 o'clock: M (make this the master) until there is one, then S (sync to it) on the others.
  const master = $derived(studio.masterId === deck.id)
  const following = $derived(studio.masterId !== null && !master)
  const on = $derived(master || deck.synced)
  // PITCH shows the speed this project really has: a synced one moves with the master, and cannot be moved itself.
  const bpm = $derived(studio.bpm(deck))
  const pitch = $derived((deck.rate - 1) / (2 * TEMPO_RANGE) + 0.5)

  let panel = $state<HTMLElement>()
  $effect(() => {
    if (selected) panel?.scrollIntoView({ block: 'nearest' })
  })

  // The circle itself (not a button on it): right-click, or a long press with a finger, offers to take it off.
  function dialMenu(x: number, y: number) {
    menu.show(x, y, [{ label: 'Remove from MIX', action: () => studio.removeDeck(deck.id) }])
  }
  function dialContext(e: MouseEvent) {
    if ((e.target as Element).closest('button')) return
    e.preventDefault()
    dialMenu(e.clientX, e.clientY)
  }
  let dialTimer = 0
  let dialFrom = { x: 0, y: 0 }
  function dialDown(e: PointerEvent) {
    if (e.button !== 0 || e.ctrlKey || (e.target as Element).closest('button')) return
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

  // Pointer-down, so a project starts the moment it is touched. A click with no pointer (the keyboard) also works.
  function playDown(e: PointerEvent) {
    if (e.button !== 0 || e.ctrlKey) return
    studio.toggleDeckPlay(deck.id)
  }
  function playClick(e: MouseEvent) {
    if (e.detail === 0) studio.toggleDeckPlay(deck.id)
  }
</script>

<div class="deck" bind:this={panel}>
  <Dial
    {selected}
    icon={base.icon}
    flash={studio.heard(deck) ? (deck.flashes[BASE_ID] ?? 0) : 0}
    loop={hasBase ? deck.loopPosition : undefined}
    onpointerdowncapture={() => studio.selectDeck(deck.id)}
    dial={{
      oncontextmenu: dialContext,
      onpointerdown: dialDown,
      onpointermove: dialMove,
      onpointerup: dialUp,
      onpointercancel: dialUp,
    }}
  >
    <button
      class="btn center"
      class:active={deck.playing}
      aria-label={`${deck.playing ? 'Stop' : 'Play'} ${name}`}
      disabled={!hasBase && !deck.playing}
      onpointerdown={playDown}
      onclick={playClick}
    >
      <Icon name={deck.playing ? 'stop' : 'play'} size={30} />
    </button>
    <button class="btn" style={at(0)} aria-label={`Open ${name}`} onclick={() => studio.enterDeck(deck.id)}>
      <Icon name="edit" />
    </button>
    <button class="btn latch" class:active={deck.solo} style={at(90)} aria-label="Solo" onclick={() => studio.toggleDeckSolo(deck.id)}>
      <Icon name="solo" />
    </button>
    <button class="btn latch" class:active={deck.mute} style={at(270)} aria-label="Mute" onclick={() => studio.toggleDeckMute(deck.id)}>
      <Icon name="mute" />
    </button>
    <button
      class="btn tempo"
      style={at(180)}
      aria-label={following ? 'Sync' : 'Master'}
      aria-pressed={on}
      disabled={!hasBase && !on}
      onclick={() => (following ? studio.toggleSync(deck.id) : studio.toggleMaster(deck.id))}
    >
      <span class="letter" class:master class:synced={deck.synced}>{following ? 'S' : 'M'}</span>
    </button>

    {#snippet label()}
      <span class="name">{name}</span>
    {/snippet}
  </Dial>

  <div class="faders">
    <Fader
      label={`Volume of ${name}`}
      level={deck.volume}
      bottom="VOL"
      onchange={(level) => studio.setVolume(deck.id, level)}
      onreset={() => studio.setVolume(deck.id, 1)}
    />
    <Fader
      label={`Pitch of ${name}`}
      level={pitch}
      mark={0.5}
      tone={master ? 'master' : deck.synced ? 'synced' : undefined}
      disabled={deck.synced || (!hasBase && !master)}
      top={bpm === null ? '---' : bpm.toFixed(1)}
      bottom={hasBase ? percent(deck.rate) : 'PITCH'}
      onchange={(level) => studio.setSpeed(deck.id, 1 + (level - 0.5) * 2 * TEMPO_RANGE)}
      onreset={() => studio.setSpeed(deck.id, 1)}
    />
  </div>
</div>

<style>
  /* The circle with its name, and the two faders under it. MixScreen says how tall those are. */
  .deck {
    min-width: 0;
    display: flex;
    flex-direction: column;
  }
  .faders {
    height: var(--faders);
    display: flex;
  }
  /* The letter sits in a ring; the master and the synced ones fill it. */
  .letter {
    width: 28px;
    height: 28px;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 1.5px solid var(--outline);
    border-radius: 50%;
    font-size: 13px;
    font-weight: 600;
  }
  .letter.master {
    background: var(--led);
    border-color: var(--led);
    color: var(--bg);
  }
  .letter.synced {
    background: var(--playhead);
    border-color: var(--playhead);
    color: var(--bg);
  }
  .name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 12px;
    letter-spacing: 0.08em;
    color: var(--text-dim);
  }
</style>
