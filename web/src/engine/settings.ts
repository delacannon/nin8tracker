import { useSyncExternalStore } from 'react'

export type PanelKey = 'orders' | 'instruments' | 'chip'

export interface Settings {
  /** master volume, 0-1 */
  volume: number
  /** pattern font size in px */
  fontSize: number
  hexRows: boolean
  /** show the end of the previous / start of the next order */
  neighbors: boolean
  meters: boolean
  /** how much audio is rendered ahead of playback */
  aheadMs: number
  /** how much the cover image is darkened behind the pattern, 0-1 */
  coverDim: number
  /** crisp cover: nearest-neighbour, whole-number scale */
  coverPixel: boolean
  coverFit: 'cover' | 'contain'
  /** offer every chip's instrument types, not just the OPN / OPNA ones */
  allChips: boolean
  /** colour the whole palette is re-hued towards, #rrggbb; '' = stock indigo */
  tone: string
  showOrders: boolean
  showInstruments: boolean
  /** 3D chip drawer */
  showChip: boolean
  /** widths the user dragged the side panels to, in px; unset = default */
  panelWidths: Partial<Record<PanelKey, number>>
}

const KEY = 'furnace-web:settings:v2'

export const DEFAULT_SETTINGS: Settings = {
  volume: 0.8,
  fontSize: 16,
  hexRows: false,
  neighbors: true,
  meters: true,
  aheadMs: 200,
  coverDim: 0.6,
  coverPixel: false,
  coverFit: 'cover',
  allChips: false,
  tone: '',
  showOrders: false,
  showInstruments: false,
  showChip: false,
  panelWidths: {},
}

function read(): Settings {
  try {
    const raw = localStorage.getItem(KEY)
    if (raw) return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>), allChips: false }
  } catch {
    // ignore broken or unavailable storage
  }
  return DEFAULT_SETTINGS
}

let current = read()
const listeners = new Set<() => void>()

export function getSettings(): Settings {
  return current
}

export function updateSettings(patch: Partial<Settings>) {
  current = { ...current, ...patch }
  try {
    localStorage.setItem(KEY, JSON.stringify(current))
  } catch {
    // ignore
  }
  for (const l of listeners) l()
}

export function subscribeSettings(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribeSettings, getSettings)
}
