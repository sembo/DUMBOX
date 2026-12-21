# DUMBOX

A layered drum sampler / sequencer for Mac and iPhone, built as a PWA.

Record a base loop, then stack tracks on top of it. Hits are placed by ear: press Play
on a track while the loop runs and the hit lands where you pressed. Hold Delete to erase
the hits you hear. Hits are only placed while INPUT is on (the button with the red bar; it turns red while on); turn it off to practise.
No piano roll — each track is a circle that lights up when it sounds.

The toolbar (play on the left, INPUT in the middle, metronome, keyboard and ⋯ on the right) is at the bottom of the screen, with the scene buttons just above it,
then the base, and new tracks pile up above that (scroll up for the older ones).

It can be installed as an app (Chrome: the install button in the address bar; Safari on Mac: Add to Dock; iPhone / iPad:
Add to Home Screen) and then opens in its own window and works offline. In the Chrome-installed app, double-clicking a
`.dumbox` file opens it.

Every track is a round panel with its name under it. The base is on a row of its own; the other tracks sit
two to a row on a phone held upright (the layout uses the whole width of the window or screen, on a PC and an iPad too, so more fit in a row). A new track has a Rec button in the middle; once it has a sound the middle is the Play
button. Around it: Edit at 12 o'clock, Solo at 3, Erase at 6 and Mute at 9. Press and hold (or right-click)
the circle, away from the buttons, for a menu with Delete Track. The Rec button is a red dot, and while a track is recording its whole circle turns red.

The first screen has two choices. **NEW PROJECT** starts with an empty project. **OPEN PROJECT** asks
for a `.dumbox` file and starts with it (if the dialog is cancelled or the file cannot be read, the
first screen stays). Either way it is the tap that starts the audio.

## TOP: the MIX screen

The bar at the top of the screen shows where you are: **TOP** > the file name of the project you are in (UNTITLED for a
new one). Press **TOP** to go up to the MIX screen, where every project that is loaded sits side by side and several can
play at once, each on its own loop.

A project appears there as the BASE circle of the scene it is on, with its picture. The middle button plays and stops
it (there is no Rec, and no − or +), the headphones and the speaker at 3 and 9 o'clock Solo and Mute the whole project,
and the button at 12 o'clock goes into it. Nothing is recorded or edited on the MIX screen. Press and hold (or
right-click) a circle, away from the buttons, for Remove from MIX; it asks first only if the project has changes that
are not in its file. Mute and Solo there are not saved in the project.

Every playing project lights up at the start of its loop, also one that is muted or turned down, so that its beat can
be seen before it is brought in. While a project file is being read, a circle breathes where it will appear.

The MIX screen holds up to 4 projects. The **+** circle, shown while there is room, opens the file dialog; several
`.dumbox` files can be chosen at once. Dropping them on the screen adds them too. **LIVE** at the lower right records
the whole mix.

Going up or into a project does not stop anything. Inside a project the toolbar, the keys and the metronome act on that
project only, and the top bar shows how many other projects are playing, or MUTED IN MIX if this one is silenced there.
INPUT turns off when you leave a project, and TOP is unavailable while recording. Without M and S the projects play
independently: they are not matched in tempo or lined up to each other.

### Master and Sync

The button at 6 o'clock mixes the projects in time, taking one pass of each base loop as a bar of four beats.

- **M** makes a project the master (amber). The buttons of the others turn into **S**. Pressing the master's M again
  releases it, so that another can be chosen.
- **S** switches Sync on (blue): the project takes the master's tempo and its beats are lined up with the master's. A
  loop about half or double as long runs at half or double time, whichever changes its speed least. A synced project
  that is started while another plays comes in at once, at the same place in the bar.

### Volume and pitch

Under each project are two sliders. Drag them up or down (a touch alone changes nothing); double-tap to go back.

