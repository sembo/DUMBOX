<script lang="ts">
  import { keyDown, keyUp, releaseAll } from './app/keyboard'
  import { menu } from './app/menu.svelte'
  import { studio, type Track } from './app/studio.svelte'
  import { BASE_ID } from './engine/types'
  import { doubleTap } from './ui/doubleTap'
  import Backdrop from './ui/Backdrop.svelte'
  import CameraCapture from './ui/CameraCapture.svelte'
  import Confirm from './ui/Confirm.svelte'
  import { clock } from './ui/format'
  import ContextMenu from './ui/ContextMenu.svelte'
  import Editor from './ui/Editor.svelte'
  import Icon from './ui/Icon.svelte'
  import Keyboard from './ui/Keyboard.svelte'
  import MixScreen from './ui/MixScreen.svelte'
  import NavBar from './ui/NavBar.svelte'
  import OpenChoice from './ui/OpenChoice.svelte'
  import { LONG_PRESS_MS } from './ui/recPress'
  import TrackPanel from './ui/TrackPanel.svelte'

  // The window's title: the file name of the project the screen is inside.
  $effect(() => {
    document.title = (studio.view === 'project' ? studio.projectName : null) ?? 'DUMBOX'
  })

  // The stack, bottom up: the base alone in the first row, then the tracks in rows, and the empty slot for the next track.
  // A row holds as many track circles as fit across (two on a phone, more in a wide window), and is centered.
  type Cell = { track: Track | null }
  let stackWidth = $state(0)
  const trackSize = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--track-size')) || 200
  const gap = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--gap')) || 8
  const columns = $derived(Math.max(2, Math.floor((stackWidth - 2 * gap + gap) / (trackSize + gap))))
  const rows = $derived.by(() => {
    const base = studio.tracks.find((t) => t.id === BASE_ID)
    const cells: Cell[] = studio.tracks.filter((t) => t.id !== BASE_ID).map((track) => ({ track }))
    if (studio.hasBase) cells.push({ track: null })
    const out: Cell[][] = base ? [[{ track: base }]] : []
    for (let i = 0; i < cells.length; i += columns) out.push(cells.slice(i, i + columns))
    return out
  })

  // A scene button: a touch switches to it at once. A right-click, or holding a finger on it, offers Delete Scene.
  let sceneTimer = 0
  function sceneMenu(button: HTMLElement, id: string) {
    // Nothing to offer while it is the only scene.
    if (studio.scenes.length < 2 || studio.recordingId !== null) return
    const box = button.getBoundingClientRect()
    // Above the button: the buttons are at the bottom of the screen, and a finger must not hide the menu.
    menu.show(box.left, box.top - 56, [{ label: 'Delete Scene', action: () => studio.removeScene(id) }])
  }
  function sceneDown(e: PointerEvent, id: string) {
    // Only the main button switches: a right-click (Ctrl+click on a Mac) just opens the menu.
    if (e.button !== 0 || e.ctrlKey) return
    studio.selectScene(id)
    if (e.pointerType !== 'touch') return
    const button = e.currentTarget as HTMLElement
    window.clearTimeout(sceneTimer)
    sceneTimer = window.setTimeout(() => sceneMenu(button, id), LONG_PRESS_MS)
  }
  function sceneUp() {
    window.clearTimeout(sceneTimer)
  }
  function sceneContext(e: MouseEvent, id: string) {
    e.preventDefault()
    sceneMenu(e.currentTarget as HTMLElement, id)
  }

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
  onpointerdowncapture={() => void studio.engine?.wake()}
  ondragenter={dragEnter}
  ondragleave={dragLeave}
  ondragover={dragOver}
  ondrop={drop}
/>

