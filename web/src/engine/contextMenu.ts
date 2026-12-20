import { useSyncExternalStore } from 'react'

export interface MenuAction {
  label: string
  /** shortcut or short note, right-aligned */
  hint?: string
  disabled?: boolean
  danger?: boolean
  checked?: boolean
  run: () => void
}

/** related actions on one line: a caption and a button each */
export interface MenuRow {
  caption: string
  row: MenuAction[]
}

/** a menu entry, a line of related ones, or a separator between groups */
export type MenuEntry = MenuAction | MenuRow | 'sep'

export interface ContextMenuState {
  x: number
  y: number
  title?: string
  items: MenuEntry[]
  /** a long list: wider, and it scrolls */
  wide?: boolean
}

let current: ContextMenuState | null = null
const listeners = new Set<() => void>()
const emit = () => {
  for (const l of listeners) l()
}

/** opens the app's own menu at the pointer, in place of the browser's */
export function openContextMenu(
  ev: { clientX: number; clientY: number; preventDefault: () => void; stopPropagation: () => void },
  items: MenuEntry[],
  title?: string,
  wide = false,
) {
  ev.preventDefault()
  ev.stopPropagation()
  current = items.length > 0 ? { x: ev.clientX, y: ev.clientY, title, items, wide } : null
  emit()
}

export function closeContextMenu() {
  if (!current) return
  current = null
  emit()
}

export function useContextMenu(): ContextMenuState | null {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => current,
  )
}

/** fields where the browser's own menu (paste, spelling) is still the useful one */
export function isTextField(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target instanceof HTMLTextAreaElement || target.isContentEditable) return true
  return target instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button', 'file'].includes(target.type)
}