- **VOL**, on the left: the project's level in the mix, from silent to as recorded.
- **Pitch**, on the right: the project's speed, up to 50% from its own tempo, with its BPM above and the change below.
  The master's (amber) takes the synced projects with it. Theirs (blue) move along, showing the speed each one really
  has, and cannot be moved by hand. A project that is not synced can be set freely.

Speed works like a record: faster is also higher in pitch. Switching Sync off or releasing the master changes nothing
by itself: each project goes on at the speed it had. Volume and speed are not saved in the project, and Mixdown exports
at the original tempo.

On the MIX screen: Space or Enter plays / stops the selected project, the arrows select, S / M Solo / Mute it, 1 – 9 mute
a project by its place in the list, and E goes into it.

## Scenes

A scene is one screen of tracks. The scene buttons under the top bar switch scenes at once: the new
scene plays from the playhead position the old one had reached. At the right end of that row, the
copy button copies the current scene to a new last scene and switches to it, and + adds an empty
scene (nothing in it yet, so playback stops until a base is recorded). Each scene has its own tracks, hits, Mute/Solo
and selection. Samples are shared between a scene and its copies; editing a track in one scene
does not change the other. Scenes cannot be switched while recording.

The track editor covers only the tracks: the scene buttons, the toolbar and the on-screen keyboard below it
stay in use. Switching, copying or adding a scene closes the editor first, and so does the ⋯ button.

To delete a scene, right-click its number (on a phone, hold a finger on it) and choose Delete Scene.
It asks first if the scene has any sound in it; there is no undo. The last remaining scene cannot be
deleted.

### Longer scenes

The − and + buttons at the lower left and lower right of the round BASE panel (7 and 5 o'clock) change how long the scene lasts. + pastes a copy
of the scene's last pass (the base and every track's hits) after the end of the loop, so the loop is
twice as long; pressing it again copies the pass that is now last (passes 1 and 2 become 1, 2, 2, then
1, 2, 2, 2). Each copy then has its own hits: they can be played, erased and re-recorded without changing the
other passes. − removes the last copy, with whatever is in it (it is greyed out while there is only one
pass). A scene can be up to 16 passes long. The metronome keeps the tempo of one pass, and the loop
position bar covers the whole length. A MIDI export of the scene has one bar per pass.

## Metronome

The metronome button (next to the keyboard button) turns the click on and off. Its beats come from the
base track: the length of the base loop is four beats, so there is no tempo setting, and it cannot
be turned on until a base has been recorded. The loop start is beat 1 (a higher click); the other
three beats divide the loop evenly, so the click always stays with the loop. Change the length of
the base (trim, pitch, or the tap in the base editor) and the tempo follows. The click sounds only
while the loop plays: stopping the loop silences it, and the button stays on for the next time.
The on/off state is not saved in the project.

## Loop position

While the loop plays, a marker goes once round the rim of the round BASE panel, clockwise from 12 o'clock, to
show where in the loop it is, and the whole circle lights up in the same color each time the loop comes round to its start (not while the base is muted). It is only a display, and it is delayed to match what you hear. The marker follows the loop even when the base is muted.

## On-screen keyboard

The keyboard button (left of the ⋯ button) opens a piano keyboard across the whole width of the bottom of the screen
(two octaves and a C). It can be used while a track is being edited (the editor scrolls if the screen is too short
for both), so a sound can be played at any pitch while it is edited. Pressing its keys plays the selected track's sample at that pitch, exactly like a MIDI keyboard
does (and with INPUT on it records the notes onto the loop), at a fixed velocity of 100. While it is
open, the computer keys also play it, laid out like a piano (the letters are printed on the keys):

| Row | Keys |
| --- | --- |
| White keys | Z X C V B N M , . / |
| Black keys | S D · G H J · L ; |

**−** and **+** (or the buttons above the keys) move the keyboard down and up an octave. Its lowest C
starts at C4, middle C, the sample's own pitch. While the keyboard is open S and M play notes instead
of Solo and Mute; every other key works as usual.

## Microphone and output

