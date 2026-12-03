<script lang="ts">
  import { NOTE_KEYS } from '../app/keyboard'
  import { studio } from '../app/studio.svelte'

  /** Two octaves and the C above: the range the computer keys cover (17 semitones) fits inside. */
  const SPAN = 24
  const WHITE = new Set([0, 2, 4, 5, 7, 9, 11])
  const hintOf = new Map(NOTE_KEYS.map((k) => [k.offset, k.label]))

  interface Key {
    offset: number
    note: number
    black: boolean
    /** Position and width as a percentage of the keyboard. */
    left: number
    width: number
  }

  const whiteCount = Array.from({ length: SPAN + 1 }, (_, i) => i).filter((i) => WHITE.has(i % 12)).length
  const whiteWidth = 100 / whiteCount
  const blackWidth = whiteWidth * 0.62

  const keys = $derived.by(() => {
    const out: Key[] = []
    let whites = 0
    for (let offset = 0; offset <= SPAN; offset++) {
      const black = !WHITE.has(offset % 12)
      const note = studio.keyboardBase + offset
      if (black) out.push({ offset, note, black, left: whites * whiteWidth - blackWidth / 2, width: blackWidth })
      else out.push({ offset, note, black, left: whites++ * whiteWidth, width: whiteWidth })
    }
    // White keys first, so the black ones are drawn over them.
    return out.sort((a, b) => Number(a.black) - Number(b.black))
  })

  const octaveOf = (note: number) => Math.floor(note / 12) - 1

  function down(e: PointerEvent, note: number) {
    if (e.button !== 0) return
    e.preventDefault()
    // Keeps the release coming to this key even if the finger slides off it.
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    studio.softKeyOn(note)
  }
  function up(note: number) {
    studio.softKeyOff(note)
  }
</script>

<div class="keyboard" role="group" aria-label="Keyboard">
  <div class="bar">
    <button class="btn step" aria-label="Octave down" disabled={!studio.canShiftOctave(-1)} onclick={() => studio.shiftOctave(-1)}>−</button>
    <span class="range">C{octaveOf(studio.keyboardBase)} – C{octaveOf(studio.keyboardBase) + 2}</span>
    <button class="btn step" aria-label="Octave up" disabled={!studio.canShiftOctave(1)} onclick={() => studio.shiftOctave(1)}>+</button>
  </div>
  <div class="keys">
    {#each keys as key (key.offset)}
      <div
        class="key"
        class:black={key.black}
        class:down={studio.keysDown[key.note]}
        role="button"
        tabindex="-1"
        aria-label={`Note ${key.note}`}
        style:left="{key.left}%"
        style:width="{key.width}%"
        onpointerdown={(e) => down(e, key.note)}
        onpointerup={() => up(key.note)}
        onpointercancel={() => up(key.note)}
        onlostpointercapture={() => up(key.note)}
      >
        {#if hintOf.has(key.offset)}<span class="hint">{hintOf.get(key.offset)}</span>{/if}
        {#if !key.black && key.offset % 12 === 0}<span class="name">C{octaveOf(key.note)}</span>{/if}
      </div>
    {/each}
  </div>
</div>

<style>
  .keyboard {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    z-index: 8;
    max-width: calc(var(--max-width) + var(--side-width) + var(--gap));
    margin: 0 auto;
    height: var(--keyboard-height);
    padding: var(--gap);
    padding-bottom: calc(var(--gap) + env(safe-area-inset-bottom));
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    background: var(--bg);
    border-top: 1px solid var(--btn);
  }
  .bar {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--gap);
  }
  .step {
    height: 32px;
    width: 48px;
    font-size: 16px;
    color: var(--text);
  }
  .range {
    min-width: 110px;
    text-align: center;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--text-dim);
  }
  .keys {
    position: relative;
    flex: 1;
    min-height: 0;
  }
  .key {
    position: absolute;
    top: 0;
    bottom: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: flex-end;
    gap: 2px;
    padding-bottom: 6px;
    background: var(--key-white);
    border: 1px solid var(--bg);
    border-radius: 0 0 5px 5px;
    color: var(--key-white-text);
    touch-action: none;
  }
  .key.black {
    bottom: 38%;
    z-index: 1;
    background: var(--key-black);
    color: var(--key-black-text);
    border-radius: 0 0 4px 4px;
  }
  .key.down {
    background: var(--led);
  }
  .hint,
  .name {
    font-size: 9px;
    pointer-events: none;
  }
  .hint {
    opacity: 0.7;
  }
  .name {
    font-size: 10px;
    letter-spacing: 0.04em;
  }
</style>
