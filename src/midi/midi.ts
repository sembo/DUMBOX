// MIDI keyboards, through the browser's Web MIDI API (Chrome and other Chromium browsers; not Safari or iPhone).

export interface MidiHandlers {
  /** velocity is 1..127. */
  noteOn(note: number, velocity: number): void
  noteOff(note: number): void
  /** The names of the connected inputs, whenever they change. */
  devices(names: string[]): void
}

export function midiSupported(): boolean {
  return typeof navigator !== 'undefined' && typeof navigator.requestMIDIAccess === 'function'
}

/** True once the player has allowed MIDI for this site, so it can connect without asking again. */
export async function midiAllowed(): Promise<boolean> {
  try {
    const status = await navigator.permissions.query({ name: 'midi' as PermissionName })
    return status.state === 'granted'
  } catch {
    return false
  }
}

/**
 * Kept for the life of the page. Chrome stops delivering messages from the inputs once the access object
 * has been garbage collected, so nothing else may be the only thing that refers to it.
 */
let access: MIDIAccess | null = null

/** Ask for MIDI access (the browser asks the player the first time) and listen to every input, now and when plugged in later. */
export async function startMidi(handlers: MidiHandlers): Promise<void> {
  const granted = await navigator.requestMIDIAccess()
  access = granted

  const onMessage = (e: MIDIMessageEvent) => {
    const data = e.data
    if (!data || data.length < 2) return
    const kind = data[0] & 0xf0
    const note = data[1]
    const velocity = data[2] ?? 0
    // A note-on with velocity 0 is a note-off.
    if (kind === 0x90 && velocity > 0) handlers.noteOn(note, velocity)
    else if (kind === 0x80 || kind === 0x90) handlers.noteOff(note)
  }

  const bind = () => {
    const names: string[] = []
    for (const input of granted.inputs.values()) {
      input.onmidimessage = onMessage
      if (input.state === 'connected') names.push(input.name || 'MIDI input')
    }
    handlers.devices(names)
  }
  granted.addEventListener('statechange', bind)
  bind()
}
