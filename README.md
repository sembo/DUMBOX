# DumBox

A layered drum sampler / sequencer for Mac and iPhone, built as a PWA.

Record a base loop, then stack tracks on top of it. Hits are placed by ear: press Play
on a track while the loop runs and the hit lands where you pressed. Hold Delete to erase
the hits you hear. Hits are only placed while INPUT is on; turn it off to practise.
No piano roll — each track only has an LED that lights when it sounds.

## Scenes

A scene is one screen of tracks. DUP (next to INPUT) copies the current scene to a new last scene
and switches to it. The scene buttons under the top bar switch scenes at once: the new scene plays
from the playhead position the old one had reached. Each scene has its own tracks, hits, Mute/Solo
and selection. Samples are shared between a scene and its copies; editing a track in one scene
does not change the other. Scenes cannot be switched while recording or editing.

## Metronome

The metronome button (between INPUT and DUP) turns the click on and off. Its beats come from the
base track: the length of the base loop is four beats, so there is no tempo setting, and it cannot
be turned on until a base has been recorded. The loop start is beat 1 (a higher click); the other
three beats divide the loop evenly, so the click always stays with the loop. Change the length of
the base (trim, pitch, or the tap in the base editor) and the tempo follows. While the loop is
stopped the click keeps going at the same tempo. The on/off state is not saved in the project.

## MIDI keyboard

In Chrome (and other Chromium browsers; not Safari or iPhone), press CONNECT in the ⋯ menu's MIDI
row and allow MIDI once; after that it connects by itself. A key plays the **selected** track's
sample at that pitch: middle C (note 60) plays it unchanged, other keys play it faster or slower
(pitch and length change together, like PITCH). Up to 8 notes sound at once per track. Velocity sets
the volume. The sample plays to its end whatever the key does. Notes you play are heard even if the track
is muted (or another track is soloed); only the notes already placed on the loop stay silent. The Play
button and Space work the same way. With INPUT on, the notes you play are
placed on the loop with their pitch and velocity, like button presses; Delete erases them as usual.
The base has no notes to play: select a track that has a sound (the menu's MIDI row shows the last key
and where it went, so you can tell whether keys arrive).

## Projects

The ⋯ menu has PROJECT: SAVE and OPEN (also Cmd/Ctrl+S and Cmd/Ctrl+O). A project is one `.dumbox`
file: a ZIP with `project.json` (scenes, tracks, names, hits, trim and effect settings, Mute/Solo)
and one WAV per recording (32-bit float, mono). A recording shared by duplicated scenes is stored
once. Opening replaces the current project after a confirmation, and starts stopped with INPUT off.
You can also drop a `.dumbox` file on the window. Files saved earlier as `.drumbox` still open. On a phone, SAVE opens the share sheet.
Projects saved at another sample rate are converted when opened.

Double-click (or double-tap) a slider to put it back to its default value.

## Audio files

Drop an audio file on the window. With no base yet it becomes the base loop; otherwise each file
becomes a new track named after the file. Files are mixed down to mono and limited to 60 seconds.

## Keys

Keys act on the selected track (the one last touched).

| Key | Action |
| --- | --- |
| Space | Hit the selected track (base selected: start/stop the loop). In a track editor: play the sound once from the start. In the base editor: see below |
| Delete (hold) | Erase the selected track's hits |
| R | Start / stop recording (in the editor: re-record that track) |
| S / M | Solo / Mute the selected track |
| E | Open / close the editor |
| Esc | Input mode on / off |
| Up / Down | Select the track above / below |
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
- `src/project/` — the project file: `project.ts` (format), `zip.ts`, `wav.ts`, `files.ts` (save / pick a file)
- `src/ui/` — Svelte components
- `src/app.css` — design tokens (colors, sizes)