The ⋯ menu's INPUT row chooses the microphone and the OUTPUT row the speaker or headset. Plug in a USB-C headset on an
iPhone and the system may send the microphone to it; pick the iPhone's own microphone here instead. The browser hides
the device names until the microphone has been allowed once, so the INPUT row first shows SHOW MICROPHONES. DEFAULT
leaves the choice to the system. The choice is remembered on this device, and a microphone that is no longer connected is
replaced by the system's choice. It applies to the next recording. Safari and iPhone cannot choose an output from a page
(the system does), so the OUTPUT row only says so there; Chrome can.

## MIDI keyboard

In Chrome (and other Chromium browsers; not Safari or iPhone), press CONNECT in the ⋯ menu's MIDI
row and allow MIDI once; after that it connects by itself. A key plays the **selected** track's
sample at that pitch: middle C (note 60) plays it unchanged, other keys play it faster or slower
(pitch and length change together, like PITCH). Up to 8 notes sound at once per track. Velocity sets
the volume. Unless the track has a release (see below), the sample plays to its end whatever the key does. Notes you play are heard even if the track
is muted (or another track is soloed); only the notes already placed on the loop stay silent. The Play
button and Space work the same way. With INPUT on, the notes you play are
placed on the loop with their pitch and velocity, like button presses; Delete erases them as usual. This is the same while a track's editor is open, where the editor's ▶ button (or Space) places a hit too;
turn INPUT off to try a sound out without recording it.
The base has no notes to play: select a track that has a sound (the menu's MIDI row shows the last key
and where it went, so you can tell whether keys arrive).

## Envelope: attack, decay, release

Each track's editor draws an envelope over the waveform, with a handle for each part to drag with the
mouse or a finger (the base has none):

- **Attack** (top-left handle): drag it right to fade the sound in over a longer time.
- **Decay** (the handle at the right): drag it left to end the fall sooner, and down to fall to a
  lower level (it holds that level, the sustain, to the end). At the top right there is no decay.
- **Release** (the handle at the bottom right): drag it left to give the sound a fade-out after the
  key is let go. At the right edge it is off. It is drawn as the fade a note-off at the end would give.

Double-click (double-tap) a handle to put it back. The line under the waveform gives the times. They
are fractions of the sound's length, so they follow the trim, and they run in real time whatever note
is played (a high note does not shorten them). With REVERSE on, the envelope starts at the right.

The release answers to the note-off of the MIDI keyboard and of the on-screen keyboard (including its
computer keys): letting go of a key fades the note out over the release time. Without a release, a
note-off does nothing, as before. A note played from those keyboards while INPUT is on is placed on the loop
together with how long the key was held, so on every pass the release starts where the key was let go (the
LOOP export does the same, and the MIDI export gives the note that length). The Play button and Space have no
note-off, so what they place plays through (with the attack and decay). The SAMPLES export has the attack and
decay applied; the release is left out, because it depends on when a note ends.

## Projects

The ⋯ menu has PROJECT: SAVE and OPEN (also Cmd/Ctrl+S and Cmd/Ctrl+O). A project is one `.dumbox`
file: a ZIP with `project.json` (scenes, tracks, names, hits, trim and effect settings, Mute/Solo)
and one WAV per recording (32-bit float, mono), plus one JPEG or PNG for each track picture (Set Icon…).
A recording or picture shared by duplicated scenes is stored once. SAVE saves the project you are in. Opening a file from
inside a project asks whether it should REPLACE that project or ADD TO MIX (a new, untouched project is replaced without
asking). An opened project starts stopped, with INPUT off.
You can also drop a `.dumbox` file on the window. Files saved earlier as `.drumbox` still open. On a phone, SAVE opens the share sheet.
Projects saved at another sample rate are converted when opened.

