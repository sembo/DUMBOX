<script lang="ts">
  // Shows the raw recording with two trim handles. Used only for trimming, never for placing hits.
  // For a track's sound it also draws the envelope over the waveform, with a handle for each setting to drag.
  import type { FxParams } from '../engine/types'

  type Envelope = Pick<FxParams, 'attack' | 'decay' | 'sustain' | 'release'>
  type Handle = 'start' | 'end' | 'attack' | 'decay' | 'release'

  let {
    raw,
    trimStart,
    trimEnd,
    minFrames,
    progress,
    onchange,
    envelope = null,
    reverse = false,
    onenvelope = () => {},
  }: {
    raw: Float32Array
    trimStart: number
    trimEnd: number
    minFrames: number
    /** Playback position, 0..1 through the trimmed range, or null when silent. */
    progress: number | null
    onchange: (start: number, end: number) => void
    /** The envelope to draw and edit, or null (the base has none). */
    envelope?: Envelope | null
    /** The sound plays backwards, so its envelope starts at the right end. */
    reverse?: boolean
    onenvelope?: (patch: Partial<Envelope>) => void
  } = $props()

  let canvas: HTMLCanvasElement
  let width = $state(0)
  let height = $state(0)
  let dragging = $state<Handle | null>(null)

  const PAD = 14 // room above and below the envelope's top and bottom
  const GRAB = 16 // how close a press must be to an envelope handle
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))

  // The sound's span on screen, and the envelope's coordinates along it (t: 0 = the sound's start, 1 = its end).
  const sx = $derived((trimStart / raw.length) * width)
  const ex = $derived((trimEnd / raw.length) * width)
  const xOf = (t: number) => (reverse ? ex - t * (ex - sx) : sx + t * (ex - sx))
  const yOf = (level: number) => PAD + (1 - level) * (height - 2 * PAD)
  const tOfX = (x: number) => clamp(ex > sx ? (reverse ? (ex - x) / (ex - sx) : (x - sx) / (ex - sx)) : 0, 0, 1)
  const levelOfY = (y: number) => clamp(1 - (y - PAD) / (height - 2 * PAD), 0, 1)

  const shape = $derived.by(() => {
    if (!envelope || width === 0 || height === 0) return null
    const { attack: a, decay: e, sustain: s, release: r } = envelope
    const line = [[xOf(0), yOf(0)], [xOf(a), yOf(1)], [xOf(e), yOf(s)]]
    // The release is drawn as the fade a note-off at the end of the sound would give.
    if (r > 0) line.push([xOf(1 - r), yOf(s)], [xOf(1), yOf(0)])
    else line.push([xOf(1), yOf(s)])
    return {
      points: line.map((p) => p.join(',')).join(' '),
      area: [...line, [xOf(1), yOf(0)]].map((p) => p.join(',')).join(' '),
      handles: {
        attack: { x: xOf(a), y: yOf(1) },
        decay: { x: xOf(e), y: yOf(s) },
        release: { x: xOf(1 - r), y: yOf(0) },
      },
      releaseGuide: r > 0 ? { x: xOf(1 - r), y1: yOf(0), y2: yOf(s) } : null,
    }
  })

  // An overlay element, so moving it does not redraw the waveform.
  const playhead = $derived(
    progress === null ? null : (trimStart + progress * (trimEnd - trimStart)) / raw.length,
  )

  $effect(() => {
    draw(raw, trimStart, trimEnd, width, height)
  })

  function draw(data: Float32Array, start: number, end: number, w: number, h: number) {
    if (!canvas || w === 0 || h === 0) return
    const dpr = window.devicePixelRatio || 1
    canvas.width = Math.round(w * dpr)
    canvas.height = Math.round(h * dpr)
    const g = canvas.getContext('2d')!
    g.setTransform(dpr, 0, 0, dpr, 0, 0)
    g.clearRect(0, 0, w, h)

    const css = getComputedStyle(canvas)
    const wave = css.getPropertyValue('--wave').trim()
    const dim = css.getPropertyValue('--wave-dim').trim()
    const handle = css.getPropertyValue('--handle').trim()

    const mid = h / 2
    const perPx = data.length / w
    const sx = (start / data.length) * w
    const ex = (end / data.length) * w
    for (let x = 0; x < w; x++) {
      const from = Math.floor(x * perPx)
      const to = Math.max(from + 1, Math.floor((x + 1) * perPx))
      let lo = 0
      let hi = 0
      for (let i = from; i < to && i < data.length; i++) {
        const v = data[i]
        if (v < lo) lo = v
        if (v > hi) hi = v
      }
      g.fillStyle = x >= sx && x <= ex ? wave : dim
      g.fillRect(x, mid - hi * mid, 1, Math.max(1, (hi - lo) * mid))
    }

    g.fillStyle = handle
    g.fillRect(sx - 1, 0, 2, h)
    g.fillRect(ex - 1, 0, 2, h)
  }

  function frameAt(e: PointerEvent): number {
    const rect = canvas.getBoundingClientRect()
    const x = Math.min(Math.max(e.clientX - rect.left, 0), rect.width)
    return Math.round((x / rect.width) * raw.length)
  }

  let lastEnvelopeTap = { handle: null as Handle | null, at: 0 }

  /** The envelope handle under a press, if any. */
  function envelopeHandleAt(e: PointerEvent): Handle | null {
    if (!shape) return null
    const rect = canvas.getBoundingClientRect()
    const x = e.clientX - rect.left
    const y = e.clientY - rect.top
    let best: Handle | null = null
    let bestDistance = GRAB
    for (const name of ['attack', 'decay', 'release'] as const) {
      const h = shape.handles[name]
      const d = Math.hypot(h.x - x, h.y - y)
      if (d <= bestDistance) {
        best = name
        bestDistance = d
      }
    }
    return best
  }

  function moveEnvelope(e: PointerEvent) {
    if (!envelope || (dragging !== 'attack' && dragging !== 'decay' && dragging !== 'release')) return
    const rect = canvas.getBoundingClientRect()
    const t = tOfX(e.clientX - rect.left)
    const level = levelOfY(e.clientY - rect.top)
    if (dragging === 'attack') {
      // The end of the decay stays where it is, unless the attack passes it.
      const a = Math.min(t, 1 - envelope.release)
      onenvelope({ attack: a, ...(a > envelope.decay ? { decay: a } : {}) })
    } else if (dragging === 'decay') {
      onenvelope({
        decay: t > 0.985 ? clamp(1 - envelope.release, envelope.attack, 1) : clamp(t, envelope.attack, 1 - envelope.release),
        sustain: level > 0.97 ? 1 : level,
      })
    } else {
      // The right edge means off.
      onenvelope({ release: t < 0.015 ? 0 : clamp(1 - t, 0, 1 - envelope.decay) })
    }
  }

  function down(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId)
    const handle = envelopeHandleAt(e)
    if (handle) {
      // Double-click (double-tap) a handle to put it back to its default.
      const now = performance.now()
      if (lastEnvelopeTap.handle === handle && now - lastEnvelopeTap.at < 400) {
        lastEnvelopeTap = { handle: null, at: 0 }
        onenvelope(
          handle === 'attack' ? { attack: 0 } : handle === 'decay' ? { decay: 1, sustain: 1 } : { release: 0 },
        )
        return
      }
      lastEnvelopeTap = { handle, at: now }
      dragging = handle
      moveEnvelope(e)
      return
    }
    const f = frameAt(e)
    dragging = Math.abs(f - trimStart) <= Math.abs(f - trimEnd) ? 'start' : 'end'
    move(e)
  }

  function move(e: PointerEvent) {
    if (!dragging) return
    if (dragging !== 'start' && dragging !== 'end') {
      moveEnvelope(e)
      return
    }
    const f = frameAt(e)
    if (dragging === 'start') onchange(Math.min(f, trimEnd - minFrames), trimEnd)
    else onchange(trimStart, Math.max(f, trimStart + minFrames))
  }

  function up() {
    dragging = null
  }
