import { useState } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { flagBool, flagInt, opnChip, parseFlags, serializeFlags, type OpnChipSpec } from '../engine/opn'
import { useSettings } from '../engine/settings'
import type { ChipInfo } from '../engine/types'

/** slider that only commits when released: applying chip flags restarts the chip */
function CommitRange(props: { label: string; value: number; max: number; onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState<number | null>(null)
  const value = draft ?? props.value
  const commit = () => {
    if (draft !== null && draft !== props.value) props.onCommit(draft)
    setDraft(null)
  }
  return (
    <label className="field">
      <span>{props.label}</span>
      <input
        type="range"
        min={0}
        max={props.max}
        value={value}
        onChange={(ev) => setDraft(Number(ev.target.value))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
      />
      <output>{value}</output>
    </label>
  )
}

function OpnControls({ chip, index, spec }: { chip: ChipInfo; index: number; spec: OpnChipSpec }) {
  const player = getPlayer()
  const flags = parseFlags(chip.flags)
  const setFlags = (patch: Record<string, number | boolean>) => {
    const next = parseFlags(chip.flags)
    for (const [key, value] of Object.entries(patch)) next.set(key, String(value))
    player.setChipFlags(index, serializeFlags(next).trim())
  }
  const setFlag = (key: string, value: number | boolean) => setFlags({ [key]: value })
  const memROM = flagBool(flags, 'memROM', false)
  const memParallel = flagBool(flags, 'memParallel', true)
  const memory = memROM ? 'rom' : memParallel ? 'parallel' : 'serial'
  const customClock = flagInt(flags, 'customClock', 0)
  return (
    <>
      <label className="field is-select">
        <span>Clock</span>
        <select value={flagInt(flags, 'clockSel', 0)} onChange={(ev) => setFlag('clockSel', Number(ev.target.value))}>
          {spec.clocks.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field is-select">
        <span>Prescaler</span>
        <select value={flagInt(flags, 'prescale', 0)} onChange={(ev) => setFlag('prescale', Number(ev.target.value))}>
          {spec.prescales.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
      </label>
      <CommitRange label="SSG volume" max={256} value={flagInt(flags, 'ssgVol', 128)} onCommit={(v) => setFlag('ssgVol', v)} />
      <CommitRange label={spec.fmLabel} max={256} value={flagInt(flags, 'fmVol', 256)} onCommit={(v) => setFlag('fmVol', v)} />
      {spec.hasMemory && (
        <label className="field is-select">
          <span>ADPCM memory</span>
          <select
            value={memory}
            onChange={(ev) =>
              setFlags({ memROM: ev.target.value === 'rom', memParallel: ev.target.value === 'parallel' })
            }
          >
            <option value="parallel">Parallel RAM (8-bit)</option>
            <option value="serial">Serial RAM (1-bit)</option>
            <option value="rom">ROM</option>
          </select>
        </label>
      )}
      <label className="field is-select">
        <span>Custom clock</span>
        <input
          type="number"
          min={0}
          max={16000000}
          step={1000}
          defaultValue={customClock}
          key={customClock}
          title="Hz. 0 = use the clock selected above"
          onBlur={(ev) => {
            const value = Math.max(0, Math.round(Number(ev.target.value) || 0))
            if (value !== customClock) setFlag('customClock', value)
          }}
        />
      </label>
      <label className="check">
        <input type="checkbox" checked={flagBool(flags, 'noExtMacros', false)} onChange={(ev) => setFlag('noExtMacros', ev.target.checked)} />
        Disable ExtCh FM macros (compat.)
      </label>
      <label className="check">
        <input type="checkbox" checked={flagBool(flags, 'fbAllOps', false)} onChange={(ev) => setFlag('fbAllOps', ev.target.checked)} />
        ExtCh op 2-4 ins change affects FB (compat.)
      </label>
    </>
  )
}

function RawFlags({ chip, index }: { chip: ChipInfo; index: number }) {
  const player = getPlayer()
  const [flags, setFlags] = useState(chip.flags)
  const [saved, setSaved] = useState(chip.flags)
  // the engine normalised the flags (or they changed elsewhere): adopt them
  if (chip.flags !== saved) {
    setSaved(chip.flags)
    setFlags(chip.flags)
  }
  const changed = flags.trim() !== chip.flags.trim()
  return (
    <>
      <label className="flags">
        <span>Flags (key=value per line)</span>
        <textarea
          rows={Math.max(2, Math.min(8, flags.split('\n').length))}
          spellCheck={false}
          value={flags}
          placeholder="defaults"
          onChange={(ev) => setFlags(ev.target.value)}
        />
      </label>
      <div className="chip-actions">
        <button type="button" className="ghost" disabled={!changed} onClick={() => player.setChipFlags(index, flags.trim())}>
          Apply
        </button>
        <button type="button" className="ghost" disabled={!changed} onClick={() => setFlags(chip.flags)}>
          Revert
        </button>
      </div>
    </>
  )
}

function ChipCard({ chip, index }: { chip: ChipInfo; index: number }) {
  const player = getPlayer()
  const spec = opnChip(chip.name)
  return (
    <fieldset className="chip-card">
      <legend>
        {index + 1}. {chip.name} <span>{chip.channels}ch</span>
      </legend>
      <label className="field">
        <span>Volume</span>
        <input
          type="range"
          min={-2}
          max={2}
          step={0.01}
          value={chip.vol}
          onChange={(ev) => player.setChipMix(index, { vol: Number(ev.target.value) })}
        />
        <output>{chip.vol.toFixed(2)}</output>
      </label>
      <label className="field">
        <span>Panning</span>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={chip.pan}
          onChange={(ev) => player.setChipMix(index, { pan: Number(ev.target.value) })}
        />
        <output>{chip.pan === 0 ? 'C' : `${chip.pan < 0 ? 'L' : 'R'}${Math.round(Math.abs(chip.pan) * 100)}`}</output>
      </label>
      <label className="field">
        <span>Front/Rear</span>
        <input
          type="range"
          min={-1}
          max={1}
          step={0.01}
          value={chip.panFR}
          onChange={(ev) => player.setChipMix(index, { panFR: Number(ev.target.value) })}
        />
        <output>{chip.panFR.toFixed(2)}</output>
      </label>
      {spec ? (
        <>
          <OpnControls chip={chip} index={index} spec={spec} />
          <details className="raw-flags">
            <summary>Raw flags</summary>
            <RawFlags chip={chip} index={index} />
          </details>
        </>
      ) : (
        <RawFlags chip={chip} index={index} />
      )}
    </fieldset>
  )
}

/** per-chip mixing and configuration. OPN / OPNA get proper controls, other chips raw flags. */
export function ChipsPanel() {
  const { song } = usePlayerState()
  const { allChips } = useSettings()
  if (!song) return null
  const others = song.chips.filter((chip) => !opnChip(chip.name)).length
  return (
    <div className="chips">
      {song.chips.map((chip, i) => (allChips || opnChip(chip.name) ? <ChipCard key={i} chip={chip} index={i} /> : null))}
      {!allChips && others > 0 && (
        <p className="hint">
          {others} other chip{others > 1 ? 's' : ''} in this song (not OPN / OPNA): still playing, hidden here.
        </p>
      )}
      <p className="hint">Changing clock, prescaler or chip volumes restarts the chip.</p>
    </div>
  )
}
