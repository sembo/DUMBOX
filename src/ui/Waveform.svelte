<script lang="ts">
  // Shows the raw recording with two trim handles. Used only for trimming, never for placing hits.
  let {
    raw,
    trimStart,
    trimEnd,
    minFrames,
    progress,
    onchange,
  }: {
    raw: Float32Array
    trimStart: number
    trimEnd: number
    minFrames: number
    /** Playback position, 0..1 through the trimmed range, or null when silent. */
    progress: number | null
    onchange: (start: number, end: number) => void
  } = $props()

  let canvas: HTMLCanvasElement
  let width = $state(0)
  let height = $state(0)
  let dragging: 'start' | 'end' | null = null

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

  function down(e: PointerEvent) {
    canvas.setPointerCapture(e.pointerId)
    const f = frameAt(e)
    dragging = Math.abs(f - trimStart) <= Math.abs(f - trimEnd) ? 'start' : 'end'
    move(e)
  }

  function move(e: PointerEvent) {
    if (!dragging) return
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
</style>
