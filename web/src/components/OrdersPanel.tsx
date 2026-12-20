import { memo, useCallback, useEffect, useRef, useState } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState, usePosition } from '../engine/hooks'
import { hex2 } from '../engine/format'
import { openContextMenu } from '../engine/contextMenu'
import type { OrderOp } from '../engine/types'
import { useResizable } from './Resizable'

interface RowProps {
  order: number
  cells: Uint8Array
  current: boolean
  /** channel whose pattern number is being typed, -1 if none in this row */
  editing: number
  /** the last order of the list */
  last: boolean
  onEdit: (order: number, chan: number) => void
}

/** pattern number of one channel at one order, typed as two hex digits. Up / Down step it. */
function PatternField({ order, chan, value, onDone }: { order: number; chan: number; value: number; onDone: () => void }) {
  const [text, setText] = useState(hex2(value))
  const commit = (next: number) => {
    if (Number.isNaN(next)) return
    getPlayer().setOrderPattern(chan, order, next)
  }
  return (
    <input
      className="order-field"
      aria-label={`Pattern of channel ${chan + 1} at order ${hex2(order)}, hex`}
      autoFocus
      value={text}
      maxLength={2}
      spellCheck={false}
      onFocus={(ev) => ev.target.select()}
      onChange={(ev) => {
        const clean = ev.target.value.replace(/[^0-9a-f]/gi, '').toUpperCase()
        setText(clean)
        if (clean) commit(parseInt(clean, 16))
      }}
      onKeyDown={(ev) => {
        if (ev.key === 'Enter' || ev.key === 'Escape') ev.currentTarget.blur()
        else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') {
          ev.preventDefault()
          const next = Math.max(0, Math.min(255, (parseInt(text || '0', 16) || 0) + (ev.key === 'ArrowUp' ? 1 : -1)))
          setText(hex2(next))
          commit(next)
        }
      }}
      onBlur={onDone}
    />
  )
}

const OrderRow = memo(function OrderRow({ order, cells, current, editing, last, onEdit }: RowProps) {
  const ref = useRef<HTMLTableRowElement>(null)
  useEffect(() => {
    if (current) ref.current?.scrollIntoView({ block: 'nearest' })
  }, [current])
  return (
    <tr
      ref={ref}
      className={current ? 'is-current' : undefined}
      onContextMenu={(ev) => {
        const player = getPlayer()
        player.seek(order)
        openContextMenu(
          ev,
          ORDER_OPS.map((item) => ({
            label: ORDER_LABELS[item.op],
            danger: item.op === 'remove',
            disabled: (item.op === 'up' && order === 0) || (item.op === 'down' && last) || (item.op === 'remove' && last && order === 0),
            run: () => player.orderOp(item.op, order),
          })),
          `Order ${hex2(order)}`,
        )
      }}
    >
      <th scope="row">
        <button type="button" aria-current={current ? 'true' : undefined} aria-label={`Go to order ${hex2(order)}`} onClick={() => getPlayer().seek(order)}>
          {hex2(order)}
        </button>
      </th>
      {Array.from(cells, (pattern, ch) => (
        <td key={ch}>
          {editing === ch ? (
            <PatternField order={order} chan={ch} value={pattern} onDone={() => onEdit(-1, -1)} />
          ) : (
            <button type="button" className="order-cell" title="Click to change the pattern number" onClick={() => onEdit(order, ch)}>
              {hex2(pattern)}
            </button>
          )}
        </td>
      ))}
    </tr>
  )
})

const ORDER_LABELS: Record<OrderOp, string> = {
  add: 'New order after',
  repeat: 'Repeat (same patterns)',
  clone: 'Copy (new patterns)',
  up: 'Move up',
  down: 'Move down',
  remove: 'Remove',
}

const ORDER_OPS: { op: OrderOp; label: string; title: string }[] = [
  { op: 'add', label: '+', title: 'New order after this one, with empty patterns' },
  { op: 'repeat', label: 'Rep', title: 'Repeat this order after itself: same patterns, edits show in both' },
  { op: 'clone', label: 'Copy', title: 'Copy this order after itself into new patterns: edits stay separate' },
  { op: 'up', label: '▲', title: 'Move this order up' },
  { op: 'down', label: '▼', title: 'Move this order down' },
  { op: 'remove', label: '×', title: 'Remove this order (its patterns are kept)' },
]

/** order matrix: which pattern every channel plays at each order (the song's arrangement) */
export function OrdersPanel() {
  const { song, orders } = usePlayerState()
  const order = usePosition((p) => p.order)
  const resize = useResizable('orders', 'right', 'orders panel')
  const [edit, setEdit] = useState<{ order: number; chan: number }>({ order: -1, chan: -1 })
  const onEdit = useCallback((o: number, chan: number) => {
    if (o >= 0) getPlayer().seek(o)
    setEdit({ order: o, chan })
  }, [])
  if (!song) return null
  const chans = song.channels.length
  const ordersLen = chans > 0 ? Math.floor(orders.length / chans) : 0

  return (
    <aside className="dock orders-panel" aria-label="Orders" style={resize.style}>
      {resize.handle}
      <h2>
        Orders
        <span className="order-ops">
          {ORDER_OPS.map((item) => (
            <button
              key={item.op}
              type="button"
              title={item.title}
              aria-label={item.title}
              disabled={(item.op === 'remove' && ordersLen <= 1) || (item.op === 'up' && order <= 0) || (item.op === 'down' && order >= ordersLen - 1)}
              onClick={() => getPlayer().orderOp(item.op)}
            >
              {item.label}
            </button>
          ))}
        </span>
      </h2>
      <div className="orders-scroll">
        <table>
          <thead>
            <tr>
              <th scope="col" />
              {song.channels.map((chan, i) => (
                <th key={i} scope="col" title={chan.name}>
                  {chan.shortName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: ordersLen }, (_, o) => (
              <OrderRow
                key={o}
                order={o}
                current={o === order}
                cells={orders.subarray(o * chans, (o + 1) * chans)}
                editing={edit.order === o ? edit.chan : -1}
                last={o === ordersLen - 1}
                onEdit={onEdit}
              />
            ))}
          </tbody>
        </table>
      </div>
    </aside>
  )
}
