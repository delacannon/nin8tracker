import { useEffect, useMemo, useRef, useState } from 'react'
import { usePlayerState } from '../engine/hooks'
import { getPlayer } from '../engine/player'
import { updateSettings } from '../engine/settings'
import type { SongInfo } from '../engine/types'
import { ChannelView, RegBits } from './ChipInspect'
import { useResizable } from './Resizable'

type Chip3D = typeof import('../chip3d/index.ts')
type Mode = 'pkg' | 'die' | 'reg'

const MODES: { mode: Mode; label: string }[] = [
  { mode: 'pkg', label: 'Package' },
  { mode: 'die', label: 'Die' },
  { mode: 'reg', label: 'Registers' },
]

/** colours of the write pulses: the unit the register belongs to, as in the scene */
const WRITE_COLOURS: { label: string; colour: string; opna?: boolean }[] = [
  { label: 'FM', colour: '#6f8fe0' },
  { label: 'SSG', colour: '#b6f032' },
  { label: 'Rhythm', colour: '#f07838', opna: true },
  { label: 'ADPCM', colour: '#c070f0', opna: true },
  { label: 'Timers, bus', colour: '#e6ebff' },
]

/** which of the 11 level slots (FM1-6, SSG A-C, rhythm, ADPCM) each channel of the OPN / OPNA chip feeds */
function levelSlots(song: SongInfo): Int8Array {
  const chip = song.chips.findIndex((c) => /YM2608|YM2203/.test(c.name))
  let fm = 0
  let ssg = 0
  return Int8Array.from(song.channels, (c) => {
    if (c.chip !== chip) return -1
    const name = c.name.toLowerCase()
    if (name.startsWith('fm')) return Math.min(5, fm++)
    if (name.startsWith('square') || name.startsWith('ssg') || name.startsWith('psg')) return 6 + Math.min(2, ssg++)
    if (name.includes('adpcm')) return 10
    return 9
  })
}

/** channels a song's chip can follow: 0–5 FM, 6–8 SSG */
function followChoices(opn: boolean): { value: number; label: string }[] {
  const fm = Array.from({ length: opn ? 3 : 6 }, (_, i) => ({ value: i, label: `FM ${i + 1}` }))
  const more = opn ? [] : [{ value: 9, label: 'Rhythm' }, { value: 10, label: 'ADPCM' }]
  return [{ value: -1, label: 'All' }, ...fm, ...['A', 'B', 'C'].map((name, i) => ({ value: 6 + i, label: `SSG ${name}` })), ...more]
}

