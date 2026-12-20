import { useState } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { hex2 } from '../engine/format'
import { fmFamily, macroName, opMacro, OP_MACRO_PARAMS, type FmFamily } from '../engine/fm'
import { insCategory, OPN_INS_TYPES } from '../engine/insCategory'
import { INS_TYPE_NAMES } from '../engine/insTypes'
import { useSettings } from '../engine/settings'
import type { FmOperator, InstrumentData } from '../engine/types'
import { InsBadge } from './InsBadge'
import { MacroEditor } from './MacroEditor'

const KEYS = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']

function Slider(props: { label: string; value: number; max: number; onChange: (value: number) => void }) {
  if (props.max === 1) {
    return (
      <label className="param is-toggle">
        <span>{props.label}</span>
        <input type="checkbox" checked={props.value !== 0} onChange={(ev) => props.onChange(ev.target.checked ? 1 : 0)} />
      </label>
    )
  }
  return (
    <label className="param">
      <span>{props.label}</span>
      <input
        type="range"
        min={0}
        max={props.max}
        value={Math.min(props.value, props.max)}
        onChange={(ev) => props.onChange(Number(ev.target.value))}
      />
      <output>{props.value}</output>
    </label>
  )
}

/** schematic ADSR shape of an FM operator */
function Envelope({ op, family }: { op: FmOperator; family: FmFamily }) {
  const W = 180
  const H = 56
  const tlMax = family.op.find((p) => p.key === 'tl')?.max ?? 127
  const hasD2r = family.op.some((p) => p.key === 'd2r')
  const peak = 1 - op.tl / tlMax
  const sustain = peak * (1 - op.sl / 15)
  const sustainEnd = hasD2r ? sustain * (1 - op.d2r / 31) : sustain
  const seg = 40
  const a = (1 - op.ar / family.rateMax) * seg
  const d = (1 - op.dr / family.rateMax) * seg
  const r = (1 - op.rr / 15) * seg
  const y = (level: number) => (H - 2 - level * (H - 6)).toFixed(1)
  const x1 = a
  const x2 = x1 + d
  const x3 = x2 + seg
  const x4 = x3 + r
  const points = `0,${y(0)} ${x1.toFixed(1)},${y(peak)} ${x2.toFixed(1)},${y(sustain)} ${x3.toFixed(1)},${y(sustainEnd)} ${x4.toFixed(1)},${y(0)}`
  return (
    <svg className="envelope" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Operator envelope">
      <line x1={x3} y1="0" x2={x3} y2={H} className="env-release" />
      <polygon points={points} className="env-fill" />
      <polyline points={points} className="env-line" />
    </svg>
  )
}

function FmSection({ ins, family }: { ins: InstrumentData; family: FmFamily }) {
  const player = getPlayer()
  const order = family.order(ins)
  return (
    <section className="fm">
      {family.global.length > 0 && (
        <div className="fm-global">
          {family.global.map((p) => (
            <Slider key={p.key} label={p.label} max={p.max} value={ins.fm[p.key]} onChange={(v) => player.setFmParam(p.key, v)} />
          ))}
        </div>
      )}
      <div className="fm-ops">
        {order.map((index, slot) => {
          const op = ins.fm.op[index]
          if (!op) return null
          return (
            <fieldset key={index} className="fm-op">
              <legend>
                <label>
                  <input
                    type="checkbox"
                    checked={op.enable !== 0}
                    onChange={(ev) => player.setOpParam(index, 'enable', ev.target.checked ? 1 : 0)}
                  />
                  OP{slot + 1}
                </label>
              </legend>
              <Envelope op={op} family={family} />
              {family.op.map((p) => (
                <Slider key={p.key} label={p.label} max={p.max} value={op[p.key]} onChange={(v) => player.setOpParam(index, p.key, v)} />
              ))}
            </fieldset>
          )
        })}
      </div>
    </section>
  )
}

function Piano() {
  const player = getPlayer()
  const [octave, setOctave] = useState(4)
  const [held, setHeld] = useState(-1)
  const release = () => {
    setHeld((note) => {
      if (note >= 0) player.noteOff(note)
      return -1
    })
  }
  return (
    <div className="piano">
      <label className="mini-field">
        <span>Octave</span>
        <input type="number" min={0} max={8} value={octave} onChange={(ev) => setOctave(Math.max(0, Math.min(8, Number(ev.target.value) || 0)))} />
      </label>
      <div className="keys" onPointerLeave={release}>
        {Array.from({ length: 24 }, (_, i) => {
          const note = octave * 12 + i
          const name = `${KEYS[i % 12]}${octave + Math.floor(i / 12)}`
          return (
            <button
              key={i}
              type="button"
              className={`${KEYS[i % 12]?.includes('#') ? 'black' : 'white'}${held === note ? ' is-held' : ''}`}
              aria-label={`Play ${name}`}
              title={name}
              onPointerDown={() => {
                release()
                player.noteOn(note)
                setHeld(note)
              }}
              onPointerUp={release}
              onKeyDown={(ev) => {
                if ((ev.key === 'Enter' || ev.key === ' ') && !ev.repeat) {
                  player.noteOn(note)
                  setHeld(note)
                }
              }}
              onKeyUp={(ev) => {
                if (ev.key === 'Enter' || ev.key === ' ') release()
              }}
            />
          )
        })}
      </div>
    </div>
  )
}

