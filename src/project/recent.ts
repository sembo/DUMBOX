// The projects saved last, for "open recent" on the first screen. A page cannot go back to a file by its name, so each
// save also keeps a copy here (IndexedDB), and where the browser hands out a handle to the file (desktop Chrome) that
// too: then the file on disk is read, with whatever changed in it since, and the copy is only the fallback.

import type { FileHandle } from './files'

/** How many saves are remembered. */
export const MAX_RECENT = 5

export interface RecentProject {
  /** The file name, which is also the key: saving under the same name replaces the entry. */
  name: string
  savedAt: number
}

interface Entry extends RecentProject {
  copy: Blob
  handle?: FileHandle
}

const DB = 'dumbox'
const STORE = 'recent'

const done = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** Run one transaction on the store and close the database again. */
async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => Promise<T>): Promise<T> {
  const open = indexedDB.open(DB, 1)
  open.onupgradeneeded = () => open.result.createObjectStore(STORE, { keyPath: 'name' })
  const db = await done(open)
  try {
    const transaction = db.transaction(STORE, mode)
    const finished = new Promise<void>((resolve, reject) => {
      transaction.oncomplete = () => resolve()
      transaction.onabort = () => reject(transaction.error)
    })
    const result = await run(transaction.objectStore(STORE))
    await finished
    return result
  } finally {
    db.close()
  }
}

const newestFirst = (entries: Entry[]) => entries.sort((a, b) => b.savedAt - a.savedAt)

/** The remembered projects, newest first. */
export function listRecent(): Promise<RecentProject[]> {
  return withStore('readonly', async (store) => {
    const entries = newestFirst((await done(store.getAll())) as Entry[])
    return entries.map(({ name, savedAt }) => ({ name, savedAt }))
  })
}

/** Remember a project that was just saved, and forget the oldest ones beyond MAX_RECENT. */
export function addRecent(name: string, bytes: Uint8Array, handle?: FileHandle): Promise<void> {
  return withStore('readwrite', async (store) => {
    const entry: Entry = { name, savedAt: Date.now(), copy: new Blob([new Uint8Array(bytes)]), handle }
    await done(store.put(entry))
    const entries = newestFirst((await done(store.getAll())) as Entry[])
    for (const old of entries.slice(MAX_RECENT)) await done(store.delete(old.name))
  })
}

/** The file of a remembered project, or null if it is not remembered. Call soon after a click: it may ask permission. */
export async function readRecent(name: string): Promise<File | null> {
  const entry = await withStore('readonly', async (store) => (await done(store.get(name))) as Entry | undefined)
  if (!entry) return null
  if (entry.handle) {
    try {
      const access = { mode: 'read' } as const
      // A handle kept from an earlier visit has to be allowed again.
      if (entry.handle.queryPermission && (await entry.handle.queryPermission(access)) !== 'granted') {
        await entry.handle.requestPermission?.(access)
      }
      return await entry.handle.getFile()
    } catch {
      // Moved, deleted or not allowed: open the copy.
    }
  }
  return new File([entry.copy], entry.name)
}
