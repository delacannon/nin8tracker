import { useEffect, useRef, useState, type DragEvent } from 'react'
import { getPlayer } from './engine/player'
import { isTextField } from './engine/contextMenu'
import { ContextMenu } from './components/ContextMenu'
import { usePlayerState } from './engine/hooks'
import { saveFur } from './engine/download'
import { installKeys } from './engine/keys'
import { useSettings } from './engine/settings'
import { InstrumentEditor } from './components/InstrumentEditor'
import { InstrumentList } from './components/InstrumentList'
import { OrderStrip } from './components/OrderStrip'
import { OrdersPanel } from './components/OrdersPanel'
import { PatternView } from './components/PatternView'
import { CellInfo } from './components/CellInfo'
import { StartScreen } from './components/StartScreen'
import { ChipDrawer } from './components/ChipDrawer'
import { TopBar } from './components/TopBar'

const ACCEPT = '.vgm,.vgz,.s98,.fur,.dmf,.mod,.s3m,.xm,.it,.ftm,.0cc,.dnm,.eft,.fc13,.fc14,.fc,.smod,.fub,.tfe'

function App() {
  const player = getPlayer()
  const state = usePlayerState()
  const settings = useSettings()
  const fileInput = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const dragTimer = useRef(0)

  // the drop overlay never stays: Escape, a click or leaving the window close it
  useEffect(() => {
    if (!dragging) return
    const close = () => setDragging(false)
    const onKey = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') close()
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('pointerdown', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('pointerdown', close)
      window.removeEventListener('blur', close)
    }
  }, [dragging])

  useEffect(
    () =>
      installKeys(player, {
        open: () => fileInput.current?.click(),
        save: () => void saveFur(),
      }),
    [player],
  )

  // edits are stored in the browser a moment after they are made: closing the tab inside that moment asks first
  useEffect(() => {
    const onUnload = (ev: BeforeUnloadEvent) => {
      if (!player.hasUnstoredEdits) return
      void player.flushAutosave()
      ev.preventDefault()
    }
    const onHide = () => {
      if (document.visibilityState === 'hidden') void player.flushAutosave()
    }
    window.addEventListener('beforeunload', onUnload)
    document.addEventListener('visibilitychange', onHide)
    return () => {
      window.removeEventListener('beforeunload', onUnload)
      document.removeEventListener('visibilitychange', onHide)
    }
  }, [player])

  /** opens a file as the song; the one open stays in the recent projects */
  const openFile = (file: File | undefined) => {
    if (file) void player.loadFile(file)
  }

  const onDrop = (ev: DragEvent) => {
    ev.preventDefault()
    clearTimeout(dragTimer.current)
    setDragging(false)
    openFile(ev.dataTransfer.files[0])
  }

  const openPicker = () => fileInput.current?.click()

  return (
    <div
      className={`app${dragging ? ' is-dragging' : ''}`}
      onDragOver={(ev) => {
        // only a file from outside the page; dragging text or a panel edge is not a drop
        if (!ev.dataTransfer.types.includes('Files')) return
        ev.preventDefault()
        setDragging(true)
        // dragover repeats while the file is over the page: when it stops, the drag left or ended
        clearTimeout(dragTimer.current)
        dragTimer.current = window.setTimeout(() => setDragging(false), 300)
      }}
      onDrop={onDrop}
      // the app has its own menus; the browser's stays only in text fields
      onContextMenu={(ev) => {
        if (!isTextField(ev.target)) ev.preventDefault()
      }}
    >
      <ContextMenu />
      <TopBar onOpen={openPicker} />
      <input
        ref={fileInput}
        type="file"
        accept={ACCEPT}
        hidden
        onChange={(ev) => {
          openFile(ev.target.files?.[0])
          ev.target.value = ''
        }}
      />

      {state.status === 'error' && (
        <p className="banner error" role="alert">
          Engine error: {state.error}
        </p>
      )}
      {state.loadError && (
        <p className="banner error" role="alert">
          {/^(no instruments|could not)/.test(state.loadError) ? state.loadError : `Could not load song: ${state.loadError}`}
        </p>
      )}

      {state.song ? (
        <div className="workspace">
          <div className="work-row">
            {settings.showOrders && <OrdersPanel />}
            <main className="main">
              <OrderStrip />
              <PatternView />
            </main>
            {settings.showInstruments && <InstrumentList />}
            {settings.showChip && <ChipDrawer />}
          </div>
          {settings.showInstruments && <InstrumentEditor />}
          <footer className="statusbar">
            <span className={`status-state${state.playing ? ' is-playing' : ''}`}>{state.playing ? 'PLAYING.' : 'STOPPED.'}</span>
            <strong>
              {state.song.name || state.fileName || 'Untitled'}
              {state.dirty ? ' *' : ''}
            </strong>
            {state.song.author && <span>{state.song.author}</span>}
            <span>{state.song.systemName || state.song.chips.map((c) => c.name).join(' + ')}</span>
            <span>
              SPD {state.song.subsongs[state.song.curSubSong]?.speeds.join('/')} ·{' '}
              {Number((state.song.subsongs[state.song.curSubSong]?.hz ?? 0).toFixed(2))} Hz
            </span>
            <CellInfo />
            <span className="status-keys">
              <kbd>Enter</kbd> play <kbd>Spc</kbd> edit <kbd>F5</kbd> start
            </span>
          </footer>
        </div>
      ) : (
        <StartScreen onOpen={openPicker} />
      )}
    </div>
  )
}

export default App
