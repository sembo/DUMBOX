<script lang="ts">
  import { menu } from '../app/menu.svelte'

  const MARGIN = 8
  let width = $state(0)
  let height = $state(0)
  let viewW = $state(0)
  let viewH = $state(0)

  // Opens where the pointer was, but never off the screen.
  const left = $derived(Math.max(MARGIN, Math.min(menu.x, viewW - width - MARGIN)))
  const top = $derived(Math.max(MARGIN, Math.min(menu.y, viewH - height - MARGIN)))

  function outside(e: PointerEvent) {
    if (menu.shown && !(e.target as Element).closest('.menu')) menu.close()
  }
</script>

<svelte:window
  bind:innerWidth={viewW}
  bind:innerHeight={viewH}
  onpointerdowncapture={outside}
  onblur={() => menu.close()}
  onresize={() => menu.close()}
/>

{#if menu.shown}
  <div
    class="menu"
    role="menu"
    tabindex="-1"
    bind:clientWidth={width}
    bind:clientHeight={height}
    style:left="{left}px"
    style:top="{top}px"
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#each menu.items as item (item.label)}
      <button role="menuitem" onclick={() => menu.choose(item)}>{item.label}</button>
    {/each}
  </div>
{/if}

<style>
  .menu {
    position: fixed;
    z-index: 40;
    min-width: 160px;
    padding: 4px;
    display: flex;
    flex-direction: column;
    background: var(--btn-active);
    border: 1px solid var(--outline);
    border-radius: var(--radius);
    box-shadow: 0 8px 24px rgb(0 0 0 / 0.5);
  }
  button {
    padding: 11px 12px;
    text-align: left;
    font-size: 12px;
    letter-spacing: 0.12em;
    color: var(--text);
    background: none;
    border: none;
    border-radius: 6px;
  }
  button:hover,
  button:active {
    background: var(--btn);
  }
</style>
