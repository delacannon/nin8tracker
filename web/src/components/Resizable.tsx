import { useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { getSettings, updateSettings, useSettings, type PanelKey } from '../engine/settings'

const MIN = 160
const KEY_STEP = 16

const maxWidth = () => Math.max(MIN, Math.round(window.innerWidth * 0.7))
const clamp = (w: number) => Math.round(Math.min(maxWidth(), Math.max(MIN, w)))

/**
 * width of a side panel that the user can drag.
 * `edge` is the side of the panel the handle sits on: the one facing the pattern.
 * returns the style for the panel and the handle to put inside it.
 */
export function useResizable(panel: PanelKey, edge: 'left' | 'right', label: string) {
  const saved = useSettings().panelWidths[panel]
  const [drag, setDrag] = useState<{ startX: number; startW: number; width: number } | null>(null)
  const width = drag?.width ?? saved
  const save = (w: number | undefined) => {
    const next = { ...getSettings().panelWidths }
    if (w === undefined) delete next[panel]
    else next[panel] = w
    updateSettings({ panelWidths: next })
  }

  const onPointerDown = (ev: PointerEvent<HTMLDivElement>) => {
    if (ev.button !== 0) return
    const panelEl = ev.currentTarget.parentElement
    if (!panelEl) return
    ev.preventDefault()
    ev.currentTarget.setPointerCapture(ev.pointerId)
    const startW = panelEl.getBoundingClientRect().width
    setDrag({ startX: ev.clientX, startW, width: clamp(startW) })
  }
  const onPointerMove = (ev: PointerEvent<HTMLDivElement>) => {
    if (!drag) return
    const dx = ev.clientX - drag.startX
    setDrag({ ...drag, width: clamp(drag.startW + (edge === 'right' ? dx : -dx)) })
  }
  const onPointerUp = () => {
    if (!drag) return
    save(drag.width)
    setDrag(null)
  }
  const onKeyDown = (ev: KeyboardEvent<HTMLDivElement>) => {
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return
    const panelEl = ev.currentTarget.parentElement
    if (!panelEl) return
    ev.preventDefault()
    ev.stopPropagation()
    const grow = (ev.key === 'ArrowRight') === (edge === 'right')
    save(clamp((width ?? panelEl.getBoundingClientRect().width) + (grow ? KEY_STEP : -KEY_STEP)))
  }

  const style: CSSProperties | undefined =
    width === undefined ? undefined : { width, flexBasis: width, maxWidth: 'none' }
  const handle = (
    <div
      className={`resizer is-${edge}${drag ? ' is-dragging' : ''}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={`Resize ${label}`}
      aria-valuenow={width}
      aria-valuemin={MIN}
      tabIndex={0}
      title="Drag to resize · double-click to reset"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onDoubleClick={() => save(undefined)}
      onKeyDown={onKeyDown}
    />
  )
  return { style, handle }
}
