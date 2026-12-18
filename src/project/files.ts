// Getting a project file out of and into the browser.

/** Phones and tablets: their file picker and download handling differ from a desktop browser. */
export function isTouchDevice(): boolean {
  return /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
}

/** A file on disk the page may come back to (File System Access API: desktop Chrome and Edge). */
export interface FileHandle {
  name: string
  getFile(): Promise<File>
  queryPermission?(access: { mode: 'read' }): Promise<PermissionState>
  requestPermission?(access: { mode: 'read' }): Promise<PermissionState>
}
type SaveHandle = FileHandle & { createWritable(): Promise<{ write(data: Uint8Array): Promise<void>; close(): Promise<void> }> }
type SavePicker = (options: object) => Promise<SaveHandle>

const isCancel = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

/** What kind of file is being saved: shown in the "Save as" dialog and used as the download's type. */
export interface FileKind {
  description: string
  mime: string
  extensions: string[]
}

export const PROJECT_FILE: FileKind = {
  description: 'DUMBOX project',
  mime: 'application/octet-stream',
  extensions: ['.dumbox', '.drumbox'],
}

export const ZIP_FILE: FileKind = { description: 'ZIP archive', mime: 'application/zip', extensions: ['.zip'] }

export const WAV_FILE: FileKind = { description: 'WAV audio', mime: 'audio/wav', extensions: ['.wav'] }
export const MIDI_FILE: FileKind = { description: 'MIDI file', mime: 'audio/midi', extensions: ['.mid'] }

/**
 * Save a file the best way the browser allows. Returns the file name used, or null if the player cancelled.
 * `onHandle` is given the written file where the browser can reach it again.
 */
export async function saveFile(
  bytes: Uint8Array,
  name: string,
  kind: FileKind = PROJECT_FILE,
  onHandle?: (handle: FileHandle) => void,
): Promise<string | null> {
  // Desktop Chrome: a real "Save as" dialog.
  const picker = (window as unknown as { showSaveFilePicker?: SavePicker }).showSaveFilePicker
  if (picker) {
    try {
      const handle = await picker({
        suggestedName: name,
        types: [{ description: kind.description, accept: { [kind.mime]: kind.extensions } }],
      })
      const writable = await handle.createWritable()
      await writable.write(bytes)
      await writable.close()
      onHandle?.(handle)
      return handle.name
    } catch (e) {
      if (isCancel(e)) return null
      // Anything else: fall back to a plain download.
    }
  }

  const file = new File([new Uint8Array(bytes)], name, { type: kind.mime })
  // Phones: the share sheet can save to Files or AirDrop; a plain download is unreliable in a home-screen app.
  if (isTouchDevice() && navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file] })
      return name
    } catch (e) {
      if (isCancel(e)) return null
    }
  }

  const url = URL.createObjectURL(file)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return name
}

/** What the file dialog offers when asked for a sample: audio, and videos (their sound is used). */
export const AUDIO_ACCEPT = 'audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac,.aif,.aiff,video/*,.mov,.mp4,.m4v'

/**
 * Ask for a file: a project file, or with `accept` another kind. Must be called straight from a click or key press.
 * Resolves to null if cancelled.
 */
export async function pickFile(accept?: string, capture?: 'environment' | 'user'): Promise<File | null> {
  return (await ask(false, accept, capture))[0] ?? null
}

/** Ask for one or more project files. Must be called straight from a click or key press. Empty if cancelled. */
export function pickFiles(): Promise<File[]> {
  return ask(true)
}

function ask(multiple: boolean, accept?: string, capture?: 'environment' | 'user'): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = multiple
    input.hidden = true
    // A phone does not know the extension .dumbox, so a filter by it greys the files out; and with no filter at all, an iPhone
    // was seen taking no taps in the picker. Any data file (a generic type) is chosen there instead.
    if (accept) input.accept = accept
    else input.accept = isTouchDevice() ? 'application/octet-stream' : '.dumbox,.drumbox'
    // A phone or tablet goes straight to the camera; a computer ignores this and shows the file dialog.
    if (capture) input.setAttribute('capture', capture)
    const done = (files: File[]) => {
      input.remove()
      resolve(files)
    }
    input.addEventListener('change', () => done([...(input.files ?? [])]))
    input.addEventListener('cancel', () => done([]))
    // Some browsers (Safari) ignore click() on an input that is not in the page.
    document.body.append(input)
    input.click()
  })
}
