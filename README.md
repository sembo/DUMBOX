# DrumBox

A layered drum sampler / sequencer for Mac and iPhone, built as a PWA.

Record a base loop, then stack tracks on top of it. Hits are placed by ear: press Play
on a track while the loop runs and the hit lands where you pressed. Hold Delete to erase
the hits you hear. No piano roll — each track only has an LED that lights when it sounds.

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
- `src/ui/` — Svelte components
- `src/app.css` — design tokens (colors, sizes)
