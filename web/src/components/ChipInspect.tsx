/** what the chip's registers say, in pictures: one register bit by bit, and one channel as the chip sees it */
type Chip3D = typeof import('../chip3d/index.ts')

const NOTES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B']
/** sample rate of the FM unit on a PC-98: 7.9872 MHz / 144 */
const FM_RATE = 7987200 / 144
/** SSG tone: 124800 / period Hz on a PC-98 */
const SSG_RATE = 124800
/** register offset of slots S1–S4: the chip stores them as S1, S3, S2, S4 */
const SLOT_OFFSET = [0, 8, 4, 12]

const hex = (value: number) => `$${value.toString(16).toUpperCase().padStart(2, '0')}`

function pitch(hz: number): string {
  if (!(hz > 8)) return '—'
  const key = Math.round(69 + 12 * Math.log2(hz / 440))
  return `${NOTES[((key % 12) + 12) % 12]}${Math.floor(key / 12) - 1} · ${hz < 100 ? hz.toFixed(1) : Math.round(hz)} Hz`
}

/** one register: its eight bits as the chip holds them, and the fields they make */
export function RegBits({ lib, bank, address, value }: { lib: Chip3D; bank: number; address: number; value: number }) {
  const reg = lib.regFields(bank, address)
  const fieldOf = (bit: number) => reg?.fields.findIndex((f) => bit <= f.hi && bit >= f.lo) ?? -1
  return (
    <div className="reg-bits" aria-label={`Register ${hex(address)}, value ${hex(value)}`}>
      <div className="reg-bits-head">
        <b>
          {hex(address)}
          {bank ? ' · A1' : ''} = {hex(value)}
        </b>
        <span>{reg ? `${reg.name}${reg.who ? ` · ${reg.who}` : ''}` : 'unused'}</span>
      </div>
      <div className="reg-bits-grid">
        {[7, 6, 5, 4, 3, 2, 1, 0].map((bit) => {
          const field = fieldOf(bit)
          return (
            <i key={bit} className={`${(value >> bit) & 1 ? 'is-on' : ''}${field < 0 ? ' is-unused' : field % 2 ? ' is-alt' : ''}`}>
              <small>D{bit}</small>
              {(value >> bit) & 1}
            </i>
          )
        })}
        {reg?.fields.map((f) => (
          <span key={f.name + f.hi} className="reg-field" style={{ gridColumn: `${8 - f.hi} / span ${f.hi - f.lo + 1}` }} title={f.help}>
            {f.name}
            <b>{(value >> f.lo) & ((1 << (f.hi - f.lo + 1)) - 1)}</b>
          </span>
        ))}
      </div>
    </div>
  )
}

