<script lang="ts">
  import { keyDown, keyUp, releaseAll } from './app/keyboard'
  import { studio } from './app/studio.svelte'
  import { doubleTap } from './ui/doubleTap'
  import Editor from './ui/Editor.svelte'
  import Icon from './ui/Icon.svelte'
  import Led from './ui/Led.svelte'
  import TrackPanel from './ui/TrackPanel.svelte'

  let showSettings = $state(false)

  // Dropping audio files. A counter, because entering a child element fires leave for its parent.
  let dragDepth = $state(0)
  const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false

  function dragEnter(e: DragEvent) {
    if (hasFiles(e)) dragDepth++
  }
  function dragLeave(e: DragEvent) {
    if (hasFiles(e)) dragDepth = Math.max(0, dragDepth - 1)
  }
  function dragOver(e: DragEvent) {
    // Required for the drop to be accepted; also stops the browser opening the file.
    if (hasFiles(e)) e.preventDefault()
  }
  function drop(e: DragEvent) {
    if (!hasFiles(e)) return
    e.preventDefault()
    dragDepth = 0
    void studio.importFiles([...(e.dataTransfer?.files ?? [])])
  }
</script>

<svelte:window
  onkeydown={keyDown}
  onkeyup={keyUp}
  onblur={releaseAll}
  ondragenter={dragEnter}
  ondragleave={dragLeave}
  ondragover={dragOver}
  ondrop={drop}
/>

{#if dragDepth > 0}
  <div class="drop">DROP AUDIO</div>
{/if}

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
      <button
        class="btn metronome"
        class:on={studio.metronomeOn}
        aria-label="Metronome"
        aria-pressed={studio.metronomeOn}
        disabled={!studio.hasBase}
        onclick={() => studio.toggleMetronome()}
      >
        <Icon name="metronome" size={20} />
      </button>
      <button
        class="btn input"
        aria-label="Duplicate scene"
        disabled={!studio.hasBase || studio.recordingId !== null}
        onclick={() => studio.duplicateScene()}
      >
        DUP
      </button>
      <span class="spacer"></span>
      <button class="btn icon" class:active={showSettings} aria-label="Settings" onclick={() => (showSettings = !showSettings)}>
        <Icon name="more" />
      </button>
    </div>

    <!-- One button per scene. Pointer-down, so the switch lands the moment it is touched. -->
    <div class="scenes" role="group" aria-label="Scenes">
      {#each studio.scenes as scene, i (scene.id)}
        <button
          class="btn scene"
          class:current={scene.id === studio.sceneId}
          aria-pressed={scene.id === studio.sceneId}
          disabled={studio.recordingId !== null}
          onpointerdown={() => studio.selectScene(scene.id)}
        >
          {i + 1}
        </button>
      {/each}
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
            use:doubleTap={() => studio.setLatencyOffset(0)}
          />
          <span class="value">{studio.latencyOffsetMs} ms</span>
        </label>
        <div class="midi">
          <span>MIDI</span>
          {#if studio.midiState === 'ready'}
            <span class="status">{studio.midiDevices.length ? studio.midiDevices.join(', ') : 'NO KEYBOARD FOUND'}</span>
            <span></span>
            <span class="status last">{studio.midiLast ?? 'PLAY A KEY: IT SHOWS HERE'}</span>
          {:else if studio.midiState === 'unsupported'}
            <span class="status">NOT AVAILABLE IN THIS BROWSER</span>
          {:else}
            <button class="btn" disabled={studio.midiState === 'connecting'} onclick={() => studio.connectMidi()}>
              {studio.midiState === 'denied' ? 'BLOCKED: TRY AGAIN' : 'CONNECT'}
            </button>
          {/if}
        </div>
        <div class="project">
          <span>PROJECT</span>
          <button class="btn" disabled={studio.isEmpty} onclick={() => studio.saveProject()}>SAVE</button>
          <button class="btn" disabled={studio.recordingId !== null} onclick={() => studio.pickProject()}>OPEN</button>
        </div>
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

{#if studio.notice}
  <div class="notice">{studio.notice}</div>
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
    flex-wrap: wrap;
    align-items: center;
    gap: var(--gap);
  }
  .transport {
    /* Wide when there is room, narrower on small phones so the top bar stays on one line. */
    flex: 0 1 calc(var(--btn-height) * 1.6);
    min-width: 48px;
  }
  .icon {
    width: 44px;
  }
  .input {
    flex-shrink: 0;
    padding: 0 10px;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--text-dim);
  }
  .metronome {
    flex-shrink: 0;
    width: 40px;
    color: var(--text-dim);
  }
  .metronome.on {
    background: var(--accent);
    color: var(--bg);
  }
  .input.on {
    background: var(--rec);
    color: #fff;
  }
  .spacer {
    flex: 1;
  }
  .scenes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap);
  }
  .scene {
    flex: 0 0 auto;
    min-width: 44px;
    height: 36px;
    padding: 0 12px;
    font-size: 12px;
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
  }
  .scene.current {
    background: var(--accent);
    color: var(--bg);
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
  .settings {
    display: flex;
    flex-direction: column;
    gap: var(--gap);
  }
  .midi {
    display: grid;
    grid-template-columns: 72px 1fr;
    align-items: center;
    gap: var(--gap);
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .midi .btn {
    height: 36px;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--text);
  }
  .midi .status {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text);
  }
  .midi .last {
    color: var(--text-dim);
    letter-spacing: 0.06em;
  }
  .project {
    display: grid;
    grid-template-columns: 72px 1fr 1fr;
    align-items: center;
    gap: var(--gap);
    font-size: 11px;
    letter-spacing: 0.12em;
    color: var(--text-dim);
  }
  .project .btn {
    height: 36px;
    font-size: 11px;
    letter-spacing: 0.16em;
    color: var(--text);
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
  .drop {
    position: fixed;
    inset: 8px;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: center;
    border: 2px dashed var(--text-dim);
    border-radius: var(--radius);
    background: rgb(0 0 0 / 0.6);
    color: var(--text);
    font-size: 12px;
    letter-spacing: 0.3em;
    pointer-events: none;
  }
  .notice {
    position: fixed;
    left: var(--gap);
    right: var(--gap);
    bottom: calc(var(--gap) + env(safe-area-inset-bottom));
    padding: 12px;
    background: var(--btn-active);
    color: var(--text);
    border-radius: var(--radius);
    font-size: 12px;
    text-align: center;
    z-index: 20;
    pointer-events: none;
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