{#if dragDepth > 0}
  <div class="drop">DROP AUDIO</div>
{/if}

{#if !studio.entered}
  <div class="start">
    <Backdrop />
    <span class="logo">DUMBOX</span>
    <div class="choices">
      <button class="choice" disabled={studio.starting} onclick={() => studio.newProject()}>NEW PROJECT</button>
      <button class="choice" disabled={studio.starting} onclick={() => studio.openProjectAtStart()}>OPEN PROJECT</button>
    </div>
    {#if studio.recent.length > 0}
      <div class="recent" role="group" aria-label="Recent projects">
        <span class="hint">RECENT</span>
        {#each studio.recent as project (project.name)}
          <button disabled={studio.starting} onclick={() => studio.openRecent(project.name)}>
            {project.name.replace(/\.(dumbox|drumbox)$/i, '')}
          </button>
        {/each}
      </div>
    {/if}
    <span class="hint">{studio.starting ? 'STARTING…' : (studio.launchFile?.name.toUpperCase() ?? '')}</span>
  </div>
{:else}
  <main>
    <Backdrop />
    <NavBar />
    {#if studio.view === 'mix'}
      <MixScreen />
    {:else}
      <!-- The tracks, and the editor over them: the scenes, the toolbar and the keyboard below stay in reach. -->
      <div class="tracks-area">
        <!-- Tracks stack upward: the base sits at the bottom of the stack (just above the scenes), new tracks pile on top. -->
        <div class="stack" bind:clientWidth={stackWidth}>
          {#each rows as row, r (r)}
            <div class="row" class:alone={r === 0} style:--columns={row.length}>
              {#each row as cell (cell.track?.id ?? 'add')}
                {#if cell.track}
                  <TrackPanel track={cell.track} />
                {:else}
                  <!-- The space the next track will take. Appears once there is a base to build on. -->
                  <button class="next" aria-label="Add track" onclick={() => studio.addTrack()}>
                    <Icon name="add" />
                  </button>
                {/if}
              {/each}
            </div>
          {/each}
        </div>
        {#if studio.editing}
          <Editor track={studio.editing} />
        {/if}
      </div>
      {#if studio.settingsOpen}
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
            <span>INPUT</span>
            {#if !studio.devicesNamed}
              <button class="btn" onclick={() => studio.allowDevices()}>SHOW MICROPHONES</button>
            {:else}
              <select
                value={studio.inputId ?? ''}
                aria-label="Microphone"
                onchange={(e) => studio.chooseInput(e.currentTarget.value || null)}
              >
                <option value="">DEFAULT</option>
                {#each studio.inputDevices as d (d.id)}
                  <option value={d.id}>{d.label}</option>
                {/each}
                {#if studio.inputId && !studio.inputDevices.some((d) => d.id === studio.inputId)}
                  <option value={studio.inputId}>(NOT CONNECTED)</option>
                {/if}
              </select>
            {/if}
          </div>
          <div class="midi">
            <span>OUTPUT</span>
            {#if !studio.canChooseOutput}
              <span class="status">CHOSEN BY THE SYSTEM IN THIS BROWSER</span>
            {:else}
              <select
                value={studio.outputId ?? ''}
                aria-label="Output"
                onchange={(e) => studio.chooseOutput(e.currentTarget.value || null)}
              >
                <option value="">DEFAULT</option>
                {#each studio.outputDevices as d (d.id)}
                  <option value={d.id}>{d.label}</option>
                {/each}
              </select>
            {/if}
          </div>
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
          <div class="project">
            <span>EXPORT</span>
            <button class="btn" disabled={!studio.hasBase} onclick={() => studio.exportMidi()}>MIDI</button>
            <button class="btn" disabled={!studio.hasBase} onclick={() => studio.exportSamples()}>SAMPLES</button>
          </div>
          <div class="project">
            <span></span>
            <button class="btn" disabled={!studio.hasBase} onclick={() => studio.exportLoop()}>LOOP</button>
            <button class="btn live" class:on={studio.liveRecording} aria-pressed={studio.liveRecording} disabled={!studio.hasBase && !studio.liveRecording} onclick={() => studio.toggleLive()}>
              LIVE{studio.liveRecording ? ` ${clock(studio.liveSeconds)}` : ''}
            </button>
          </div>
        </div>
      {/if}

      <!-- One button per scene. Pointer-down, so the switch lands the moment it is touched. -->
      <div class="scenes" role="group" aria-label="Scenes">
        {#each studio.scenes as scene, i (scene.id)}
          <button
            class="btn scene"
            class:current={scene.id === studio.sceneId}
            aria-pressed={scene.id === studio.sceneId}
            disabled={studio.recordingId !== null}
            onpointerdown={(e) => sceneDown(e, scene.id)}
            onpointerup={sceneUp}
            onpointercancel={sceneUp}
            onpointerleave={sceneUp}
            oncontextmenu={(e) => sceneContext(e, scene.id)}
          >
            {i + 1}
          </button>
        {/each}
        <!-- Copy the current scene / add an empty one. Outlined, so they read as actions, not scenes. -->
        <button
          class="btn scene outlined"
          aria-label="Duplicate scene"
          disabled={!studio.hasBase || studio.recordingId !== null}
          onclick={() => studio.duplicateScene()}
        >
          <Icon name="duplicate" size={18} />
        </button>
        <button
          class="btn scene outlined"
          aria-label="Add empty scene"
          disabled={studio.recordingId !== null}
          onclick={() => studio.addScene()}
        >
          <Icon name="add" size={18} />
        </button>
      </div>

      <!-- The toolbar, at the bottom of the screen: play on the left, INPUT in the middle, the rest on the right. -->
      <div class="toolbar">
        <button
          class="btn transport"
          class:active={studio.playing}
          aria-label={studio.playing ? 'Stop' : 'Play'}
          disabled={!studio.hasBase}
          onclick={() => studio.togglePlay()}
        >
          <Icon name={studio.playing ? 'stop' : 'play'} />
        </button>
        <!-- A bar, unlike the record dot: red on the usual button grey while off; when on, the button turns red and the bar white. -->
        <button
          class="btn input"
          class:on={studio.inputOn}
          aria-label="Input"
          aria-pressed={studio.inputOn}
          onclick={() => studio.toggleInput()}
        >
          <span class="bar"></span>
        </button>
        <div class="tools">
          <button
            class="btn tool"
            class:on={studio.metronomeOn}
            aria-label="Metronome"
            aria-pressed={studio.metronomeOn}
            disabled={!studio.hasBase}
            onclick={() => studio.toggleMetronome()}
          >
            <Icon name="metronome" size={20} />
          </button>
          <button
            class="btn tool"
            class:on={studio.keyboardOpen}
            aria-label="Keyboard"
            aria-pressed={studio.keyboardOpen}
            onclick={() => studio.toggleKeyboard()}
          >
            <Icon name="keyboard" size={20} />
          </button>
          <button class="btn icon" class:active={studio.settingsOpen} aria-label="Settings" onclick={() => studio.toggleSettings()}>
            <Icon name="more" />
          </button>
        </div>
      </div>

      <!-- Room for the on-screen keyboard, so it never covers the tracks. -->
      {#if studio.keyboardOpen}
        <div class="kb-room"></div>
      {/if}
    {/if}
  </main>
{/if}

<OpenChoice />
<Confirm />
<ContextMenu />
<CameraCapture />

{#if studio.engine && studio.keyboardOpen && studio.view === 'project'}
  <Keyboard />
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
    gap: 20px;
    /* Scrolls if the recent projects do not fit (a phone held sideways). */
    justify-content: safe center;
    overflow-y: auto;
    padding: calc(var(--gap) + env(safe-area-inset-top)) var(--gap) calc(var(--gap) + env(safe-area-inset-bottom));
    background: var(--bg);
    color: var(--text);
  }
  .start > * {
    flex-shrink: 0;
  }
  .recent {
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 100%;
  }
  .recent button {
    max-width: 100%;
    min-height: 40px;
    padding: 8px 20px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 13px;
    letter-spacing: 0.04em;
    color: var(--text-dim);
    background: none;
    border: none;
    border-radius: var(--radius);
  }
  .recent button:active {
    background: var(--btn);
    color: var(--text);
  }
  /* Plain text, with plenty of room between the two and around each, so a finger cannot hit the wrong one. */
  .choices {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
  }
  .choice {
    min-width: 240px;
    min-height: 52px;
    padding: 16px 40px;
    font-size: 13px;
    letter-spacing: 0.24em;
    color: var(--text);
    background: none;
    border: none;
    border-radius: var(--radius);
  }
  .choice:active {
    background: var(--btn);
  }
  .choice:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .logo {
    font-size: 44px;
    letter-spacing: 0.3em;
    /* The letter-spacing also trails the last letter; pull it back so the word stays centered. */
    margin-right: -0.3em;
  }
  .hint {
    min-height: 1em;
    font-size: 11px;
    letter-spacing: 0.2em;
    color: var(--text-dim);
  }
  main {
    max-width: var(--max-width);
    margin: 0 auto;
    /* The screen is as tall as the window: the tracks scroll inside it, and the scenes and toolbar stay at the bottom.
       Fixed and opaque up to the top edge: without such a box there, iOS fades the top of the installed app. */
    position: fixed;
    inset: 0;
    background: var(--bg);
    display: flex;
    flex-direction: column;
    gap: var(--gap);
    padding: var(--gap);
    padding-top: calc(var(--gap) + env(safe-area-inset-top));
    padding-bottom: calc(var(--gap) + env(safe-area-inset-bottom));
  }
  /* The two sides are equally wide, so the middle button is in the middle of the screen. */
  .toolbar {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr);
    align-items: center;
    gap: var(--gap);
  }
  .transport {
    justify-self: start;
    width: min(100%, calc(var(--btn-height) * 1.6));
  }
  .tools {
    display: flex;
    justify-content: flex-end;
    gap: 4px;
  }
  .icon {
    width: 44px;
  }
  /* As wide as the two sides leave room for (they need 132px each), within limits. */
  .input {
    width: clamp(64px, 100vw - 296px, 128px);
    padding: 0;
    color: var(--rec);
    display: flex;
    align-items: center;
    justify-content: center;
  }
  /* Three times as wide as the record dot, and lower than it. */
  .bar {
    width: 33px;
    height: 8px;
    border-radius: 1px;
    background: currentColor;
  }
  .tool {
    flex: 0 1 40px;
    min-width: 0;
    padding: 0;
    color: var(--text-dim);
  }
  .tool.on {
    background: var(--accent);
    color: var(--bg);
  }
  .input.on {
    background: var(--rec);
    color: #fff;
  }
  .scenes {
    display: flex;
    flex-wrap: wrap;
    gap: var(--gap);
  }
  .scene {
    flex: 0 0 auto;
    min-width: 44px;
    height: var(--scene-height);
    padding: 0 12px;
    font-size: 12px;
    color: var(--text-dim);
    font-variant-numeric: tabular-nums;
  }
  .scene.outlined {
    background: transparent;
    border: 1.5px solid var(--outline);
  }
  .scene.outlined:disabled {
    opacity: 0.4;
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
    /* A rounded frame, so the settings read as a separate panel. */
    padding: 12px;
    border: 1px solid var(--outline);
    border-radius: var(--radius);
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
  .midi select {
    min-width: 0;
    height: 36px;
    padding: 0 8px;
    font-size: 11px;
    letter-spacing: 0.06em;
    color: var(--text);
    background: transparent;
    border: 1px solid var(--outline);
    border-radius: var(--radius);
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
  /* LIVE while it records: the same red as the record dot. */
  .project .btn.live.on {
    background: var(--rec);
    color: #fff;
  }
  .settings input {
    accent-color: var(--accent);
  }
  .value {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }
  .tracks-area {
    position: relative;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }
  .stack {
    /* Room around the circles for the selected one's glow, which the scrolling box would cut off. The margin cancels the padding. */
    margin: calc(var(--gap) * -1) calc(var(--gap) * -1) 0;
    padding: var(--gap) var(--gap) 0;
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column-reverse;
    justify-content: flex-start;
    gap: var(--gap);
    overflow-y: auto;
  }
  .row {
    flex-shrink: 0;
    display: grid;
    grid-template-columns: repeat(var(--columns), minmax(0, var(--track-size)));
    justify-content: center;
    align-items: start;
    gap: var(--gap);
  }
  /* The base has a row to itself. */
  .row.alone {
    grid-template-columns: 1fr;
  }
  .next {
    width: 100%;
    aspect-ratio: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    background: var(--panel-next);
    color: var(--panel-next-icon);
    border: none;
    border-radius: 50%;
    padding: 0;
  }
  .next:active {
    background: var(--btn);
  }
  .kb-room {
    flex-shrink: 0;
    height: var(--keyboard-height);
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
    /* At the top of the window, under its title bar (and under the status bar of a phone). */
    top: calc(env(safe-area-inset-top) + var(--gap));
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
    top: calc(env(safe-area-inset-top) + var(--gap));
    padding: 12px;
    background: var(--rec);
    color: #fff;
    border: none;
    border-radius: var(--radius);
    font-size: 12px;
    z-index: 20;
  }
</style>
