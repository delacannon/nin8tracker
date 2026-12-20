import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { closeContextMenu, useContextMenu } from '../engine/contextMenu'

/** the app's right-click menu: one instance, placed at the pointer and kept inside the window */
export function ContextMenu() {
  const menu = useContextMenu()
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)

  useLayoutEffect(() => {
    const el = ref.current
    if (!menu || !el) return
    const box = el.getBoundingClientRect()
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the menu has to be measured before it can be placed
    setPos({
      left: Math.max(4, Math.min(menu.x, window.innerWidth - box.width - 4)),
      top: Math.max(4, Math.min(menu.y, window.innerHeight - box.height - 4)),
    })
    el.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true })
  }, [menu])

  useEffect(() => {
    if (!menu) return
    const onPointer = (ev: PointerEvent) => {
      if (!ref.current?.contains(ev.target as Node)) closeContextMenu()
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.stopPropagation()
        closeContextMenu()
        return
      }
      if (ev.key !== 'ArrowDown' && ev.key !== 'ArrowUp') return
      ev.preventDefault()
      ev.stopPropagation()
      const buttons = [...(ref.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)') ?? [])]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      buttons[(at + (ev.key === 'ArrowDown' ? 1 : buttons.length - 1)) % buttons.length]?.focus()
    }
    window.addEventListener('pointerdown', onPointer, true)
    window.addEventListener('keydown', onKey, true)
    window.addEventListener('blur', closeContextMenu)
    window.addEventListener('resize', closeContextMenu)
    // a long list scrolls under the wheel; anywhere else the wheel moves what the menu was for
    const onWheel = (ev: WheelEvent) => {
      if (!ref.current?.contains(ev.target as Node)) closeContextMenu()
    }
    window.addEventListener('wheel', onWheel, { passive: true })
    return () => {
      window.removeEventListener('pointerdown', onPointer, true)
      window.removeEventListener('keydown', onKey, true)
      window.removeEventListener('blur', closeContextMenu)
      window.removeEventListener('resize', closeContextMenu)
      window.removeEventListener('wheel', onWheel)
    }
  }, [menu])

  if (!menu) return null
  return (
    <div
      ref={ref}
      className={menu.wide ? 'ctx-menu is-wide' : 'ctx-menu'}
      role="menu"
      aria-label={menu.title ?? 'Actions'}
      style={{ left: pos?.left ?? menu.x, top: pos?.top ?? menu.y, visibility: pos ? 'visible' : 'hidden' }}
      onContextMenu={(ev) => ev.preventDefault()}
    >
      {menu.title && <p className="ctx-title">{menu.title}</p>}
      {menu.items.map((item, i) =>
        item === 'sep' ? (
          <hr key={i} />
        ) : 'row' in item ? (
          <div key={i} className="ctx-row" role="group" aria-label={item.caption}>
            <span className="ctx-label">{item.caption}</span>
            <span className="ctx-cells">
              {item.row.map((action) => (
                <button
                  key={action.label}
                  type="button"
                  role="menuitem"
                  aria-label={`${item.caption}: ${action.hint ?? action.label}`}
                  title={action.hint}
                  className={action.checked ? 'is-on' : undefined}
                  disabled={action.disabled}
                  onClick={() => {
                    closeContextMenu()
                    action.run()
                  }}
                >
                  {action.label}
                </button>
              ))}
            </span>
          </div>
        ) : (
          <button
            key={i}
            type="button"
            role={item.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={item.checked}
            className={item.danger ? 'is-danger' : undefined}
            disabled={item.disabled}
            onClick={() => {
              closeContextMenu()
              item.run()
            }}
          >
            <span className="ctx-check" aria-hidden="true">
              {item.checked ? '■' : ''}
            </span>
            <span className="ctx-label">{item.label}</span>
            {item.hint && <kbd>{item.hint}</kbd>}
          </button>
        )
      )}
    </div>
  )
}
