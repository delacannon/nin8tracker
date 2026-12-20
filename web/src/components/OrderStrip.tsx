import { useEffect, useRef } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState, usePosition } from '../engine/hooks'
import { hex2 } from '../engine/format'

export function OrderStrip() {
  const player = getPlayer()
  const { song } = usePlayerState()
  const order = usePosition((p) => p.order)
  const current = useRef<HTMLButtonElement>(null)
  const ordersLen = song?.subsongs[song.curSubSong]?.ordersLen ?? 0

  useEffect(() => {
    current.current?.scrollIntoView({ block: 'nearest', inline: 'center' })
  }, [order])

  if (ordersLen === 0) return null
  return (
    <nav className="orders" aria-label="Orders">
      {Array.from({ length: ordersLen }, (_, i) => (
        <button
          key={i}
          type="button"
          ref={i === order ? current : undefined}
          className={i === order ? 'is-current' : undefined}
          aria-current={i === order ? 'true' : undefined}
          onClick={() => player.seek(i)}
        >
          {hex2(i)}
        </button>
      ))}
    </nav>
  )
}
