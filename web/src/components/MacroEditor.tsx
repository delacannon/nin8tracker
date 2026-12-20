import { useEffect, useRef, type PointerEvent } from 'react'
import { getPlayer } from '../engine/player'
import { MACRO_SPECIAL, macroName, macroRange } from '../engine/fm'
import type { MacroData } from '../engine/types'
import { useSettings } from '../engine/settings'
import { tint } from '../engine/theme'

const HEIGHT = 96

function NumberField(props: {
  label: string
  value: number | ''
  min: number
  max: number
  placeholder?: string
  onChange: (value: number | null) => void
}) {
  return (
    <label className="mini-field">
      <span>{props.label}</span>
      <input
        type="number"
        min={props.min}
        max={props.max}
        value={props.value}
        placeholder={props.placeholder}
        onChange={(ev) => {
          if (ev.target.value === '') {
            props.onChange(null)
            return
          }
          const n = Math.round(Number(ev.target.value))
          if (Number.isFinite(n)) props.onChange(Math.max(props.min, Math.min(props.max, n)))
        }}
      />
    </label>
  )
}

/** one macro (per-tick envelope) of an instrument: draw on the graph to edit the values */
export function MacroEditor({ macro, insType, opOrder }: { macro: MacroData; insType?: number; opOrder?: readonly number[] }) {
  const name = macroName(macro.type, insType, opOrder)
  const player = getPlayer()
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const { tone } = useSettings()
  const drawing = useRef(false)
  const [min, max] = macroRange(macro.type, macro.val)
  const special = macro.val.some((v) => Math.abs(v) >= MACRO_SPECIAL)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const paint = () => {
      const ctx = canvas.getContext('2d')
      if (!ctx) return
      const dpr = window.devicePixelRatio || 1
      const width = canvas.clientWidth
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(HEIGHT * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.fillStyle = tint('#03031a')
      ctx.fillRect(0, 0, width, HEIGHT)
      const step = width / Math.max(1, macro.len)
      const span = Math.max(1, max - min)
      const zeroY = HEIGHT - ((0 - min) / span) * HEIGHT
      for (let i = 0; i < macro.len; i++) {
        const raw = macro.val[i] ?? 0
        const v = Math.max(min, Math.min(max, raw))
        const y = HEIGHT - ((v - min) / span) * HEIGHT
        const released = macro.rel !== 255 && i > macro.rel
        ctx.fillStyle = Math.abs(raw) >= MACRO_SPECIAL ? '#f0424e' : released ? tint('#2c3690') : tint('#6f8fe0')
        const top = Math.min(y, zeroY)
        ctx.fillRect(i * step + 0.5, top, Math.max(1, step - 1), Math.max(2, Math.abs(zeroY - y)))
      }
      ctx.fillStyle = tint('#2c3690')
      ctx.fillRect(0, Math.min(HEIGHT - 1, zeroY), width, 1)
      const marker = (pos: number, color: string) => {
        if (pos === 255 || pos >= macro.len) return
        ctx.fillStyle = color
        ctx.fillRect(pos * step, 0, 2, HEIGHT)
      }
      marker(macro.loop, '#f5a623')
      marker(macro.rel, '#f0424e')
    }
    paint()
    const observer = new ResizeObserver(paint)
    observer.observe(canvas)
    return () => observer.disconnect()
  }, [macro, min, max, tone])

  const edit = (ev: PointerEvent<HTMLCanvasElement>) => {
    if (special || macro.len === 0) return
    const rect = ev.currentTarget.getBoundingClientRect()
    const index = Math.max(0, Math.min(macro.len - 1, Math.floor(((ev.clientX - rect.left) / rect.width) * macro.len)))
    const ratio = 1 - Math.max(0, Math.min(1, (ev.clientY - rect.top) / rect.height))
    const value = Math.round(min + ratio * (max - min))
    if (macro.val[index] === value) return
    const val = macro.val.slice()
    val[index] = value
    player.setMacro({ ...macro, val })
  }

  const resize = (len: number) => {
    const val = macro.val.slice(0, len)
    while (val.length < len) val.push(val[val.length - 1] ?? 0)
    player.setMacro({ ...macro, len, val })
  }

  return (
    <div className="macro">
      <div className="macro-head">
        <strong>{name}</strong>
        <span className="macro-range">
          {min}…{max}
        </span>
        <NumberField label="Len" value={macro.len} min={1} max={255} onChange={(v) => v !== null && resize(v)} />
        <NumberField
          label="Loop"
          value={macro.loop === 255 ? '' : macro.loop}
          min={0}
          max={Math.max(0, macro.len - 1)}
          placeholder="–"
          onChange={(v) => player.setMacro({ ...macro, loop: v ?? 255 })}
        />
        <NumberField
          label="Rel"
          value={macro.rel === 255 ? '' : macro.rel}
          min={0}
          max={Math.max(0, macro.len - 1)}
          placeholder="–"
          onChange={(v) => player.setMacro({ ...macro, rel: v ?? 255 })}
        />
        <NumberField
          label="Speed"
          value={macro.speed}
          min={1}
          max={255}
          onChange={(v) => v !== null && player.setMacro({ ...macro, speed: v })}
        />
        <button type="button" className="ghost" onClick={() => player.setMacro({ ...macro, len: 0, val: [] })}>
          Remove
        </button>
      </div>
      <canvas
        ref={canvasRef}
        className={special ? 'is-locked' : undefined}
        style={{ height: HEIGHT }}
        role="img"
        aria-label={`${name} values: ${macro.val.join(', ')}`}
        onPointerDown={(ev) => {
          drawing.current = true
          ev.currentTarget.setPointerCapture(ev.pointerId)
          edit(ev)
        }}
        onPointerMove={(ev) => {
          if (drawing.current) edit(ev)
        }}
        onPointerUp={() => {
          drawing.current = false
        }}
        onPointerCancel={() => {
          drawing.current = false
        }}
      />
      {special && <p className="hint">Uses special values (e.g. fixed arpeggio); shown read-only.</p>}
    </div>
  )
}
