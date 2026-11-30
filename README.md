# DrumBox

A layered drum sampler / sequencer for Mac and iPhone, built as a PWA.

Record a base loop, then stack tracks on top of it. Hits are placed by ear: press Play
on a track while the loop runs and the hit lands where you pressed. Hold Delete to erase
the hits you hear. Hits are only placed while INPUT is on; turn it off to practise.
No piano roll — each track only has an LED that lights when it sounds.

## Keys

Keys act on the selected track (the one last touched).

| Key | Action |
| --- | --- |
| Space | Hit the selected track (base selected: start/stop the loop). In a track editor: play the sound once from the start. In the base editor: see below |
| Delete (hold) | Erase the selected track's hits |
| R | Start / stop recording |
| E | Open / close the editor |
| Esc | Input mode on / off |
| Enter | Start / stop the loop |

The base editor keeps the loop playing. Space (or its play button) restarts the loop from the
head; pressing it again before the first pass reaches the end sets the loop end at that point.
Drag the end handle to lengthen the loop again. With REVERSE on, the loop starts at the right
side of the waveform, so a tap moves the left (start) handle instead.

Reversing the base flips its audio but keeps every hit at the same time in the loop.

## Develop

    npm install
    npm run dev      # http://localhost:5173
    npm run check    # type check
    npm run build    # production build in dist/

Microphone access needs HTTPS (or localhost), so test on iPhone from the deployed site.

## Structure

- `src/engine/` — audio engine, independent of the UI (planned to be ported to native Swift)
  - `types.ts` — data types and the command/event protocol
  - `dsp/effects.ts` — trimming and effects as pure functions on Float32Array
  - `worklets/` — audio-thread code: sequencer and recorder
  - `AudioEngine.ts` — main-thread facade
- `src/app/studio.svelte.ts` — app state and actions; the only place that talks to the engine
- `src/app/keyboard.ts` — key bindings
- `src/ui/` — Svelte components
- `src/app.css` — design tokens (colors, sizes)
