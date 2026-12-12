<script lang="ts">
  import { camera } from '../app/camera.svelte'

  let video = $state<HTMLVideoElement>()
  let ready = $state(false)

  $effect(() => {
    camera.video = video ?? null
    return () => {
      camera.video = null
    }
  })
  $effect(() => {
    if (!video) return
    video.srcObject = camera.stream
    ready = false
    if (camera.stream) void video.play().catch(() => {})
  })
</script>

{#if camera.open}
  <div class="backdrop">
    <div class="sheet" role="dialog" aria-label="Take a photo">
      <div class="view">
        <!-- svelte-ignore a11y_media_has_caption -->
        <video bind:this={video} muted playsinline onplaying={() => (ready = true)}></video>
        {#if !ready}
          <span class="wait">STARTING CAMERA…</span>
        {/if}
      </div>
      <div class="actions">
        <button class="btn" onclick={() => camera.cancel()}>CANCEL</button>
        <button class="btn shoot" disabled={!ready} onclick={() => camera.snap()}>TAKE PHOTO</button>
      </div>
    </div>
  </div>
{/if}

<style>
  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 30;
    background: var(--backdrop);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .sheet {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: var(--gap);
    background: var(--panel);
    border-radius: var(--radius);
    width: min(360px, 100%);
  }
  /* The picture is cut to the circle the icon is shown in. */
  .view {
    position: relative;
    width: 100%;
    aspect-ratio: 1;
    border-radius: 50%;
    overflow: hidden;
    background: var(--bg);
  }
  video {
    width: 100%;
    height: 100%;
    object-fit: cover;
    transform: scaleX(-1);
  }
  .wait {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .actions {
    display: flex;
    gap: var(--gap);
  }
  .actions .btn {
    flex: 1;
    font-size: 12px;
    letter-spacing: 0.12em;
  }
</style>
