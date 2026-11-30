<script lang="ts">
  import { keyDown, keyUp, releaseAll } from './app/keyboard'
  import { studio } from './app/studio.svelte'
  import Editor from './ui/Editor.svelte'
  import Icon from './ui/Icon.svelte'
  import Led from './ui/Led.svelte'
  import TrackPanel from './ui/TrackPanel.svelte'

  let showSettings = $state(false)
</script>

<svelte:window onkeydown={keyDown} onkeyup={keyUp} onblur={releaseAll} />

{#if !studio.engine}
  <button class="start" onclick={() => studio.start()} disabled={studio.starting}>
    <span class="logo">DRUMBOX</span>
    <span class="hint">{studio.starting ? 'STARTING…' : 'TAP TO START'}</span>
  </button>
{:else}
  <main>
    <div class="topbar">
      <button
        class="btn transport"
        class:active={studio.playing}
        aria-label={studio.playing ? 'Stop' : 'Play'}
        disabled={!studio.hasBase}
        onclick={() => studio.togglePlay()}
      >
        <Icon name={studio.playing ? 'stop' : 'play'} />
      </button>
      <Led count={studio.flashes.base ?? 0} />
      <button class="btn input" class:on={studio.inputOn} aria-pressed={studio.inputOn} onclick={() => studio.toggleInput()}>
        INPUT
      </button>
      <span class="spacer"></span>
      <button class="btn icon" class:active={showSettings} aria-label="Settings" onclick={() => (showSettings = !showSettings)}>
        <Icon name="more" />
      </button>
    </div>

    {#if showSettings}
      <div class="settings">
        <label>
          <span>LATENCY</span>
          <input
            type="range"
            min="-100"
            max="200"
            step="1"
            value={studio.latencyOffsetMs}
            oninput={(e) => studio.setLatencyOffset(e.currentTarget.valueAsNumber)}
          />
          <span class="value">{studio.latencyOffsetMs} ms</span>
        </label>
      </div>
    {/if}

    <!-- Tracks stack upward: the base sits at the bottom, new tracks pile on top. -->
    <div class="stack">
      {#each studio.tracks as track (track.id)}
        <TrackPanel {track} />
      {/each}
      <!-- The space the next track will take. Appears once there is a base to build on. -->
      {#if studio.hasBase}
        <button class="next" aria-label="Add track" onclick={() => studio.addTrack()}>
          <Icon name="add" />
        </button>
      {/if}
    </div>
  </main>

  {#if studio.editing}
    <Editor track={studio.editing} />
  {/if}
{/if}

{#if studio.error}
  <button class="error" onclick={() => (studio.error = null)}>{studio.error}</button>
{/if}

<style>
  .start {
    position: fixed;
    inset: 0;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 16px;
    background: var(--bg);
    border: none;
    color: var(--text);
  }
  .logo {
    font-size: 20px;
    letter-spacing: 0.4em;
  }
  .hint {
    font-size: 11px;
    letter-spacing: 0.2em;
    color: var(--text-dim);
  }
  main {
    max-width: var(--max-width);
    margin: 0 auto;
    min-height: 100dvh;
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: var(--gap);
    padding-top: calc(var(--gap) + env(safe-area-inset-top));
    padding-bottom: calc(var(--gap) + env(safe-area-inset-bottom));
  }
  .topbar {
    display: flex;
    align-items: center;
    gap: var(--gap);
  }
  .transport {
    width: calc(var(--btn-height) * 1.6);
  }
  .icon {
    width: var(--btn-height);
  }
  .input {
    padding: 0 16px;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--text-dim);
  }
  .input.on {
    background: var(--rec);
    color: #fff;
  }
  .spacer {
    flex: 1;
  }
  .settings label {
    display: grid;
    grid-template-columns: 72px 1fr 56px;
    align-items: center;
    gap: var(--gap);
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .settings input {
    accent-color: var(--accent);
  }
  .value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .stack {
    flex: 1;
    display: flex;
    flex-direction: column-reverse;
    justify-content: flex-start;
    gap: var(--gap);
    overflow-y: auto;
  }
  .next {
    flex-shrink: 0;
    height: calc(var(--panel-height) / 2);
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--panel-next);
    color: var(--text-dim);
    border: none;
    border-radius: var(--radius);
    padding: 0;
  }
  .next:active {
    background: var(--btn);
  }
  .error {
    position: fixed;
    left: var(--gap);
    right: var(--gap);
    bottom: calc(var(--gap) + env(safe-area-inset-bottom));
    padding: 12px;
    background: var(--rec);
    color: #fff;
    border: none;
    border-radius: var(--radius);
    font-size: 12px;
    z-index: 20;
  }
</style>
