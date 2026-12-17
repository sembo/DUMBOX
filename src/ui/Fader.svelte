<script lang="ts">
  import { doubleTap } from './doubleTap'

  /** A vertical slider of the MIX screen, with a line of text above and below it. */
  interface Props {
    label: string
    /** Where the knob is, 0 at the bottom to 1 at the top. */
    level: number
    /** A line across the rail to mark a level, such as the middle. */
    mark?: number
    /** Whose color the knob takes: the master's, or a follower's. */
    tone?: 'master' | 'synced'
    disabled?: boolean
    top?: string
    bottom: string
    onchange: (level: number) => void
    /** Double-tap: back to where it started. */
    onreset: () => void
  }
  let { label, level, mark, tone, disabled = false, top = '', bottom, onchange, onreset }: Props = $props()

  const knob = $derived(Math.min(1, Math.max(0, level)))

  // A drag moves the knob from where it is, wherever the finger lands: a touch alone changes nothing.
  let rail = $state<HTMLElement>()
  let from: { y: number; level: number } | null = null

  function down(e: PointerEvent) {
    if (e.button !== 0 || disabled) return
    e.preventDefault()
    ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
    from = { y: e.clientY, level: knob }
  }
  function move(e: PointerEvent) {
    if (!from || !rail || disabled || e.clientY === from.y) return
    onchange(Math.min(1, Math.max(0, from.level + (from.y - e.clientY) / rail.clientHeight)))
  }
  function up() {
    from = null
  }
  function reset() {
    if (!disabled) onreset()
  }
</script>

<div class="fader {tone ?? ''}" class:disabled>
  <span class="text">{top}</span>
  <div
    class="touch"
    role="slider"
    tabindex="-1"
    aria-label={label}
    aria-orientation="vertical"
    aria-disabled={disabled}
    aria-valuemin={0}
    aria-valuemax={100}
    aria-valuenow={Math.round(knob * 100)}
    aria-valuetext={bottom}
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
    onlostpointercapture={up}
    use:doubleTap={reset}
  >
    <div class="rail" bind:this={rail}>
      {#if mark !== undefined}<div class="mark" style:bottom="{mark * 100}%"></div>{/if}
      <div class="knob" style:bottom="{knob * 100}%"></div>
    </div>
  </div>
  <span class="text">{bottom}</span>
</div>

<style>
  .fader {
    flex: 1;
    min-width: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    font-size: 10px;
    letter-spacing: 0.04em;
    font-variant-numeric: tabular-nums;
    color: var(--text);
  }
  .fader.disabled {
    color: var(--text-dim);
  }
  .text {
    flex-shrink: 0;
    height: 13px;
    white-space: nowrap;
  }
  .touch {
    flex: 1;
    min-height: 0;
    width: 100%;
    display: flex;
    justify-content: center;
    /* Half a knob at each end, so it stays inside. */
    padding: 9px 0;
    touch-action: none;
  }
  .rail {
    position: relative;
    width: 4px;
    height: 100%;
    border-radius: 2px;
    background: var(--btn);
  }
  /* Wider than the knob, so that it shows when the knob is on it. */
  .mark {
    position: absolute;
    left: -20px;
    right: -20px;
    height: 1px;
    background: var(--outline);
  }
  .knob {
    position: absolute;
    left: 50%;
    width: 34px;
    height: 18px;
    border-radius: 4px;
    background: var(--accent);
    transform: translate(-50%, 50%);
  }
  .master .knob {
    background: var(--led);
  }
  .synced .knob {
    background: var(--playhead);
  }
  .disabled .knob {
    opacity: 0.4;
  }
</style>
