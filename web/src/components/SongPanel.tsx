import { useState } from 'react'
import { usePlayerState } from '../engine/hooks'
import { getPlayer } from '../engine/player'

/** a field that applies on Enter or when left, so half-typed values never reach the engine */
function Commit(props: { label: string; hint?: string; value: string; numeric?: boolean; onCommit: (value: string) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft)
    setDraft(null)
  }
  return (
    <label className="song-field" title={props.hint}>
      <span>{props.label}</span>
      <input
        value={draft ?? props.value}
        inputMode={props.numeric ? 'decimal' : undefined}
        spellCheck={false}
        onChange={(ev) => setDraft(ev.target.value)}
        onBlur={commit}
        onKeyDown={(ev) => {
          if (ev.key === 'Enter') ev.currentTarget.blur()
        }}
      />
    </label>
  )
}

export function SongPanel() {
  const { song, fileName, warnings } = usePlayerState()
  if (!song) return null
  const player = getPlayer()
  const sub = song.subsongs[song.curSubSong]
  const num = (v: string) => v.trim() !== '' && Number.isFinite(Number(v))
  const bpm = sub ? Number(((sub.hz * 60) / ((sub.speeds.reduce((a, b) => a + b, 0) / sub.speeds.length) * sub.hilightA)).toFixed(1)) : 0
  return (
    <section className="song-panel" aria-label="Song">
      <h2>{song.name || fileName || 'Untitled'}</h2>
      <div className="song-fields">
        <Commit label="Name" value={song.name} onCommit={(v) => player.setSongText('name', v)} />
        <Commit label="Author" value={song.author} onCommit={(v) => player.setSongText('author', v)} />
        {sub && (
          <>
            <Commit label="Rows" hint="Rows per pattern, 1 to 256" numeric value={String(sub.patLen)} onCommit={(v) => num(v) && player.setSongTiming({ patLen: Number(v) })} />
            <Commit
              label="Speed"
              hint="Ticks per row: higher is slower. Several values separated by / make a groove, e.g. 4/5"
              value={sub.speeds.join('/')}
              onCommit={(v) => {
                const speeds = v.split(/[/\s,]+/).filter(Boolean).map(Number)
                if (speeds.length > 0 && speeds.every((n) => Number.isInteger(n) && n >= 1 && n <= 255)) player.setSongTiming({ speeds })
              }}
            />
            <Commit label="Tick Hz" hint="Ticks per second" numeric value={String(Number(sub.hz.toFixed(3)))} onCommit={(v) => num(v) && player.setSongTiming({ hz: Number(v) })} />
            <Commit label="Beat" hint="Rows per beat (row colours)" numeric value={String(sub.hilightA)} onCommit={(v) => num(v) && player.setSongTiming({ hilightA: Number(v) })} />
            <Commit label="Bar" hint="Rows per bar (row colours)" numeric value={String(sub.hilightB)} onCommit={(v) => num(v) && player.setSongTiming({ hilightB: Number(v) })} />
            <p className="hint">
              {bpm} BPM · {sub.speeds.length > 1 ? `groove of ${sub.speeds.length} speeds` : `one row = ${Math.round(((sub.speeds[0] ?? 6) / sub.hz) * 1000)} ms`} · Rows apply to every
              pattern of this subsong
            </p>
            <div className="subsongs">
              <label className="song-field">
                <span>Subsong {song.curSubSong + 1} of {song.subsongs.length}</span>
                <select value={song.curSubSong} onChange={(ev) => player.setSubSong(Number(ev.target.value))}>
                  {song.subsongs.map((item, i) => (
                    <option key={i} value={i}>
                      {i + 1}. {item.name || 'untitled'}
                    </option>
                  ))}
                </select>
              </label>
              <Commit label="Subsong name" value={sub.name} onCommit={(v) => player.setSubSongName(song.curSubSong, v)} />
              <button type="button" title="Add an empty subsong: its own orders, patterns, rows and speed; same instruments" onClick={() => player.addSubSong()}>
                + Subsong
              </button>
              <button
                type="button"
                disabled={song.subsongs.length <= 1}
                title="Remove this subsong and its patterns"
                onClick={() => {
                  if (window.confirm(`Remove subsong ${song.curSubSong + 1} "${sub.name || 'untitled'}" and all its patterns? This cannot be undone.`)) player.removeSubSong(song.curSubSong)
                }}
              >
                Remove
              </button>
            </div>
          </>
        )}
      </div>
      <dl>
        <div>
          <dt>System</dt>
          <dd>{song.systemName || song.chips.map((c) => c.name).join(' + ')}</dd>
        </div>
        <div>
          <dt>Chips</dt>
          <dd>
            <ul>
              {song.chips.map((chip, i) => (
                <li key={i}>
                  {chip.name} <span>{chip.channels}ch</span>
                </li>
              ))}
            </ul>
          </dd>
        </div>
        <div>
          <dt>Assets</dt>
          <dd>
            {song.instruments} ins · {song.wavetables} waves · {song.samples} samples
          </dd>
        </div>
        <div>
          <dt>File</dt>
          <dd className="file-name">{fileName}</dd>
        </div>
      </dl>
      {song.notes && <pre className="notes">{song.notes}</pre>}
      {warnings && <pre className="warnings">{warnings}</pre>}
    </section>
  )
}
