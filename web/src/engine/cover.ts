import { useSyncExternalStore } from 'react'
import { updateSettings } from './settings'

const KEY = 'furnace-web:cover:v2'
const MAX_SIDE = 1920
/** files up to this size are kept byte-for-byte (lossless, good for pixel art) */
const KEEP_ORIGINAL_BYTES = 1_500_000

export interface Cover {
  url: string
  width: number
  height: number
}

function read(): Cover | null {
  try {
    const raw = localStorage.getItem(KEY)
    return raw ? (JSON.parse(raw) as Cover) : null
  } catch {
    return null
  }
}

let cover = read()
const listeners = new Set<() => void>()

function set(value: Cover | null) {
  cover = value
  for (const l of listeners) l()
}

/** cover image shown behind the pattern view */
export function getCover(): Cover | null {
  return cover
}

export function subscribeCover(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useCover(): Cover | null {
  return useSyncExternalStore(subscribeCover, getCover)
}

/** shows a cover that was stored with a project (null = none) and remembers it as the current one */
export function applyCover(value: Cover | null) {
  try {
    if (value) localStorage.setItem(KEY, JSON.stringify(value))
    else localStorage.removeItem(KEY)
  } catch {
    // shown anyway; it is in the project
  }
  set(value)
}

export function clearCover() {
  try {
    localStorage.removeItem(KEY)
  } catch {
    // ignore
  }
  set(null)
}

function readAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result))
    reader.onerror = () => reject(new Error('read failed'))
    reader.readAsDataURL(file)
  })
}

/**
 * uses an image file as cover; it stays in this browser only.
 * small files are stored untouched so pixel art stays exact; big photos are scaled down.
 * returns an error message, or '' on success.
 */
export async function setCoverFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) return 'not an image file'
  let bitmap: ImageBitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    return 'could not read this image'
  }
  let next: Cover
  try {
    if (file.size <= KEEP_ORIGINAL_BYTES) {
      next = { url: await readAsDataUrl(file), width: bitmap.width, height: bitmap.height }
    } else {
      const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height))
      const canvas = document.createElement('canvas')
      canvas.width = Math.max(1, Math.round(bitmap.width * scale))
      canvas.height = Math.max(1, Math.round(bitmap.height * scale))
      const ctx = canvas.getContext('2d')
      if (!ctx) return 'could not process this image'
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
      next = { url: canvas.toDataURL('image/jpeg', 0.85), width: canvas.width, height: canvas.height }
    }
  } catch {
    return 'could not read this image'
  } finally {
    bitmap.close()
  }
  set(next)
  // low-resolution art (PC-98 screenshots, sprites...) looks right with crisp whole-number scaling
  updateSettings({ coverPixel: next.width <= 800 && next.height <= 600 })
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    return 'image shown, but too large to remember after reload'
  }
  return ''
}

/**
 * CSS background-size for the cover inside a box.
 * crisp: whole-number scale in device pixels, so every source pixel is the same size.
 */
export function coverSize(image: Cover, boxW: number, boxH: number, fit: 'cover' | 'contain', crisp: boolean): string {
  if (!crisp) return fit
  const dpr = window.devicePixelRatio || 1
  const sx = (boxW * dpr) / image.width
  const sy = (boxH * dpr) / image.height
  const scale = fit === 'cover' ? Math.ceil(Math.max(sx, sy) - 0.001) : Math.floor(Math.min(sx, sy) + 0.001)
  const k = Math.max(1, scale)
  return `${(image.width * k) / dpr}px ${(image.height * k) / dpr}px`
}

// dev server only: the cover on the console, for the video script (`pnpm video --cover`)
if (import.meta.env.DEV) (window as unknown as { kilnCover?: unknown }).kilnCover = { setCoverFile, updateSettings }