The first screen lists the last 5 projects saved, under OPEN PROJECT: tap a name to open it. For this, saving also
keeps a copy inside the app (in the browser's storage). Desktop Chrome and Edge read the file itself, so later changes
to it are picked up (they may ask to allow it). Elsewhere, such as Safari and iPhone, it is the copy from the time of
saving on that device that opens: for a file changed since, for example on another device through Google Drive, use
OPEN PROJECT. Clearing the site's data empties the list.

### Sharing through Google Drive

The app has no accounts or cloud of its own. To keep projects and samples in Google Drive and use them on
both a Mac and an iPhone, use the Drive that the system already offers:

- **Mac**: install Google Drive for desktop. Drive then shows up as a folder, so SAVE (in Chrome, a real
  Save dialog), OPEN, EXPORT and Import sample can use a folder inside it. In Safari, SAVE puts the file in
  Downloads: move it into Drive from there.
- **iPhone / iPad**: install the Google Drive app and switch Drive on in the Files app (Browse, ⋯, Edit).
  SAVE and EXPORT open the share sheet: choose Save to Files, then Drive. OPEN and Import sample open the
  Files browser, where Drive is listed.
- After saving to Drive on a phone, open the Drive app and check that the file is there with a size. A file of 0 bytes
  holds nothing (the upload or copy did not finish): open the project from RECENT on the first screen and save it again.
- Both devices see the same files once Drive has synced them. Several people can share a Drive folder the
  same way.

## Export to another sequencer

The ⋯ menu's EXPORT row has MIDI, SAMPLES, LOOP and LIVE. MIDI and SAMPLES are meant to be used together: load the WAV files
into a sampler in another sequencer and play them with the MIDI file to rebuild the scene there.

**MIDI** saves the current scene as a Standard MIDI File (`.mid`). The
file is one bar of 4/4 (one pass of the loop), so a DAW can loop it. There is no tempo setting here,
so the tempo is the one the metronome uses: four beats per base loop. Each track becomes a MIDI track
(named after it, on its own channel; channel 10 is skipped because it is the drum channel), with
every hit's note and velocity. The base is one note (C) held for the whole bar. Hits are written as
sixteenth-note triggers, and tracks with no hits are left out. Mute and Solo are ignored, and hits
outside the base's trim are not exported. Middle C (note 60) is a sample at its own pitch, so in a
sampler set the sample's root note to C3 or C4, depending on the DAW.

**SAMPLES** saves one ZIP with a WAV file for every sound the scene uses: the base, and each track that
has hits. Each file has everything applied (trim, reverse, pitch and all effects), so it sounds as it
does here when played at note 60. They are 24-bit mono, at the recording's sample rate; anything
louder than full scale (from DRIVE or LEVEL) is clipped. File names are numbered in stack order
("01 BASE.wav", "02 Snare.wav") and the MIDI tracks have the same names, so they pair up.

**LOOP** saves what is playing now as one WAV file: one loop of the scene (every pass, if it has been
extended), with the base and all the notes mixed down. Mute and Solo are followed, so muted tracks are
left out, and the metronome is not included. A sound still ringing at the end of the loop carries over into
the start, as it does when looping. It is 24-bit mono, and anything louder than full scale is clipped.

**LIVE** records what you play, as you play it. Press it once to start (it turns red and counts the time),
and press it again to stop and save the recording as one WAV file. It captures the whole output: every project's loop
(whether or not it is running), the notes you play from the buttons, the keyboards and a MIDI keyboard, and
the editor's preview, with Mute and Solo as they are. The metronome and the microphone are not included. It is
24-bit mono, clipped at full scale, and stops by itself after 10 minutes.

Double-click (or double-tap) a slider to put it back to its default value.

## Editor buttons: Reverse, Export, Trim

Under the waveform in a track's editor, three buttons sit side by side:

- **REVERSE** plays the sound backwards (lit while on).
- **EXPORT** saves this one sound as a 24-bit WAV file named after the track, with everything applied
  (trim, reverse, pitch, effects and the envelope's attack and decay).
- **TRIM** cuts the recording down to the part between the start and end handles and throws the rest
  away. The sound does not change, but the cut-off ends cannot be brought back. It is greyed out while
  nothing is cut off. In the base, the hits move with the loop and any that sat outside it are erased.

## Erasing everything, and generated sounds

- **Delete All**: double-click (double-tap) a track's erase button to erase every hit of that track, in
  every pass of a longer scene. Right-clicking the button opens a menu with Delete All too.
- **Generated sounds**: right-click a Rec button for a menu that fills the track with a generated
  sound instead of a recording: Insert Sine, Triangle, Square, Saw or Noise. It lasts 2 seconds (a
  tone is A3, 220 Hz, a whole number of cycles, so it loops without a seam) at half of full scale. It
  replaces the track's sound like a new recording does, hits stay, and trim, pitch and the effects
  work on it as usual. On a phone, which has no right button, long-press Rec for the same menu. The Rec button in a track's editor has the same menu, so a track that already has a sound can be given a generated one too.
  Esc or a click elsewhere closes a menu.
- **Import sample**: the same menu ends with Import sample…, which opens a file dialog and makes the
  chosen audio file the sound of that track, like a new recording (WAV, MP3, M4A, OGG, FLAC… whatever
  the browser can decode; at most 60 seconds; several channels are mixed to mono). Dropping a file on
  the window still adds it as a new track instead.
- **Importing a video** (from the dialog, the phone's photo library or Take Video, or by dropping it)
  takes its sound (AAC audio, which is what phones and most cameras record; a video with no sound cannot
  be read). One still frame of it becomes the track's icon, replacing any picture the track had.
- **Set Icon…**: puts a picture behind a track's circle. The next menu offers Take Photo (the camera app on a
  phone or tablet; on a computer a window with the webcam's picture in a circle, where Space or Take
  Photo shoots and Esc cancels), Photo Library and Choose File. The picture is cut to a centered square and shrunk
  to at most 512 px, and shown dimmed so the buttons stay readable (the circle is still red while
  recording). It is saved in the project file (an `icons/` folder inside the ZIP) and comes back when the
  project is opened. Once a circle has a picture the menu also offers Remove Icon. Like the name, the
  picture belongs to the track in its scene; a duplicated scene starts with the same pictures.

## Audio files

Drop an audio file on the window. With no base yet it becomes the base loop; otherwise each file
becomes a new track named after the file. Files are mixed down to mono and limited to 60 seconds.

## Keys

Keys act on the selected track (the one last touched), except 0 – 9, which name the track to mute.

| Key | Action |
| --- | --- |
| Space | Hit the selected track (base selected: start/stop the loop). In a track editor: play the sound once from the start. In the base editor: see below |
| Delete (hold) | Erase the selected track's hits |
| R | Start / stop recording (in the editor: re-record that track) |
| S / M | Solo / Mute the selected track |
| 0 – 9 | Mute on / off: 0 is the base, 1–9 are the first nine tracks above it, in the order they were added (more tracks have no key) |
| E | Open / close the editor |
| Esc | Go up from the project to the MIX screen (TOP), leaving the editor (closes an open menu first) |
| Z X C V B N M … | Play notes, while the on-screen keyboard is open (see above) |
| − / + | Octave of the on-screen keyboard down / up, while it is open |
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
  - `dsp/generate.ts` — generated sounds (tones, noise), the same way
  - `worklets/` — audio-thread code: sequencer and recorder
  - `AudioEngine.ts` — main-thread facade: the audio context, recording, and the mix
  - `EngineDeck.ts` — one project's sequencer; each loaded project has its own
- `src/app/studio.svelte.ts` — app state and actions; the only place that talks to the engine
- `src/app/keyboard.ts` — key bindings
- `src/app/menu.svelte.ts` — the context menu state
- `src/project/` — the project file: `project.ts` (format), `zip.ts`, `wav.ts`, `files.ts` (save / pick a file)
- `src/ui/` — Svelte components (`Keyboard.svelte` is the on-screen keyboard)
- `src/app.css` — design tokens (colors, sizes)