/** the YM2608 in 3D, lit by the engine's registers while the song plays */
export function ChipDrawer() {
  const player = getPlayer()
  const { song, playing, muted } = usePlayerState()
  const host = useRef<HTMLDivElement>(null)
  const tip = useRef<HTMLDivElement>(null)
  const [live, setLive] = useState(false)
  const resize = useResizable('chip', 'left', 'chip view')
  const [lib, setLib] = useState<Chip3D | null>(null)
  const [error, setError] = useState('')
  const [mode, setMode] = useState<Mode>('die')
  const [selection, setSelection] = useState({ title: '', text: '' })
  const [write, setWrite] = useState<{ title: string; text: string; reg: number } | null>(null)
  /** the register picked in the scene (bank × 256 + address), -1 when a pin or a block is */
  const [picked, setPicked] = useState(-1)
  const [chosen, setFollow] = useState(-1)
  // a channel played solo in the pattern is the one followed here
  const solo = useMemo(() => {
    if (!song) return -1
    const slots = levelSlots(song)
    const open = song.channels.flatMap((_, c) => (muted[c] ? [] : [c]))
    return open.length === 1 && song.channels.length > 1 ? (slots[open[0] ?? 0] ?? -1) : -1
  }, [song, muted])
  const follow = solo >= 0 ? solo : chosen
  /** the registers as they were a moment ago, for the pictures under the scene */
  const [snap, setSnap] = useState<Uint8Array | null>(null)
  const inspecting = useRef(false)
  const following = useRef(-1)
  useEffect(() => {
    inspecting.current = picked >= 0 || follow >= 0
    following.current = follow
  }, [picked, follow])
  const hasOpn = !!song?.chips.some((c) => /YM2608|YM2203/.test(c.name))
  // the first OPN-family chip decides which chip the model stands for
  const isOpn = song?.chips.find((c) => /YM2608|YM2203/.test(c.name))?.name.includes('YM2203') ?? false

  useEffect(() => {
    let cancelled = false
    let dispose = () => {}
    const fonts = Promise.race([document.fonts.load('26px "DotGothic16"'), new Promise((r) => setTimeout(r, 1500))])
    void Promise.all([import('../chip3d/index.ts'), fonts])
      .then(([mod]) => {
        if (cancelled || !host.current || !tip.current) return
        const scene = mod.init3D(host.current, tip.current)
        const read = () => {
          setMode(mod.st.mode)
          setSelection(mod.describeSelection())
          setPicked(mod.st.card === 'reg' ? mod.st.reg[0] * 256 + mod.st.reg[1] : -1)
        }
        const off = mod.onSelection(read)
        dispose = () => {
          off()
          scene.dispose()
        }
        read()
        setLib(mod)
      })
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })
    return () => {
      cancelled = true
      dispose()
    }
  }, [])

  // registers and levels from the engine
  useEffect(() => {
    if (!lib || !song) return
    lib.setLoaded(true)
    const slots = levelSlots(song)
    const regs = new Uint8Array(512)
    const dirty = new Uint8Array(512)
    const pk = new Float32Array(11)
    let first = true
    let idleTimer = 0
    let wroteAt = 0
    let snapAt = 0
    const feed = () => {
      const pos = player.position
      if (!pos.regs) return
      const n = Math.min(512, pos.regs.length)
      let wrote = -1
      let any = false
      for (let i = 0; i < n; i++) {
        const v = pos.regs[i] ?? 0
        dirty[i] = v !== regs[i] ? 1 : 0
        regs[i] = v
        if (!dirty[i]) continue
        any = true
        if (lib.writeFollows(following.current, i >> 8, i & 255, v)) wrote = i
      }
      // the last write, in words: slow enough to read
      if (wrote >= 0 && !first && performance.now() - wroteAt > 350) {
        const text = lib.describeWrite(wrote >> 8, wrote & 255, regs[wrote] ?? 0)
        if (text) {
          wroteAt = performance.now()
          setWrite({ ...text, reg: wrote })
        }
      }
      if (inspecting.current && (any || first) && performance.now() - snapAt > 50) {
        snapAt = performance.now()
        setSnap(regs.slice())
      }
      pk.fill(0)
      for (let c = 0; c < slots.length; c++) {
        const slot = slots[c] ?? -1
        if (slot < 0) continue
        const level = Math.min(1, ((pos.peaks[c] ?? 0) / 32767) * 2.5)
        if (level > (pk[slot] ?? 0)) pk[slot] = level
      }
      lib.hooks.live({ regs, dirty, full: first, pk, playing: true })
      first = false
      // song or note preview: live while positions keep coming
      setLive(true)
      clearTimeout(idleTimer)
      idleTimer = window.setTimeout(() => setLive(false), 400)
    }
    const off = player.onPosition(feed)
    return () => {
      off()
      clearTimeout(idleTimer)
      setLive(false)
      lib.hooks.live(null)
      lib.setLoaded(false)
    }
  }, [lib, song, player])

  useEffect(() => {
    lib?.hooks.chip(isOpn ? 'opn' : 'opna')
  }, [lib, isOpn])

  useEffect(() => {
    lib?.hooks.follow(follow)
  }, [lib, follow])

  // stopped: keep the registers, drop the glow
  useEffect(() => {
    if (!lib || playing) return
    const regs = player.position.regs
    if (regs) lib.hooks.live({ regs, dirty: new Uint8Array(512), full: true, pk: new Float32Array(11), playing: false })
  }, [lib, playing, player])

  // playing: the registers of a moment ago; stopped: the ones the engine holds
  const shown = (live ? snap : null) ?? player.position.regs ?? null

  return (
    <aside className="dock chip-drawer" aria-label="Chip 3D" style={resize.style}>
      {resize.handle}
      <h2>
        {isOpn ? 'YM2203' : 'YM2608'} · 3D
        <button type="button" className="chip-close" aria-label="Close chip view" onClick={() => updateSettings({ showChip: false })}>
          ×
        </button>
      </h2>
      <div className="chip-bar">
        <div className="tabs" role="group" aria-label="View">
          {MODES.map((m) => (
            <button key={m.mode} type="button" aria-selected={mode === m.mode} disabled={!lib} onClick={() => lib?.setMode(m.mode)}>
              {m.label}
            </button>
          ))}
        </div>
        <label
          className="chip-follow"
          title={solo >= 0 ? 'Following the channel played solo. Unmute the others to choose here.' : 'Follow one channel: only its registers and writes stay lit, and its sound path is drawn below'}
        >
          {solo >= 0 ? 'Solo' : 'Follow'}
          <select value={follow} disabled={!lib || !hasOpn || solo >= 0} onChange={(ev) => setFollow(Number(ev.target.value))}>
            {followChoices(isOpn).map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <span className={`chip-live${live && hasOpn ? ' is-on' : ''}`}>{live && hasOpn ? 'LIVE' : 'IDLE'}</span>
      </div>
      <div className="chip-gl" ref={host}>
        {!lib && !error && <p className="hint">Loading the 3D model…</p>}
        {error && <p className="menu-error">The 3D view could not start: {error}</p>}
        <div className="chip-tip" ref={tip} />
        {lib && mode === 'pkg' && (
          <ul className="chip-legend" aria-label="What the lit pins are">
            <li className="chip-legend-head">Lit pin = in use now</li>
            <li>D0–D7: the bits of the value written</li>
            <li>CS, WR, A0, A1: a register write</li>
            <li>ANALOG OUT: SSG sound</li>
            <li>SH1, SH2, OPO: FM{isOpn ? '' : ', rhythm, ADPCM'} to the DAC</li>
            {!isOpn && <li>Memory pins: ADPCM samples</li>}
          </ul>
        )}
        {lib && mode === 'die' && (
          <ul className="chip-legend" aria-label="What the moving dots are">
            <li className="chip-legend-head">Register write, pin → block</li>
            {WRITE_COLOURS.filter((c) => !isOpn || !c.opna).map((c) => (
              <li key={c.label}>
                <i style={{ background: c.colour }} />
                {c.label}
              </li>
            ))}
            <li className="chip-legend-head">Always running</li>
            <li>
              <i className="is-small" style={{ background: '#f5a623' }} />
              Signal between blocks
            </li>
          </ul>
        )}
      </div>
      {lib && shown && (picked >= 0 || follow >= 0) && (
        <div className="chip-inspect">
          {follow >= 0 && <ChannelView lib={lib} ch={follow} regs={shown} />}
          {picked >= 0 && <RegBits lib={lib} bank={picked >> 8} address={picked & 255} value={shown[picked] ?? 0} />}
        </div>
      )}
      <div className="chip-caption">
        <strong>{selection.title}</strong>
        <span>{selection.text}</span>
        {write && hasOpn && (
          <button
            type="button"
            className="chip-write"
            title="The last register the song wrote, and the way its pulse takes through the die. Click to see its bits."
            onClick={() => lib?.selReg(write.reg >> 8, write.reg & 255)}
          >
            <b>{write.title}</b> {write.text}
          </button>
        )}
        {isOpn && <span className="chip-note">YM2203: rhythm, ADPCM and register bank 1 are off. Package still drawn with 64 pins (real one has 40).</span>}
        {!hasOpn && <span className="chip-note">This song has no OPN / OPNA chip, so nothing lights up.</span>}
      </div>
    </aside>
  )
}
