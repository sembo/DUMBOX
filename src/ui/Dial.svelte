<script lang="ts">
  import { untrack, type Snippet } from 'svelte'
  import type { HTMLAttributes } from 'svelte/elements'
  import type { TrackIcon } from '../project/icon'
  import { iconUrl } from '../project/icon'

  /**
   * A round panel with a name under it: a track, the base, or a project on the MIX screen. The buttons on it are
   * the children, placed on a circle with `at`.
   */
  interface Props {
    /** The one large panel of a project (the base). Otherwise the panel fills its cell and the buttons grow with it. */
    large?: boolean
    selected: boolean
    recording?: boolean
    icon: TrackIcon | null
    /** Counts the sounds: each new number lights the circle once. */
    flash: number
    /** Where the loop is, 0..1, shown as a marker on the rim; null = stopped. Leave out for a panel without one. */
    loop?: number | null
    element?: HTMLElement
    onpointerdowncapture?: (e: PointerEvent) => void
    /** Handlers for the circle itself. */
    dial?: HTMLAttributes<HTMLDivElement>
    children: Snippet
    label: Snippet
  }
  let {
    large = false,
    selected,
    recording = false,
    icon,
    flash,
    loop,
    element = $bindable(),
    onpointerdowncapture,
    dial = {},
    children,
    label,
  }: Props = $props()

  // A panel that has just appeared does not replay the last sound.
  const before = untrack(() => flash)
</script>

<section bind:this={element} class="unit" class:large class:selected aria-current={selected} {onpointerdowncapture}>
  <div
    {...dial}
    class="dial"
    class:small={!large}
    class:recording
    class:has-icon={icon !== null}
    style:--icon={icon ? `url("${iconUrl(icon)}")` : null}
  >
    <!-- Every time a sound starts (the loop's start, for a base), the whole circle lights up once and fades.
         A new element each time, so the animation starts over. -->
    {#key flash}
      {#if flash > 0 && flash !== before}
        <div class="glow"></div>
      {/if}
    {/key}

    <!-- The marker goes once round the rim, clockwise from 12 o'clock (display only, delayed to match what is heard, like the LED). -->
    {#if loop !== undefined}
      <svg
        class="rim"
        viewBox="0 0 100 100"
        role="progressbar"
        aria-label="Loop position"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={Math.round((loop ?? 0) * 100)}
      >
        {#if loop !== null}
          <line class="marker" x1="50" y1="2" x2="50" y2="7.5" transform="rotate({loop * 360} 50 50)" />
        {/if}
      </svg>
    {/if}

    {@render children()}
  </div>

  <div class="name-row">{@render label()}</div>
</section>

<style>
  /* Buttons are placed on a circle by their inline left / top (see at.ts). */
  .unit {
    width: 100%;
    display: flex;
    flex-direction: column;
    align-items: center;
  }
  .unit.large {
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
  /* A picture the player chose: filling the circle, dimmed so the white buttons stay readable. */
  .dial.has-icon {
    background:
      linear-gradient(rgb(0 0 0 / 0.4), rgb(0 0 0 / 0.4)),
      var(--icon) center / cover no-repeat,
      var(--panel-base);
  }
  /* The selected one glows around its edge. */
  .unit.selected .dial {
    box-shadow: var(--selected-glow);
  }
  .unit.selected :global(.name) {
    color: var(--selected);
  }
  .dial :global(.btn) {
    position: absolute;
    flex: none;
    /* Transparent until pressed, so the circle's own color (and its glow) shows. */
    background: transparent;
    width: var(--dial-btn);
    height: var(--dial-btn);
    border-radius: 50%;
    transform: translate(-50%, -50%);
  }
  /* The smaller dials: the buttons grow with the circle, but stay big enough to touch. */
  .dial.small :global(.btn) {
    width: max(44px, 24%);
    height: auto;
    aspect-ratio: 1;
  }
  .dial :global(.btn.center) {
    left: 50%;
    top: 50%;
    width: 36%;
    height: auto;
    aspect-ratio: 1;
  }
  /* The name sits under the circle. */
  .name-row {
    height: var(--dial-label);
    max-width: 100%;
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
  .dial :global(.btn:active),
  .dial :global(.btn.active) {
    background: var(--btn-active);
  }
  .dial :global(.latch.active) {
    background: var(--latch-on);
    color: var(--latch-on-icon);
  }
  /* The Rec button is a red dot; on the red circle of a recording it turns white. */
  .dial :global(.rec) {
    color: var(--rec);
  }
  .dial.recording :global(.rec) {
    color: var(--text);
  }
  .dial.recording :global(.btn.rec.active) {
    background: transparent;
  }
</style>
