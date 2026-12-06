// The audio inputs and outputs the browser can see, and the player's choice among them (remembered between visits).

export interface AudioDevice {
  id: string
  label: string
}

export interface AudioDevices {
  inputs: AudioDevice[]
  outputs: AudioDevice[]
  /** False until the player has allowed the microphone once: until then the browser hides the names. */
  named: boolean
}

export async function listAudioDevices(): Promise<AudioDevices> {
  const all = (await navigator.mediaDevices?.enumerateDevices?.()) ?? []
  const pick = (kind: MediaDeviceKind) =>
    all
      .filter((d) => d.kind === kind && d.deviceId !== '')
      // 'default' / 'communications' are Chrome's aliases for the system's choice, which the DEFAULT entry already is.
      .filter((d) => d.deviceId !== 'default' && d.deviceId !== 'communications')
      .map((d, i) => ({ id: d.deviceId, label: d.label || `${kind === 'audioinput' ? 'Input' : 'Output'} ${i + 1}` }))
  return {
    inputs: pick('audioinput'),
    outputs: pick('audiooutput'),
    named: all.some((d) => d.kind === 'audioinput' && d.label !== ''),
  }
}

/** Ask for the microphone once, only to make the browser show the device names; nothing is recorded. */
export async function allowDeviceNames(): Promise<void> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true })
  for (const track of stream.getTracks()) track.stop()
}

export function onDevicesChanged(listener: () => void): void {
  navigator.mediaDevices?.addEventListener?.('devicechange', listener)
}

const KEY = { input: 'dumbox.input', output: 'dumbox.output' }

export function savedDevice(kind: 'input' | 'output'): string | null {
  try {
    return localStorage.getItem(KEY[kind])
  } catch {
    return null
  }
}

export function saveDevice(kind: 'input' | 'output', id: string | null): void {
  try {
    if (id) localStorage.setItem(KEY[kind], id)
    else localStorage.removeItem(KEY[kind])
  } catch {
    // Storage is blocked: the choice just lasts until the page closes.
  }
}