/** one FM channel: its algorithm drawn with the operators as bright as their level, and their settings */
function FmChannel({ lib, ch, regs }: { lib: Chip3D; ch: number; regs: Uint8Array }) {
  const bank = ch >= 3 ? 256 : 0
  const k = ch % 3
  const reg = (address: number) => regs[bank + address + k] ?? 0
  const alg = reg(0xb0) & 7
  const fb = (reg(0xb0) >> 3) & 7
  const fnum = ((reg(0xa4) & 7) << 8) | reg(0xa0)
  const block = (reg(0xa4) >> 3) & 7
  const hz = (fnum * FM_RATE * 2 ** (block - 1)) / 2 ** 20
  const pan = reg(0xb4) >> 6
  // the key-on register is shared: it tells of this channel only when it was written for it last
  const keyReg = regs[0x28] ?? 0
  const keyed = (keyReg & 3) + (keyReg & 4 ? 3 : 0) === ch ? keyReg >> 4 : 0
  const slots = SLOT_OFFSET.map((off, i) => ({
    name: `S${i + 1}`,
    tl: reg(0x40 + off) & 127,
    ar: reg(0x50 + off) & 31,
    dr: reg(0x60 + off) & 31,
    sr: reg(0x70 + off) & 31,
    rr: reg(0x80 + off) & 15,
    sl: reg(0x80 + off) >> 4,
    ml: reg(0x30 + off) & 15,
    dt: (reg(0x30 + off) >> 4) & 7,
    on: (keyed >> i) & 1,
  }))
  const [name, nodes, edges, carriers] = lib.ALG[alg] ?? lib.ALG[0]!
  const at = (slot: number): [number, number] => {
    const [x, y] = nodes[slot] ?? [0, 0]
    return [14 + x * 50, 22 + y * 30]
  }
  const OUT = 206
  return (
    <div className="chan-view">
      <div className="chan-head">
        <b>FM {ch + 1}</b>
        <span>{pitch(hz)}</span>
        <span>
          F-num {fnum} · block {block}
        </span>
        <span>{['off', 'right', 'left', 'both'][pan]}</span>
      </div>
      <svg className="alg" viewBox="0 0 240 110" role="img" aria-label={`Algorithm ${alg}: ${name}`}>
        {edges.map(([from, to]) => {
          const [x0, y0] = at(from)
          const [x1, y1] = at(to)
          return <line key={`${from}-${to}`} x1={x0 + 34} y1={y0 + 11} x2={x1} y2={y1 + 11} className="alg-wire" />
        })}
        {carriers.map((slot) => {
          const [x, y] = at(slot)
          return <line key={slot} x1={x + 34} y1={y + 11} x2={OUT} y2={y + 11} className="alg-out" />
        })}
        <line x1={OUT} y1={8} x2={OUT} y2={104} className="alg-out" />
        <text x={OUT + 6} y={60} className="alg-label">
          OUT
        </text>
        {fb > 0 && (
          <>
            <path d={`M${at(1)[0] + 34} ${at(1)[1] + 6} h7 v-13 h-48 v13 h7`} className="alg-wire" fill="none" />
            <text x={at(1)[0] + 17} y={at(1)[1] - 9} className="alg-label" textAnchor="middle">
              FB {fb}
            </text>
          </>
        )}
        {slots.map((slot, i) => {
          const [x, y] = at(i + 1)
          const carrier = carriers.includes(i + 1)
          return (
            <g key={slot.name} className={`alg-op${carrier ? ' is-carrier' : ''}${slot.on ? ' is-on' : ''}`}>
              <rect x={x} y={y} width={34} height={22} rx={2} style={{ fillOpacity: 0.12 + 0.88 * (1 - slot.tl / 127) }} />
              <text x={x + 17} y={y + 15} textAnchor="middle">
                {slot.name}
              </text>
            </g>
          )
        })}
      </svg>
      <p className="chan-note">
        ALG {alg} · {name}. {lib.ALGD[alg]} Bright box = loud operator (low TL); yellow edge = carrier, heard directly.
      </p>
      <table className="chan-table">
        <thead>
          <tr>
            {['', 'TL', 'AR', 'DR', 'SR', 'RR', 'SL', 'ML', 'DT'].map((h) => (
              <th key={h}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {slots.map((slot) => (
            <tr key={slot.name} className={slot.on ? 'is-on' : ''}>
              <th>{slot.name}</th>
              {[slot.tl, slot.ar, slot.dr, slot.sr, slot.rr, slot.sl, slot.ml, slot.dt].map((v, i) => (
                <td key={i}>{v}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** one SSG channel: tone period, level and what the mixer lets through */
function SsgChannel({ ch, regs }: { ch: number; regs: Uint8Array }) {
  const c = ch - 6
  const period = (((regs[c * 2 + 1] ?? 0) & 15) << 8) | (regs[c * 2] ?? 0)
  const amp = regs[8 + c] ?? 0
  const mixer = regs[7] ?? 0xff
  const tone = !((mixer >> c) & 1)
  const noise = !((mixer >> (c + 3)) & 1)
  const level = amp & 15
  return (
    <div className="chan-view">
      <div className="chan-head">
        <b>SSG {'ABC'[c]}</b>
        <span>{period ? pitch(SSG_RATE / period) : '—'}</span>
        <span>period {period}</span>
      </div>
      <div className="ssg-flow">
        <span className={tone ? 'is-on' : ''}>TONE</span>
        <span className={noise ? 'is-on' : ''}>NOISE {(regs[6] ?? 0) & 31}</span>
        <i>→ MIXER →</i>
        <span className={amp & 16 ? 'is-on' : ''}>{amp & 16 ? 'ENVELOPE' : `LEVEL ${level}`}</span>
        <span className="ssg-level" aria-hidden>
          <b style={{ width: `${amp & 16 ? 100 : (level / 15) * 100}%` }} />
        </span>
      </div>
      <p className="chan-note">Registers {hex(c * 2)}–{hex(c * 2 + 1)} set the pitch, {hex(8 + c)} the level, {hex(7)} which of tone and noise pass.</p>
    </div>
  )
}

export function ChannelView({ lib, ch, regs }: { lib: Chip3D; ch: number; regs: Uint8Array }) {
  if (ch < 6) return <FmChannel lib={lib} ch={ch} regs={regs} />
  if (ch < 9) return <SsgChannel ch={ch} regs={regs} />
  // rhythm unit and ADPCM: their registers, as numbers
  const rhythm = ch === 9
  const levels = ['BD', 'SD', 'TOP', 'HH', 'TOM', 'RIM'].map((name, i) => `${name} ${(regs[0x18 + i] ?? 0) & 31}`)
  return (
    <div className="chan-view">
      <div className="chan-head">
        <b>{rhythm ? 'Rhythm' : 'ADPCM'}</b>
        {rhythm ? <span>total level {(regs[0x11] ?? 0) & 63}</span> : <span>level {regs[256 + 0x0b] ?? 0}</span>}
        {!rhythm && <span>delta-N {((regs[256 + 0x0a] ?? 0) << 8) | (regs[256 + 0x09] ?? 0)}</span>}
      </div>
      <p className="chan-note">
        {rhythm
          ? `Six samples from the chip's ROM; ${hex(0x10)} starts them, ${hex(0x18)}–${hex(0x1d)} set level and side. Levels: ${levels.join(', ')}.`
          : `A sample from the chip's memory: registers ${hex(0)}–${hex(0x10)} of bank 1 (A1) set where it starts and ends, its speed (delta-N) and level.`}
      </p>
    </div>
  )
}
