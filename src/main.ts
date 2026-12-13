import { mount } from 'svelte'
import './app.css'
import App from './App.svelte'
import { studio } from './app/studio.svelte'

const app = mount(App, {
  target: document.getElementById('app')!,
})

void studio.refreshRecent()

// Offline support for the installed (home screen) app. Skipped in dev so edits always load fresh.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js')
}

// A .dumbox file opened with the installed app (Chrome, file_handlers in the manifest): hand it to the studio.
interface LaunchParams {
  files: { getFile(): Promise<File> }[]
}
const queue = (window as unknown as { launchQueue?: { setConsumer(cb: (p: LaunchParams) => void): void } }).launchQueue
queue?.setConsumer(async (params) => {
  const handle = params.files[0]
  if (handle) studio.receiveLaunchFile(await handle.getFile())
})

export default app
