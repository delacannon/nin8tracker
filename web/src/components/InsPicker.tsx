import { useState } from 'react'
import { getPlayer } from '../engine/player'
import { INS_TYPE_NAMES } from '../engine/insTypes'
import type { StashedInstrument } from '../engine/types'
import { InsBadge } from './InsBadge'

/** instruments read from another song: tick the ones to add. ones the song already has start unticked. */
export function InsPicker({ name, items }: { name: string; items: StashedInstrument[] }) {
  const player = getPlayer()
  const [picked, setPicked] = useState(() => items.map((item) => !item.dup))
  const count = picked.filter(Boolean).length
  const dups = items.filter((item) => item.dup).length
  const allOn = count === items.length

  return (
    <div className="ins-picker" role="group" aria-label={`Instruments in ${name}`}>
      <p className="ins-picker-head" title={name}>
        From <b>{name}</b>
      </p>
      <p className="hint">
        {items.length} found{dups > 0 ? ` · ${dups} already in this song or repeated` : ''}
      </p>
      <div className="ins-picker-bar">
        <button type="button" onClick={() => setPicked(items.map(() => !allOn))}>
          {allOn ? 'None' : 'All'}
        </button>
        <button type="button" onClick={() => player.takeInstruments([])}>
          Cancel
        </button>
        <button
          type="button"
          className="primary"
          disabled={count === 0}
          onClick={() => player.takeInstruments(picked.flatMap((on, i) => (on ? [i] : [])))}
        >
          Add {count}
        </button>
      </div>
      <ul>
        {items.map((item, i) => (
          <li key={i}>
            <label title={INS_TYPE_NAMES[item.type] ?? `type ${item.type}`}>
              <input
                type="checkbox"
                checked={picked[i] ?? false}
                onChange={(ev) => setPicked(picked.map((on, j) => (j === i ? ev.target.checked : on)))}
              />
              <InsBadge type={item.type} />
              <span className="ins-name">{item.name || 'unnamed'}</span>
              {item.dup && <span className="ins-dup">same</span>}
            </label>
          </li>
        ))}
      </ul>
    </div>
  )
}
