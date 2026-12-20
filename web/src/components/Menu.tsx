import { useEffect, useId, useRef, useState, type ReactNode } from 'react'

interface MenuProps {
  label: string
  align?: 'left' | 'right'
  disabled?: boolean
  children: ReactNode
}

/** navbar dropdown: a button that toggles a floating panel */
export function Menu({ label, align = 'left', disabled, children }: MenuProps) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const id = useId()

  useEffect(() => {
    if (!open) return
    const onPointer = (ev: PointerEvent) => {
      if (!root.current?.contains(ev.target as Node)) setOpen(false)
    }
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="menu" ref={root}>
      <button
        type="button"
        className={`nav-button${open ? ' is-open' : ''}`}
        aria-expanded={open}
        aria-controls={id}
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
      >
        {label}
        <svg viewBox="0 0 10 6" aria-hidden="true">
          <path d="M1 1l4 4 4-4" />
        </svg>
      </button>
      {open && (
        <div
          id={id}
          className={`menu-panel align-${align}`}
          // an item that finishes the job (open, new, save, pick a demo) carries data-menu-close
          onClick={(ev) => {
            if ((ev.target as Element).closest('[data-menu-close]')) setOpen(false)
          }}
        >
          {children}
        </div>
      )}
    </div>
  )
}
