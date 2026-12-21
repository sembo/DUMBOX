<script lang="ts">
  import { backdrop } from '../app/backdrop.svelte'
</script>

<!-- Behind everything in the screen that holds it (which is a fixed box of its own). -->
<div class="backdrop" style:background-image="url({backdrop.url(backdrop.index)})"></div>

<style>
  .backdrop {
    position: absolute;
    inset: 0;
    z-index: -1;
    pointer-events: none;
    background-repeat: repeat;
    opacity: var(--noise-opacity);
  }
</style>