export function InstrumentEditor() {
  const player = getPlayer()
  const { ins, selectedIns, song, insEditing } = usePlayerState()
  const { allChips } = useSettings()
  const [tab, setTab] = useState<'params' | 'macros'>('params')
  if (selectedIns < 0 || !insEditing) return null
  if (!ins) {
    return (
      <section className="ins-editor" aria-label="Instrument editor">
        <p className="hint">Loading instrument…</p>
      </section>
    )
  }
  const family = fmFamily(ins.type)
  const activeTab = family ? tab : 'macros'
  const opOrder = family?.order(ins)
  const used = ins.macros.filter((m) => m.len > 0)
  // operator macros are offered for the operators and parameters this kind of FM has
  const unused = ins.macros.filter((m) => {
    if (m.len > 0) return false
    const om = opMacro(m.type)
    if (!om) return true
    const key = OP_MACRO_PARAMS[om.param]?.key
    return family !== undefined && opOrder !== undefined && opOrder.includes(om.op) && family.op.some((p) => p.key === key)
  })
  const general = unused.filter((m) => !opMacro(m.type))
  const isSample = insCategory(ins.type) === 'pcm'
  const samples = song?.sampleList ?? []
  const addMacro = (type: number) => {
    const base = unused.find((m) => m.type === type)
    if (!base) return
    // an operator macro starts flat at the operator's own value, so adding it changes nothing yet
    const om = opMacro(type)
    const key = om ? OP_MACRO_PARAMS[om.param]?.key : null
    const start = om ? (key ? (ins.fm.op[om.op]?.[key] ?? 0) : 0) : type === 0 ? 15 : 0
    player.setMacro({ ...base, len: 8, val: Array<number>(8).fill(start), speed: 1 })
  }

  return (
    <section className="ins-editor" aria-label="Instrument editor">
      <header className="ins-head">
        <code>{hex2(ins.index)}</code>
        <input
          className="ins-name-input"
          aria-label="Instrument name"
          value={ins.name}
          onChange={(ev) => player.setInstrumentName(ev.target.value)}
        />
        <InsBadge type={ins.type} />
        <select
          className="ins-type-select"
          aria-label="Instrument type"
          value={ins.type}
          onChange={(ev) => player.setInstrumentType(Number(ev.target.value))}
        >
          {INS_TYPE_NAMES.map((name, type) =>
            name && (allChips || type === ins.type || OPN_INS_TYPES.includes(type)) ? (
              <option key={type} value={type}>
                {name}
              </option>
            ) : null,
          )}
        </select>
        <div className="tabs" role="tablist">
          {family && (
            <button type="button" role="tab" aria-selected={activeTab === 'params'} onClick={() => setTab('params')}>
              FM / Envelopes
            </button>
          )}
          <button type="button" role="tab" aria-selected={activeTab === 'macros'} onClick={() => setTab('macros')}>
            Macros <span>{used.length}</span>
          </button>
        </div>
        <Piano />
        <button type="button" className="ghost" onClick={() => player.closeInstrumentEditor()} aria-label="Close instrument editor">
          Close
        </button>
      </header>

      <div className="ins-body">
        {activeTab === 'params' && family && <FmSection ins={ins} family={family} />}
        {activeTab === 'macros' && (
          <div className="macros">
            {isSample && (
              <label className="mini-field ins-sample">
                <span>Sample</span>
                <select value={ins.sample >= 0 && ins.sample < samples.length ? ins.sample : -1} onChange={(ev) => player.setInsSample(Number(ev.target.value))}>
                  <option value={-1}>None</option>
                  {samples.map((s, i) => (
                    <option key={i} value={i}>
                      {hex2(i)} {s.name || 'unnamed'}
                    </option>
                  ))}
                </select>
                {samples.length === 0 && <small>Add one in the Samples list (Instruments panel).</small>}
              </label>
            )}
            {!family && !isSample && used.length === 0 && (
              <p className="hint">
                {ins.type === 6
                  ? 'An SSG instrument is made of macros only. Add Volume for its envelope, Waveform to mix tone and noise, Noise frequency for drums.'
                  : `No macros yet. Chip-specific parameters of “${INS_TYPE_NAMES[ins.type] ?? 'this type'}” instruments are not editable here yet; macros are.`}
              </p>
            )}
            {used.map((macro) => (
              <MacroEditor key={macro.type} macro={macro} insType={ins.type} opOrder={opOrder} />
            ))}
            {unused.length > 0 && (
              <label className="mini-field add-macro">
                <span>Add macro</span>
                <select value="" onChange={(ev) => addMacro(Number(ev.target.value))}>
                  <option value="" disabled>
                    Choose…
                  </option>
                  {general.map((m) => (
                    <option key={m.type} value={m.type}>
                      {macroName(m.type, ins.type)}
                    </option>
                  ))}
                  {opOrder?.map((op, slot) => (
                    <optgroup key={op} label={`Operator ${slot + 1}`}>
                      {unused
                        .filter((m) => opMacro(m.type)?.op === op)
                        .map((m) => (
                          <option key={m.type} value={m.type}>
                            {macroName(m.type, ins.type, opOrder)}
                          </option>
                        ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
