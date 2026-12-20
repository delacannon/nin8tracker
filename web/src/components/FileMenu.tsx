import { useState } from 'react'
import { usePlayerState } from '../engine/hooks'
import { EXPORT_FORMATS, exportSong, saveFur } from '../engine/download'
import { getPlayer } from '../engine/player'
import { NEW_SONGS } from '../engine/opn'
import type { NewSongChip } from '../engine/types'

export function FileMenu({ onOpen }: { onOpen: () => void }) {
  const { song, dirty, exporting, status } = usePlayerState()
  const [loops, setLoops] = useState(0)
  // read when the menu opens: the selection cannot change while it is open
  const [rows] = useState(() => getPlayer().selectedRows())
  const [onlyRows, setOnlyRows] = useState(false)
  const [error, setError] = useState('')
  // the panel scrolls, so the flyout is placed on the viewport, right of its item
  const [flyout, setFlyout] = useState<{ left: number; top: number } | null>(null)
  const openNew = (ev: { currentTarget: HTMLElement }) => {
    if (status !== 'ready' || busy) return
    const box = ev.currentTarget.getBoundingClientRect()
    setFlyout({ left: Math.min(box.right, window.innerWidth - 260), top: box.top })
  }
  const busy = exporting !== ''
  const startNew = (chip: NewSongChip) => {
    setFlyout(null)
    getPlayer().newSong(chip)
  }

  return (
    <div className="file-menu">
      <div className="has-flyout" onMouseEnter={openNew} onMouseLeave={() => setFlyout(null)}>
        <button
          type="button"
          className={`menu-item${flyout ? ' is-open' : ''}`}
          aria-haspopup="menu"
          aria-expanded={flyout !== null}
          disabled={status !== 'ready' || busy}
          onClick={(ev) => (flyout ? setFlyout(null) : openNew(ev))}
        >
          New song <small>▸</small>
        </button>
        {flyout && (
          <div className="flyout" role="menu" aria-label="Chip of the new song" style={{ left: flyout.left, top: flyout.top }}>
            {NEW_SONGS.map((item) => (
              <button key={item.chip} type="button" role="menuitem" className="chip-pick" data-menu-close onClick={() => startNew(item.chip)}>
                <span className="chip-pick-name">
                  {item.name} <i>{item.family}</i>
                  {item.ext && <i>Ext. CH3</i>}
                </span>
                <span className="chip-pick-voices">
                  {item.voices.map((voice) => (
                    <b key={voice}>{voice}</b>
                  ))}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>
      <button type="button" className="menu-item" data-menu-close disabled={status !== 'ready'} onClick={onOpen}>
        Open… <kbd>Ctrl+O</kbd>
      </button>
      <button type="button" className="menu-item" data-menu-close disabled={status !== 'ready'} onClick={onOpen} title="OPN / OPNA register log, transcribed to a Furnace project">
        Import VGM / S98… <small>OPN / OPNA log → project</small>
      </button>
      <button type="button" className="menu-item" data-menu-close disabled={!song || busy} onClick={() => getPlayer().closeSong()}>
        Recent projects… <small>start screen</small>
      </button>
      <button type="button" className="menu-item" data-menu-close disabled={!song || busy} onClick={() => void saveFur()}>
        Save .fur{dirty ? ' *' : ''} <kbd>Ctrl+S</kbd>
      </button>
      <h3>Export</h3>
      <label className="mini-field">
        <span>Extra loops</span>
        <input
          type="number"
          min={0}
          max={9}
          value={loops}
          onChange={(ev) => setLoops(Math.max(0, Math.min(9, Math.round(Number(ev.target.value)) || 0)))}
        />
      </label>
      <label className={`check-field${rows ? '' : ' is-disabled'}`} title={rows ? undefined : 'Select rows in the pattern first: click a row number, Shift+click another.'}>
        <input type="checkbox" checked={onlyRows && rows !== null} disabled={!rows} onChange={(ev) => setOnlyRows(ev.target.checked)} />
        <span>{rows ? `Only rows ${rows.from}–${rows.to} of order ${rows.order.toString(16).toUpperCase().padStart(2, '0')}` : 'Only selected rows (none selected)'}</span>
      </label>
      {EXPORT_FORMATS.map((item) => (
        <button
          key={item.format}
          type="button"
          className="menu-item"
          disabled={!song || busy}
          title={item.hint}
          onClick={() => {
            setError('')
            void exportSong(item.format, loops, onlyRows && rows ? rows : undefined).then(setError)
          }}
        >
          {item.label}
          <small>{item.hint}</small>
        </button>
      ))}
      {busy && (
        <p className="hint" role="status">
          {exporting}
        </p>
      )}
      {error && (
        <p className="menu-error" role="alert">
          {error}
        </p>
      )}
    </div>
  )
}
