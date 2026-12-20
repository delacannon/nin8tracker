import { getPlayer } from '../engine/player'
import { usePlayerState, usePosition } from '../engine/hooks'
import { hex2 } from '../engine/format'
import { updateSettings, useSettings } from '../engine/settings'
import { toggleRecording, useRecording } from '../engine/record'
import { ChipsPanel } from './ChipsPanel'
import { DemoBrowser } from './DemoBrowser'
import { FileMenu } from './FileMenu'
import { KeysPanel } from './KeysPanel'
import { APP_NAME, Logo } from './Logo'
import { Menu } from './Menu'
import { SettingsPanel } from './SettingsPanel'
import { SongPanel } from './SongPanel'

function Readouts() {
  const { song } = usePlayerState()
  const order = usePosition((p) => p.order)
  const row = usePosition((p) => p.row)
  const sub = song?.subsongs[song.curSubSong]
  if (!sub) return null
  return (
    <dl className="readouts">
      <div>
        <dt>Ord</dt>
        <dd>
          {hex2(order)}
          <span>/{hex2(sub.ordersLen - 1)}</span>
        </dd>
      </div>
      <div>
        <dt>Row</dt>
        <dd>
          {String(row).padStart(3, '0')}
          <span>/{String(sub.patLen - 1).padStart(3, '0')}</span>
        </dd>
      </div>
    </dl>
  )
}

function EditStatus() {
  const player = getPlayer()
  const { song, editMode, octave, editStep } = usePlayerState()
  if (!song) return null
  const ins = player.currentIns
  return (
    <div className="edit-status">
      <button
        type="button"
        className={`edit-toggle${editMode ? ' is-on' : ''}`}
        aria-pressed={editMode}
        title="Toggle edit mode (Space)"
        onClick={() => player.toggleEdit()}
      >
        {editMode ? 'EDIT' : 'VIEW'}
      </button>
      <label className="mini-field" title="Octave (Numpad * and /)">
        <span>Oct</span>
        <input type="number" min={-5} max={9} value={octave} onChange={(ev) => player.setOctave(Number(ev.target.value) || 0)} />
      </label>
      <label className="mini-field" title="Edit step (Ctrl+Numpad * and /)">
        <span>Step</span>
        <input type="number" min={0} max={64} value={editStep} onChange={(ev) => player.setEditStep(Number(ev.target.value) || 0)} />
      </label>
      <span className="cur-ins" title="Current instrument (Shift+Numpad * and /)">
        Ins <b>{ins < 0 ? '--' : hex2(ins)}</b>
      </span>
    </div>
  )
}

export function TopBar({ onOpen }: { onOpen: () => void }) {
  const player = getPlayer()
  const state = usePlayerState()
  const settings = useSettings()
  const { song, playing } = state
  const ready = state.status === 'ready'
  const rec = useRecording()

  return (
    <header className="topbar">
      <h1>
        <button type="button" className="home-link" title={`${APP_NAME} — back to the start screen and your recent projects`} aria-label="Home: recent projects" onClick={() => player.closeSong()}>
          <Logo height={34} />
        </button>
      </h1>

      <nav className="nav" aria-label="Main">
        <Menu label="File" disabled={!ready}>
          <FileMenu onOpen={onOpen} />
        </Menu>
        {import.meta.env.DEV && (
          <Menu label="Demos" disabled={!ready}>
            <DemoBrowser />
          </Menu>
        )}
        <Menu label="Song" disabled={!song}>
          <SongPanel />
        </Menu>
        <Menu label="Chips" disabled={!song}>
          <ChipsPanel />
        </Menu>
        <button
          type="button"
          className="nav-button"
          aria-pressed={settings.showOrders}
          disabled={!song}
          onClick={() => updateSettings({ showOrders: !settings.showOrders })}
        >
          Orders
        </button>
        <button
          type="button"
          className="nav-button"
          aria-pressed={settings.showInstruments}
          disabled={!song}
          onClick={() => updateSettings({ showInstruments: !settings.showInstruments })}
        >
          Instruments
        </button>
        <button
          type="button"
          className="nav-button"
          aria-pressed={settings.showChip}
          disabled={!song}
          title="YM2608 in 3D, lit by the registers as the song plays"
          onClick={() => updateSettings({ showChip: !settings.showChip })}
        >
          Chip 3D
        </button>
      </nav>

      {song && (
        <div className="transport">
          <button
            type="button"
            className={`play-button${playing ? ' is-playing' : ''}`}
            onClick={() => player.toggle()}
            aria-label={playing ? 'Stop' : 'Play'}
            title={playing ? 'Stop (Enter)' : 'Play (Enter)'}
          >
            {playing ? (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <rect x="3" y="3" width="10" height="10" />
              </svg>
            ) : (
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M4 2v12l10-6z" />
              </svg>
            )}
          </button>
          <button
            type="button"
            className={`loop-button${state.loop ? ' is-on' : ''}`}
            aria-pressed={state.loop !== null}
            title={
              state.loop
                ? `Looping ${state.loop.whole ? 'the pattern' : `rows ${state.loop.from}–${state.loop.to} of order ${hex2(state.loop.order)}`}. Click to turn off.`
                : 'Loop the current pattern. To loop rows: select them, right-click, Loop selected rows.'
            }
            onClick={() => player.setLoop(state.loop ? 'off' : 'pattern')}
          >
            {state.loop && !state.loop.whole ? `Loop ${state.loop.from}–${state.loop.to}` : 'Loop'}
          </button>
          <button
            type="button"
            className={`loop-button rec-button${rec.recording ? ' is-on' : ''}`}
            aria-pressed={rec.recording}
            title={
              rec.error ||
              (rec.saving
                ? 'Encoding the video…'
                : rec.recording
                  ? `Recording, pass ${rec.pass} of 2. Click to stop and save now (F2).`
                  : `${rec.saved ? `Saved ${rec.saved}. ` : ''}Record the screen with the song to a WebM video (F2): the song starts from the top and the recording stops after it has played twice.`)
            }
            disabled={rec.saving}
            onClick={() => toggleRecording()}
          >
            <i aria-hidden="true" />
            {rec.saving ? 'Saving…' : rec.recording ? `Rec ${rec.pass}/2` : rec.error ? 'Rec !' : 'Rec'}
          </button>
          <Readouts />
          {song.subsongs.length > 1 && (
            <select
              className="subsong"
              aria-label="Subsong"
              value={song.curSubSong}
              onChange={(e) => player.setSubSong(Number(e.target.value))}
            >
              {song.subsongs.map((s, i) => (
                <option key={i} value={i}>
                  {i + 1}. {s.name || 'untitled'}
                </option>
              ))}
            </select>
          )}
          <EditStatus />
        </div>
      )}

      <div className="spacer" />

      <nav className="nav" aria-label="Tools">
        <Menu label="Keys" align="right">
          <KeysPanel />
        </Menu>
        <Menu label="Settings" align="right">
          <SettingsPanel />
          <p className="about">
            <a href="https://github.com/delacannon/nin8tracker" target="_blank" rel="noreferrer">
              {APP_NAME}
            </a>{' '}
            v{__APP_VERSION__} · engine {state.version || '…'} ·{' '}
            <a href="https://github.com/tildearrow/furnace" target="_blank" rel="noreferrer">
              Furnace
            </a>{' '}
            (GPL-2.0-or-later) compiled to WebAssembly. Unofficial; not affiliated with tildearrow.
          </p>
        </Menu>
      </nav>
    </header>
  )
}