</script>

<div class="wrap" bind:clientWidth={width} bind:clientHeight={height}>
  <canvas
    bind:this={canvas}
    style:width="{width}px"
    style:height="{height}px"
    onpointerdown={down}
    onpointermove={move}
    onpointerup={up}
    onpointercancel={up}
  ></canvas>
  {#if shape}
    <svg class="envelope" width={width} height={height} aria-hidden="true">
      <polygon class="area" points={shape.area} />
      <polyline class="line" points={shape.points} />
      {#if shape.releaseGuide}
        <line class="guide" x1={shape.releaseGuide.x} x2={shape.releaseGuide.x} y1={shape.releaseGuide.y1} y2={shape.releaseGuide.y2} />
      {/if}
      {#each ['attack', 'decay', 'release'] as const as name (name)}
        <circle class="knob" class:active={dragging === name} cx={shape.handles[name].x} cy={shape.handles[name].y} r="5" />
      {/each}
    </svg>
  {/if}
  {#if playhead !== null}
    <span class="playhead" style:left="{playhead * 100}%"></span>
  {/if}
</div>

<style>
  .wrap {
    position: relative;
    width: 100%;
    height: var(--wave-height);
    background: var(--wave-bg);
    border-radius: var(--radius);
    overflow: hidden;
  }
  .playhead {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    background: var(--playhead);
    pointer-events: none;
  }
  canvas {
    display: block;
    touch-action: none;
  }
  .envelope {
    position: absolute;
    inset: 0;
    pointer-events: none;
  }
  .area {
    fill: var(--envelope);
    opacity: 0.12;
  }
  .line {
    fill: none;
    stroke: var(--envelope);
    stroke-width: 1.5;
    stroke-linejoin: round;
  }
  .guide {
    stroke: var(--envelope);
    stroke-width: 1;
    stroke-dasharray: 3 3;
    opacity: 0.6;
  }
  .knob {
    fill: var(--wave-bg);
    stroke: var(--envelope);
    stroke-width: 2;
  }
  .knob.active {
    fill: var(--envelope);
  }
</style>
