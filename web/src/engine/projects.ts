/**
 * Songs opened or made here, kept in IndexedDB: the start screen lists them, and edits are
 * written a moment after they are made, so a reload or a closed tab does not lose them.
 */
import type { Cover } from './cover'

/** how a project looks: its cover image behind the pattern, and how that is shown */
export interface ProjectLook {
  cover: Cover | null
  coverDim: number
  coverPixel: boolean
  coverFit: 'cover' | 'contain'
}

export interface ProjectMeta {
  id: string
  /** file name */
  name: string
  /** song title, may be empty */
  title: string
  author: string
  /** chips, e.g. "Yamaha YM2608 (OPNA)" */
  chips: string
  instruments: number
  orders: number
  /** last opened or edited, ms since the epoch */
  time: number
  /** edited since it was last saved to a file */
  unsaved: boolean
  /** unset in projects stored before looks were kept */
  look?: ProjectLook
  /** fingerprint of the file it was opened from: the same file opens this project again. unset for new songs. */
  source?: string
}

export interface Project extends ProjectMeta {
  /** the song as .fur */
  data: Uint8Array
}

const DB = 'kiln98'
const STORE = 'projects'
/** older projects are dropped */
const KEEP = 24

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 2)
    req.onupgradeneeded = () => {
      const db = req.result
      const projects = db.createObjectStore(STORE, { keyPath: 'id' })
      // version 1 kept one autosaved song: it becomes the first project
      if (db.objectStoreNames.contains('autosave') && req.transaction) {
        const old = req.transaction.objectStore('autosave').get('current') as IDBRequest<{ name: string; title: string; data: Uint8Array; time: number } | undefined>
        old.onsuccess = () => {
          const rec = old.result
          if (rec?.data instanceof Uint8Array) {
            projects.put({ id: newProjectId(), name: rec.name, title: rec.title, author: '', chips: '', instruments: 0, orders: 0, time: rec.time, unsaved: true, data: rec.data } satisfies Project)
          }
          db.deleteObjectStore('autosave')
        }
      }
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error ?? new Error('IndexedDB is not available'))
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req.result)
      tx.onerror = () => reject(tx.error ?? new Error('storage failed'))
      tx.onabort = () => reject(tx.error ?? new Error('storage aborted'))
    })
  } finally {
    db.close()
  }
}

/** fingerprint of a file's bytes, to tell the same file when it is opened again */
export function fingerprint(data: ArrayBuffer): string {
  const bytes = new Uint8Array(data)
  let a = 0x811c9dc5
  let b = 5381
  for (let i = 0; i < bytes.length; i++) {
    const v = bytes[i] ?? 0
    a = Math.imul(a ^ v, 0x01000193)
    b = (Math.imul(b, 33) + v) | 0
  }
  return `${bytes.length}-${(a >>> 0).toString(16)}-${(b >>> 0).toString(16)}`
}

/**
 * removes cards that show the same song twice: same file fingerprint, same stored bytes, or the
 * same file name with nothing unsaved. the newest of each stays. returns how many were removed.
 */
export async function dedupeProjects(): Promise<number> {
  try {
    const all = (await run<Project[]>('readonly', (store) => store.getAll() as IDBRequest<Project[]>)).sort((a, b) => b.time - a.time)
    const same = (x: Uint8Array, y: Uint8Array) => x.length === y.length && x.every((v, i) => v === y[i])
    const kept: Project[] = []
    let removed = 0
    for (const item of all) {
      const twin = kept.find(
        (k) =>
          (item.source !== undefined && k.source === item.source && !item.unsaved) ||
          (k.name === item.name && !item.unsaved && !k.unsaved) ||
          (k.name === item.name && same(k.data, item.data)),
      )
      if (!twin) {
        kept.push(item)
        continue
      }
      await run('readwrite', (store) => store.delete(item.id))
      removed++
    }
    return removed
  } catch {
    return 0
  }
}

export function newProjectId(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
}

/** newest first, without the song data. empty when storage is not available. */
export async function listProjects(): Promise<ProjectMeta[]> {
  try {
    const all = await run<Project[]>('readonly', (store) => store.getAll() as IDBRequest<Project[]>)
    return all
      .map(({ data: _data, ...meta }) => meta)
      .sort((a, b) => b.time - a.time)
  } catch {
    return []
  }
}

export async function readProject(id: string): Promise<Project | null> {
  try {
    const rec = await run<Project | undefined>('readonly', (store) => store.get(id) as IDBRequest<Project | undefined>)
    return rec && rec.data instanceof Uint8Array && rec.data.length > 0 ? rec : null
  } catch {
    return null
  }
}

/** stores a project and drops the oldest ones past the limit. false when it could not be stored (private mode, quota). */
export async function writeProject(project: Project): Promise<boolean> {
  try {
    await run('readwrite', (store) => store.put(project))
    const old = (await listProjects()).slice(KEEP)
    for (const item of old) await run('readwrite', (store) => store.delete(item.id))
    return true
  } catch {
    return false
  }
}

export async function deleteProject(id: string): Promise<void> {
  try {
    await run('readwrite', (store) => store.delete(id))
  } catch {
    // nothing stored, nothing to delete
  }
}
