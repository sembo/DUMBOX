<script lang="ts">
  import { studio, type Track } from '../app/studio.svelte'
  import { filterSetting, pitchRatio, pitchSemitones, renderedLength } from '../engine/dsp/effects'
  import { BASE_ID, DEFAULT_FX, type FxKnob, type FxParams } from '../engine/types'
  import { doubleTap } from './doubleTap'
  import Icon from './Icon.svelte'
  import { recPress } from './recPress'
  import Waveform from './Waveform.svelte'

  let { track }: { track: Track } = $props()

  const FX: { key: FxKnob; label: string }[] = [
    { key: 'pitch', label: 'PITCH' },
    { key: 'rate', label: 'RATE' },
    { key: 'crush', label: 'BITS' },
    { key: 'drive', label: 'DRIVE' },
    { key: 'fold', label: 'FOLD' },
    { key: 'filter', label: 'FILTER' },
    { key: 'reso', label: 'RESO' },
    { key: 'level', label: 'LEVEL' },
  ]

  /** Readout for the knobs whose center position has a meaning. */
  function readout(key: FxKnob, fx: FxParams): string {
    if (key === 'pitch') {
      const st = pitchSemitones(fx)
      return `${st > 0 ? '+' : ''}${st} st`
    }
    if (key === 'filter') {
      const { mode, hz } = filterSetting(fx.filter)
      if (mode === 'off') return 'OFF'
      const freq = hz >= 1000 ? `${(hz / 1000).toFixed(1)}k` : `${Math.round(hz)}`
      return `${mode === 'lowpass' ? 'LP' : 'HP'} ${freq}`
    }
    return ''
  }

  // The Rec button works like the one on the track's circle: a right-click or a long press offers generated sounds.
  const rec = recPress(() => track.id)

  const sample = $derived(track.sample!)
  const isBase = $derived(track.id === BASE_ID)
  const recording = $derived(studio.recordingId === track.id)
  // Keep at least 10 ms so a trim can never produce an empty loop.
  const minFrames = $derived(Math.round(sample.sampleRate * 0.01))
  // The envelope readout: its times are fractions of the sound's length, shown in seconds.
  const envelopeText = $derived.by(() => {
    const { attack, decay, sustain, release } = sample.fx
    const length = renderedLength(sample) / sample.sampleRate
    const t = (fraction: number) => `${(fraction * length).toFixed(2)}s`
    return `A ${t(attack)}  ·  D ${t(decay - attack)}  ·  S ${Math.round(sustain * 100)}%  ·  R ${release > 0 ? t(release) : 'OFF'}`
  })
  const seconds = $derived(
    ((sample.trimEnd - sample.trimStart) / pitchRatio(sample.fx) / sample.sampleRate).toFixed(2),
  )
</script>

<!-- With the on-screen keyboard open the editor sits on top of it, so the edited sound can be played at any pitch. -->
<div class="backdrop" class:above-keyboard={studio.keyboardOpen}>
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
      progress={studio.position !== null && sample.fx.reverse ? 1 - studio.position : studio.position}
      onchange={(s, e) => studio.setTrim(track.id, s, e)}
      envelope={isBase ? null : sample.fx}
      reverse={sample.fx.reverse}
      onenvelope={(patch) => studio.setEnvelope(track.id, patch)}
    />
    {#if !isBase}
      <div class="envelope-text">{envelopeText}</div>
    {/if}

    <div class="actions">
      <button
        class="btn rec"
        class:active={recording}
        aria-label="Rec"
        onclick={rec.click}
        oncontextmenu={rec.context}
        onpointerdown={rec.down}
        onpointerup={rec.up}
        onpointercancel={rec.up}
        onpointerleave={rec.up}
      >
        <Icon name="rec" />
      </button>
      <button class="btn preview" aria-label="Preview" onpointerdown={() => studio.preview(track.id)}>
        <Icon name="play" />
      </button>
    </div>

    <div class="fx">
      <div class="tools">
        <button
          class="btn toggle"
          class:on={sample.fx.reverse}
          aria-pressed={sample.fx.reverse}
          onclick={() => studio.setReverse(track.id, !sample.fx.reverse)}
        >
          REVERSE
        </button>
        <button class="btn toggle" onclick={() => studio.exportSample(track.id)}>EXPORT</button>
        <button
          class="btn toggle"
          disabled={!studio.isTrimmed(track.id) || recording}
          title="Cut the recording down to the part between the start and end points"
          onclick={() => studio.trimToSelection(track.id)}
        >
          TRIM
        </button>
      </div>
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
            use:doubleTap={() => studio.setFx(track.id, f.key, DEFAULT_FX[f.key])}
          />
          <span class="value">{readout(f.key, sample.fx)}</span>
        </label>
      {/each}
    </div>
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
  .backdrop.above-keyboard {
    bottom: var(--keyboard-height);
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
    /* Scrolls if it does not fit (a small phone with the keyboard open), staying clear of the status bar. */
    max-height: calc(100% - env(safe-area-inset-top));
    overflow-y: auto;
  }
  .above-keyboard .sheet {
    /* The keyboard below already keeps clear of the home indicator. */
    padding-bottom: var(--gap);
  }
  .sheet > :global(*) {
    flex-shrink: 0;
  }
  header {
    display: flex;
    align-items: center;
    gap: 10px;
  }
  .name,
  .envelope-text {
    margin-top: -4px;
    font-size: 10px;
    letter-spacing: 0.1em;
    color: var(--text-dim);
    text-align: center;
    font-variant-numeric: tabular-nums;
  }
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
  .actions {
    display: flex;
    gap: var(--gap);
  }
  .preview {
    flex: 3;
  }
  .rec {
    flex: 1;
  }
  .rec.active {
    color: var(--rec);
  }
  .fx {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .tools {
    display: flex;
    gap: var(--gap);
  }
  label {
    display: grid;
    grid-template-columns: 56px 1fr 56px;
    gap: var(--gap);
    align-items: center;
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .toggle {
    flex: 1;
    height: 32px;
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .toggle.on {
    background: var(--accent);
    color: var(--bg);
  }
  .value {
    text-align: right;
    letter-spacing: normal;
    font-variant-numeric: tabular-nums;
  }
  input[type='range'] {
    width: 100%;
    accent-color: var(--accent);
  }
</style>
