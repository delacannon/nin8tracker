import { useRef } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { hex2 } from '../engine/format'
import { openContextMenu } from '../engine/contextMenu'
import { INS_TYPE_NAMES } from '../engine/insTypes'
import { InsBadge } from './InsBadge'
import { InsPicker } from './InsPicker'
import { useResizable } from './Resizable'
import { SampleList } from './SampleList'

export function InstrumentList() {
  const player = getPlayer()
  const { song, selectedIns, insPicker, insEditing } = usePlayerState()
  const fileInput = useRef<HTMLInputElement>(null)
  const resize = useResizable('instruments', 'left', 'instrument list')
  if (!song) return null
  const count = song.instrumentList.length
  const removeIns = (index: number) => {
    const name = song.instrumentList[index]?.name || 'unnamed'
    if (window.confirm(`Delete instrument ${hex2(index)} "${name}"? Notes that use it lose their instrument, and pattern undo history is cleared.`)) player.deleteInstrument(index)
  }
  return (
    <aside className="dock ins-list" aria-label="Instruments" style={resize.style}>
      {resize.handle}
      <h2>
        Instruments <span>{song.instrumentList.length}</span>
        <span className="ins-add">
          <button type="button" title="Add an FM instrument" onClick={() => player.addInstrument(1)}>
            + FM
          </button>
          <button type="button" title="Add an SSG instrument" onClick={() => player.addInstrument(6)}>
            + SSG
          </button>
          <button
            type="button"
            title="Copy the instruments of another song or a VGM / S98 log into this one"
            aria-label="Import instruments from a file"
            className="is-icon"
            onClick={() => fileInput.current?.click()}
          >
            <svg viewBox="0 0 10 10" width="10" height="10" aria-hidden="true" shapeRendering="crispEdges">
              <path d="M4 1h2v3h3v2H6v3H4V6H1V4h3z" fill="currentColor" />
            </svg>
          </button>
          <input
            ref={fileInput}
            type="file"
            hidden
            accept=".fur,.vgm,.vgz,.s98,.dmf"
            onChange={(ev) => {
              const file = ev.target.files?.[0]
              ev.target.value = ''
              if (file) void player.readInstruments(file)
            }}
          />
        </span>
      </h2>
      {!insPicker && selectedIns >= 0 && selectedIns < count && (
        <div className="ins-tools" role="group" aria-label={`Instrument ${hex2(selectedIns)}`}>
          <button type="button" title="Add a copy of this instrument at the end" onClick={() => player.duplicateInstrument(selectedIns)}>
            Copy
          </button>
          <button type="button" title="Move up (patterns follow)" disabled={selectedIns <= 0} onClick={() => player.moveInstrument(selectedIns, -1)}>
            ▲
          </button>
          <button type="button" title="Move down (patterns follow)" disabled={selectedIns >= count - 1} onClick={() => player.moveInstrument(selectedIns, 1)}>
            ▼
          </button>
          <button
            type="button"
            className="is-danger"
            title="Delete this instrument"
            aria-label="Delete this instrument"
            onClick={() => removeIns(selectedIns)}
          >
            <svg viewBox="0 0 12 12" aria-hidden="true" shapeRendering="crispEdges">
              <path d="M4 1h4v1h3v1H1V2h3zM2 4h8v7H2zM4 5v5h1V5zM7 5v5h1V5z" fillRule="evenodd" />
            </svg>
          </button>
        </div>
      )}
      {insPicker ? (
        <InsPicker key={insPicker.name + insPicker.items.length} name={insPicker.name} items={insPicker.items} />
      ) : song.instrumentList.length === 0 ? (
        <p className="hint">This song has no instruments.</p>
      ) : (
        <ul>
          {song.instrumentList.map((ins, i) => (
            <li key={i} className={i === selectedIns ? 'is-current' : undefined}>
              <button
                type="button"
                className={i === selectedIns ? 'ins-pick is-current' : 'ins-pick'}
                aria-pressed={i === selectedIns}
                title={`${INS_TYPE_NAMES[ins.type] ?? `type ${ins.type}`}: click to play it with the keys, double click to edit`}
                onClick={() => player.selectInstrument(i === selectedIns ? -1 : i)}
                onDoubleClick={() => player.editInstrument(i)}
                onContextMenu={(ev) => {
                  if (i !== selectedIns) player.selectInstrument(i)
                  openContextMenu(
                    ev,
                    [
                      { label: 'Edit', run: () => player.editInstrument(i) },
                      { label: 'Copy', run: () => player.duplicateInstrument(i) },
                      { label: 'Move up', disabled: i === 0, run: () => player.moveInstrument(i, -1) },
                      { label: 'Move down', disabled: i === count - 1, run: () => player.moveInstrument(i, 1) },
                      'sep',
                      { label: 'Add FM', run: () => player.addInstrument(1) },
                      { label: 'Add SSG', run: () => player.addInstrument(6) },
                      { label: 'Import from file…', run: () => fileInput.current?.click() },
                      'sep',
                      { label: 'Delete', danger: true, run: () => removeIns(i) },
                    ],
                    `${hex2(i)} ${ins.name || 'unnamed'}`,
                  )
                }}
              >
                <code>{hex2(i)}</code>
                <InsBadge type={ins.type} />
                <span className="ins-name">{ins.name || 'unnamed'}</span>
              </button>
              <button
                type="button"
                className="ins-edit"
                aria-pressed={insEditing && i === selectedIns}
                aria-label={`Edit instrument ${hex2(i)} ${ins.name || 'unnamed'}`}
                title={insEditing && i === selectedIns ? 'Close the editor' : 'Edit this instrument'}
                onClick={() => (insEditing && i === selectedIns ? player.closeInstrumentEditor() : player.editInstrument(i))}
              >
                <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true" shapeRendering="crispEdges">
                  <path d="M8 1h2v1h1v2h-1v1H9V4H8V3H7V2h1zM6 3h1v1h1v1h1v1H8v1H7v1H6v1H5v1H4v1H1V8h1V7h1V6h1V5h1V4h1z" fill="currentColor" />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      )}
      {!insPicker && <SampleList />}
    </aside>
  )
}
