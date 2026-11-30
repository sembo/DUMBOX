<script lang="ts">
  // Lights briefly whenever `count` changes. `on` holds it lit (e.g. while recording).
  let { count = 0, on = false, color = 'var(--led)' }: { count?: number; on?: boolean; color?: string } = $props()

  let lit = $state(false)
  let timer: ReturnType<typeof setTimeout> | undefined

  $effect(() => {
    if (count === 0) return
    lit = true
    clearTimeout(timer)
    timer = setTimeout(() => (lit = false), 90)
  })
</script>

<span class="led" class:lit={lit || on} style:--led-color={color}></span>

<style>
  .led {
    display: inline-block;
    flex-shrink: 0;
    width: var(--led-size);
    height: var(--led-size);
    border-radius: 50%;
    background: var(--led-off);
    transition: background 120ms ease-out, box-shadow 120ms ease-out;
  }
  .lit {
    background: var(--led-color);
    box-shadow: 0 0 10px var(--led-color);
    transition: none;
  }
</style>
