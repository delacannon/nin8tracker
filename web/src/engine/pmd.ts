/**
 * PMD MML (KAJA's Professional Music Driver for the PC-98) from a YM2203 (OPN) or YM2608 (OPNA)
 * song: compile it with MC.EXE, PMDDotNET or a web PMD editor to a `.M` the driver plays.
 *
 * Parts A–F are the FM channels (A–C on the OPN), G–I the SSG; the rhythm unit's shots ride on
 * a part as `\b \s \c \h \t \i`. FM instruments become `@` voice definitions, SSG volume macros
 * the software envelope `E` when one fits, or `v` steps inside the note. Tempo is Timer B (`T`).
 *
 * Time: a whole note is 96 clocks, and only lengths that divide it are written (no `%`, no
 * `#Zenlen`), so every compiler reads them alike. When the song's speeds are such lengths (3, 6,
 * 12…) one clock is one engine tick, and macros, note cuts and delays keep their exact timing;
 * otherwise a row is a 1/16 and the tempo carries the difference.
 *
 * Measured on pmdwin: FM `o4 a` is 440 Hz, SSG `o4 a` 880 Hz (so SSG is written an octave lower);
 * FM `V` is 0.75 dB a step with `V127` the voice's own level; the envelope `E al,dd,sr,rr` holds
 * `al` clocks (0 counts as 1), adds `dd`, then drops 1 every `sr` clocks.
 */
import type { InstrumentData, MacroData, OrderData, SongInfo } from './types'

export interface PmdSource {
  song: SongInfo
  /** pattern data of every order of the current subsong, in order */
  patterns: OrderData[]
  /** every instrument of the song, by index */
  instruments: InstrumentData[]
}

export interface PmdResult {
  mml: string
  /** what the MML could not carry over */
  notes: string[]
}

/** note values by length in clocks (a whole note is 96) */
const LENGTHS: readonly [clocks: number, name: string][] = [
  [96, '1'],
  [72, '2.'],
  [48, '2'],
  [36, '4.'],
  [24, '4'],
  [18, '8.'],
  [12, '8'],
  [9, '16.'],
  [8, '12'],
  [6, '16'],
  [4, '24'],
  [3, '32'],
  [2, '48'],
  [1, '96'],
]
const NOTE_NAMES = ['c', 'c+', 'd', 'd+', 'e', 'f', 'f+', 'g', 'g+', 'a', 'a+', 'b']
/** rhythm unit channels by Furnace's short name: the letter of PMD's `\x` shot */
const DRUMS: Readonly<Record<string, string>> = { BD: 'b', SD: 's', TP: 'c', HH: 'h', TM: 't', RM: 'i' }
/** Furnace keeps the operators in register order (S1 S3 S2 S4); PMD lists them S1 to S4 */
const OP_ORDER = [0, 2, 1, 3]
/** Furnace's detune (3 = none) as the chip's DT field */
const DT_REGISTER = [7, 6, 5, 0, 1, 2, 3, 4]
const INS_FM = 1
const INS_SSG = 6
const MACRO_VOL = 0
const MACRO_DUTY = 2
const MACRO_WAVE = 3
const MAX_ROWS = 65536
const ROW_CLOCKS = 6
const LINE_WIDTH = 96

const hex2 = (value: number) => value.toString(16).toUpperCase().padStart(2, '0')
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x))
const push = (map: Map<number, string[]>, t: number, ...tokens: string[]) => map.set(t, [...(map.get(t) ?? []), ...tokens])

/** Timer B value for a clock of this many seconds: the chip counts (256 - T) × 2304 / 7987200 s */
const timerB = (clockSeconds: number) => Math.round(256 - (clockSeconds * 7987200) / 2304)

interface Row {
  order: number
  row: number
  /** start, in clocks */
  t: number
  clocks: number
  ticks: number
  data: Int16Array
  /** index of the row's first value in `data` */
  base: number
}

interface Span {
  t0: number
  t1: number
  /** semitones from C-0 */
  key: number
  /** commands before the key-on */
  pre: string[]
  /** SSG: level of the volume macro at a tick of the note, and the channel volume over time */
  level?: (tick: number) => number
  vols?: [t: number, vol: number][]
  ticksPerClock?: number
}

interface Part {
  letter: string
  label: string
  spans: Span[]
  /** commands at a clock; inside a note they split it into tied pieces */
  at: Map<number, string[]>
  octaveShift: number
}

interface Flow {
  rows: Row[]
  end: number
  /** clock the song loops back to, -1 when it stops */
  loop: number
  tempo: [t: number, timerB: number][]
  exact: boolean
  /** rows a beat, for the tempo shown */
  bpm: number
}

interface Fx {
  fx: number
  val: number
}

function cellOf(row: Row, off: number, effectCols: number) {
  const d = row.data
  const b = row.base + off
  const fx: Fx[] = []
  for (let k = 0; k < effectCols; k++) {
    const code = d[b + 4 + k * 2] ?? -1
    if (code >= 0) fx.push({ fx: code, val: Math.max(0, d[b + 5 + k * 2] ?? 0) })
  }
  const note = d[b] ?? 0
  const octave = ((d[b + 1] ?? 0) << 24) >> 24
  return { note, key: note >= 1 && note <= 12 ? note + octave * 12 : -1, off: note >= 100 && note <= 102, ins: d[b + 2] ?? -1, vol: d[b + 3] ?? -1, fx }
}

/** the song's rows in the order they play, with their lengths, the tempo and the loop point */
function flatten(song: SongInfo, patterns: OrderData[], offs: number[]): Flow & { stopped: boolean } {
  const sub = song.subsongs[song.curSubSong]
  if (!sub || patterns.length === 0) throw new Error('the song has no patterns')
  const speeds = sub.speeds.length > 0 ? [...sub.speeds] : [6]
  let hz = sub.hz > 0 ? sub.hz : 60
  const walked: { order: number; row: number; ticks: number; mean: number; hz: number }[] = []
  const seen = new Map<number, number>()
  let order = 0
  let row = 0
  let groove = 0
  let loopRow = -1
  let stopped = false
  while (walked.length < MAX_ROWS) {
    const at = order * 4096 + row
    const before = seen.get(at)
    if (before !== undefined) {
      loopRow = before
      break
    }
    seen.set(at, walked.length)
    const pat = patterns[order]
    if (!pat) break
    let jumpOrder = -1
    let jumpRow = -1
    const here: Row = { order, row, t: 0, clocks: 0, ticks: 0, data: pat.data, base: row * pat.rowLen }
    song.channels.forEach((chan, c) => {
      for (const { fx, val } of cellOf(here, offs[c] ?? 0, chan.effectCols).fx) {
        if (fx === 0x09 && val > 0) speeds[0] = val
        else if (fx === 0x0f && val > 0) speeds[speeds.length === 2 ? 1 : 0] = val
        else if (fx === 0x0b) jumpOrder = val
        else if (fx === 0x0d) jumpRow = val
        else if (fx === 0xff) stopped = true
        else if (fx === 0xf0) hz = Math.max(1, (val * 2) / 5)
        else if (fx >= 0xc0 && fx <= 0xc3) hz = Math.max(1, ((fx & 3) << 8) | val)
      }
    })
    walked.push({ order, row, ticks: speeds[groove++ % speeds.length] ?? 6, mean: speeds.reduce((a, b) => a + b, 0) / speeds.length, hz })
    if (stopped) break
    if (jumpOrder >= 0 || jumpRow >= 0) {
      order = jumpOrder >= 0 ? jumpOrder : order + 1
      row = Math.max(0, jumpRow)
    } else if (++row >= pat.rows) {
      row = 0
      order++
    }
    if (order >= patterns.length) order = 0
    if (row >= (patterns[order]?.rows ?? 0)) row = 0
  }
  // one clock a tick when every row is a single note length; else a row is a 1/16
  const exact = walked.every((w) => LENGTHS.some(([clocks]) => clocks === w.ticks))
  const rows: Row[] = []
  const tempo: [number, number][] = []
  let t = 0
  let last = -1
  walked.forEach((w, i) => {
    const pat = patterns[w.order]!
    const clocks = exact ? w.ticks : ROW_CLOCKS
    const tb = timerB(exact ? 1 / w.hz : w.mean / w.hz / ROW_CLOCKS)
    if (tb !== last || i === loopRow) tempo.push([t, tb])
    last = tb
    rows.push({ order: w.order, row: w.row, t, clocks, ticks: w.ticks, data: pat.data, base: w.row * pat.rowLen })
    t += clocks
  })
  const first = walked[0]
  const beat = first ? (first.mean / first.hz) * Math.max(1, sub.hilightA) : 0.5
  return { rows, end: t, loop: loopRow >= 0 ? (rows[loopRow]?.t ?? 0) : -1, tempo, exact, bpm: 60 / beat, stopped }
}

/** value of a macro at a tick of the note: it holds its last value, or its loop, or its release point */
function macroAt(macro: MacroData, tick: number): number {
  const len = macro.rel < macro.len ? macro.rel + 1 : macro.len
  const step = Math.max(0, Math.floor((tick - macro.delay) / Math.max(1, macro.speed)))
  if (step < len) return macro.val[step] ?? 0
  if (macro.loop < len) return macro.val[macro.loop + ((step - len) % (len - macro.loop))] ?? 0
  return macro.val[len - 1] ?? 0
}

/** `E al,dd,sr,0` that plays a volume macro clock by clock, or null when none does */
function fitEnvelope(macro: MacroData): string | null {
  if (macro.speed > 1 || macro.delay > 0 || macro.loop < macro.len || macro.rel < macro.len) return null
  const vals = macro.val.slice(0, macro.len).map((v) => clamp(v, 0, 15))
  const v0 = vals[0] ?? 15
  let al = 1
  while (al < vals.length && vals[al] === v0) al++
  if (al === vals.length) return 'E0,0,0,0'
  if (al > 255) return null
  const dd = (vals[al] ?? v0) - v0
  const tail = vals[vals.length - 1] ?? 0
  for (let sr = 0; sr <= 255; sr++) {
    // the macro holds its last value, the envelope goes on falling: they agree at 0 or without a fall
    if (sr > 0 && tail > 0) break
    if (vals.every((v, k) => v === (k < al ? v0 : Math.max(0, v0 + dd - (sr ? Math.floor((k - al) / sr) : 0))))) return `E${al},${dd},${sr},0`
  }
  return null
}

/** what a writer's setting is called, for writing it only when it changes */
function settingKey(token: string): string | undefined {
  if (/^\\v[bschti]\d/.test(token)) return token.slice(0, 3)
  if (token.startsWith('\\V')) return '\\V'
  return /^(@|V|v|p|P|w|E|T)-?\d/.exec(token)?.[1]
}

/** one part's lines: notes, rests and the commands between them */
function writePart(part: Part, end: number, loop: number, marks: Map<number, string>): string[] {
  const out: string[] = []
  let line = part.letter
  let octave: number | undefined
  const state = new Map<string, string>()
  const emit = (token: string) => {
    const key = settingKey(token)
    if (key) {
      if (state.get(key) === token) return
      state.set(key, token)
    }
    if (line.length + token.length + 1 > LINE_WIDTH) {
      out.push(line)
      line = part.letter
    }
    line += ` ${token}`
  }
  const cuts = [...new Set([...part.at.keys(), ...marks.keys(), loop])].filter((t) => t > 0 && t < end).sort((a, b) => a - b)
  const pieces: { t0: number; t1: number; span: Span | null }[] = []
  let t = 0
  for (const span of part.spans) {
    if (span.t1 <= span.t0) continue
    if (span.t0 > t) pieces.push({ t0: t, t1: span.t0, span: null })
    pieces.push({ t0: span.t0, t1: span.t1, span })
    t = span.t1
  }
  if (t < end) pieces.push({ t0: t, t1: end, span: null })
  for (const piece of pieces) {
    const span = piece.span
    const bounds = [piece.t0, ...cuts.filter((c) => c > piece.t0 && c < piece.t1), piece.t1]
    for (let i = 0; i + 1 < bounds.length; i++) {
      const b0 = bounds[i] ?? 0
      const mark = marks.get(b0)
      if (mark) {
        if (line !== part.letter) out.push(line)
        out.push(`; ${mark}`)
        line = part.letter
      }
      if (b0 === loop) {
        emit('L')
        // the driver comes back here with the settings of the song's end: write them all again
        state.clear()
        octave = undefined
      }
      for (const token of part.at.get(b0) ?? []) emit(token)
      let name = 'r'
      if (span) {
        // a note cut in pieces is tied, so its settings are written again after the loop point
        if (i === 0 || b0 === loop) for (const token of span.pre) emit(token)
        const o = clamp(Math.floor(span.key / 12) + part.octaveShift, 1, 8)
        if (o !== octave) {
          emit(`o${o}`)
          octave = o
        }
        name = NOTE_NAMES[((span.key % 12) + 12) % 12] ?? 'c'
      }
      let left = (bounds[i + 1] ?? b0) - b0
      const last = i + 2 === bounds.length
      for (const [clocks, len] of LENGTHS)
        while (left >= clocks) {
          left -= clocks
          emit(`${name}${len}${span && (left > 0 || !last) ? '&' : ''}`)
        }
    }
  }
  if (line !== part.letter) out.push(line)
  return out
}

/** writes the current subsong of an OPN / OPNA song as PMD MML */
export function songToPmd({ song, patterns, instruments }: PmdSource): PmdResult {
  const chipIndex = song.chips.findIndex((chip) => chip.name.includes('YM2608') || chip.name.includes('YM2203'))
  const chip = song.chips[chipIndex]
  if (!chip) throw new Error('PMD export needs a YM2608 or YM2203 song')
  const opna = chip.name.includes('YM2608')
  const notes: string[] = []
  if (song.chips.length > 1) notes.push(`Only the ${opna ? 'YM2608' : 'YM2203'} is in the MML: the other chips are left out.`)

  const offs: number[] = []
  let width = 0
  for (const chan of song.channels) {
    offs.push(width)
    width += 4 + chan.effectCols * 2
  }
  const flow = flatten(song, patterns, offs)
  const { rows, end } = flow
  if (end === 0) throw new Error('the song has no rows')
  const first = flow.tempo[0]?.[1] ?? 200
  if (flow.tempo.some(([, tb]) => tb < 0 || tb > 255)) notes.push('The tempo is outside what Timer B can count: the MML plays at the nearest it can.')
  if (!flow.exact) notes.push('The speed is not a note length of PMD: rows are written as 1/16 notes, and macros, note cuts and delays are rounded to that grid.')

  const ignored = new Map<number, number>()
  const skip = (fx: number) => ignored.set(fx, (ignored.get(fx) ?? 0) + 1)
  const usedVoices = new Set<number>()
  const parts: Part[] = []
  const unknown: string[] = []
  const shots: { letter: string; chan: number }[] = []
  let noVoice = 0
  let wrongIns = 0
  let hardEnv = false
  let adpcm = false
  let range = false

  song.channels.forEach((chan, c) => {
    if (chan.chip !== chipIndex) return
    const off = offs[c] ?? 0
    const fm = /^F([1-6])$/.exec(chan.shortName)
    const ssg = /^S([1-3])$/.exec(chan.shortName)
    const cells = rows.map((row) => ({ row, cell: cellOf(row, off, chan.effectCols) }))
    const hasNotes = cells.some(({ cell }) => cell.key >= 0)
    if (DRUMS[chan.shortName]) {
      if (hasNotes) shots.push({ letter: DRUMS[chan.shortName]!, chan: c })
      return
    }
    if (!fm && !ssg) {
      if (!hasNotes) return
      if (chan.shortName === 'P') adpcm = true
      else unknown.push(chan.name)
      return
    }
    const part: Part = {
      letter: fm ? 'ABCDEF'[Number(fm[1]) - 1]! : 'GHI'[Number(ssg![1]) - 1]!,
      label: chan.name,
      spans: [],
      at: new Map(),
      octaveShift: fm ? 0 : -1,
    }
    parts.push(part)
    let ins = -1
    let vol = fm ? 127 : 15
    let pan = ''
    let open: Span | null = null
    const close = (t: number) => {
      if (!open) return
      const span = open
      open = null
      span.t1 = Math.max(span.t0, Math.min(t, end))
      if (span.t1 > span.t0) part.spans.push(span)
      if (!span.vols || !span.level) return
      // SSG: the macro's level and the channel volume, as v steps inside the note
      let prev = -1
      let v = 0
      for (let k = 0; k < span.t1 - span.t0; k++) {
        while (v + 1 < span.vols.length && span.vols[v + 1]![0] <= span.t0 + k) v++
        const level = Math.max(0, span.level(Math.floor(k * (span.ticksPerClock ?? 1))) - (15 - span.vols[v]![1]))
        if (k > 0 && level !== prev) push(part.at, span.t0 + k, `v${level}`)
        prev = level
      }
    }
    for (const { row, cell } of cells) {
      const perTick = row.clocks / row.ticks
      let delay = 0
      let cut = -1
      const panBefore = pan
      for (const { fx, val } of cell.fx) {
        if (fx === 0xed) delay = Math.min(row.clocks - 1, Math.round(val * perTick))
        else if (fx === 0xec) cut = Math.round(val * perTick)
        else if (fx === 0x08 && fm && opna) pan = `p${(val & 0xf0 ? 2 : 0) | (val & 0x0f ? 1 : 0)}`
        else if (fx === 0x80 && fm && opna) pan = `p${val < 0x55 ? 2 : val > 0xaa ? 1 : 3}`
        else if (fx === 0x20 && ssg) push(part.at, row.t, `P${val & 3 || 1}`)
        else if (fx === 0x21 && ssg) push(part.at, row.t, `w${val & 31}`)
        else if ([0x09, 0x0b, 0x0d, 0x0f, 0xf0, 0xff].includes(fx) || (fx >= 0xc0 && fx <= 0xc3)) continue
        else if (fx === 0x08 || fx === 0x80) continue
        else skip(fx)
      }
      const t = row.t + delay
      if (cell.ins >= 0) ins = cell.ins
      if (cell.vol >= 0) vol = Math.min(fm ? 127 : 15, cell.vol)
      if (cell.key >= 0) {
        close(t)
        const data = instruments[ins]
        if (cell.key < 12 + (fm ? 0 : 12) || cell.key >= 108 + (fm ? 0 : 12)) range = true
        if (fm) {
          const pre: string[] = []
          if (data?.type === INS_FM && ins < 256) {
            usedVoices.add(ins)
            pre.push(`@${ins}`)
          } else if (data) wrongIns++
          else noVoice++
          if (pan) pre.push(pan)
          pre.push(`V${vol}`)
          open = { t0: t, t1: end, key: cell.key, pre }
        } else {
          const macro = (type: number) => (data?.type === INS_SSG ? data.macros.find((m) => m.type === type && m.len > 0) : undefined)
          if (data && data.type !== INS_SSG) wrongIns++
          const volume = macro(MACRO_VOL)
          const wave = macro(MACRO_WAVE)?.val[0]
          const noise = macro(MACRO_DUTY)?.val[0]
          const envelope = (volume && flow.exact ? fitEnvelope(volume) : null) ?? (volume ? null : 'E0,0,0,0')
          const start = volume ? clamp(volume.val[0] ?? 15, 0, 15) : 15
          const pre: string[] = []
          if (wave !== undefined) {
            pre.push(`P${wave & 3 || 1}`)
            if (wave & 4) hardEnv = true
          }
          if (noise !== undefined && (wave ?? 1) & 2) pre.push(`w${clamp(noise, 0, 31)}`)
          pre.push(envelope ?? 'E0,0,0,0', `v${Math.max(0, start - (15 - vol))}`)
          open = {
            t0: t,
            t1: end,
            key: cell.key,
            pre,
            // with an envelope the driver moves the level itself
            level: envelope || !volume ? () => start : (tick) => clamp(macroAt(volume, tick), 0, 15),
            vols: [[t, vol]],
            ticksPerClock: row.ticks / row.clocks,
          }
        }
      } else {
        if (cell.off) close(t)
        if (cell.vol >= 0 && open) {
          if (fm) push(part.at, row.t, `V${vol}`)
          else (open as Span).vols?.push([row.t, vol])
        }
        if (pan !== panBefore && open) push(part.at, row.t, pan)
      }
      if (cut >= 0 && open) close(Math.min(row.t + row.clocks, row.t + cut))
    }
    close(end)
  })

  // the rhythm unit has no part of its own: its shots go on a free part, or on the least busy one
  if (shots.length > 0) {
    const letters = opna ? 'ABCDEFGHI' : 'ABCGHI'
    let host = parts.find((p) => p.spans.length === 0)
    if (!host) {
      const free = [...letters].reverse().find((l) => !parts.some((p) => p.letter === l))
      if (free) parts.push((host = { letter: free, label: 'Rhythm', spans: [], at: new Map(), octaveShift: 0 }))
      else host = parts.reduce((a, b) => (b.spans.length < a.spans.length ? b : a))
    }
    host.label = host.spans.length > 0 ? `${host.label} + rhythm` : 'Rhythm'
    push(host.at, 0, '\\V63')
    const at = host.at
    for (const { letter, chan } of shots) {
      let vol = 31
      for (const row of rows) {
        const cell = cellOf(row, offs[chan] ?? 0, song.channels[chan]?.effectCols ?? 0)
        if (cell.vol >= 0) vol = Math.min(31, cell.vol)
        if (cell.key < 0) continue
        const delay = cell.fx.find((f) => f.fx === 0xed)?.val ?? 0
        push(at, row.t + Math.min(row.clocks - 1, Math.round((delay * row.clocks) / row.ticks)), `\\v${letter}${vol}`, `\\${letter}`)
      }
    }
  }

  const written = parts.filter((p) => p.spans.length > 0 || p.at.size > 0).sort((a, b) => a.letter.localeCompare(b.letter))
  if (written.length === 0) throw new Error('the song has no notes for PMD')
  const lead = written[0]!
  for (const [t, tb] of [...flow.tempo].reverse()) lead.at.set(t, [`T${clamp(tb, 0, 255)}`, ...(lead.at.get(t) ?? [])])

  if (adpcm) notes.push('The ADPCM channel is not in the MML: PMD plays samples from a .PPC bank.')
  if (unknown.length > 0) notes.push(`Not in the MML: ${unknown.join(', ')} (PMD's own FM3 extension is not written).`)
  if (noVoice > 0) notes.push(`${noVoice} FM notes have no instrument: they play with the voice the part had.`)
  if (wrongIns > 0) notes.push(`${wrongIns} notes use an instrument of another kind: it is not applied.`)
  if (hardEnv) notes.push('The SSG hardware envelope is not written: those notes play at a fixed level.')
  if (range) notes.push('Some notes are outside octaves 1 to 8 of PMD: they are moved to the nearest one.')
  if (ignored.size > 0) {
    const list = [...ignored].sort((a, b) => a[0] - b[0]).map(([fx, count]) => `${hex2(fx)} ×${count}`)
    notes.push(`Effects not written: ${list.join(', ')}.`)
  }
  for (const index of usedVoices) {
    if (instruments[index]?.macros.some((m) => m.len > 0)) {
      notes.push('FM instrument macros are not written: the voices play as their parameters say.')
      break
    }
  }
  if (flow.stopped) notes.push('The song stops at its end: no loop point is written.')

  const marks = new Map<number, string>()
  for (const row of rows) if (row.row === 0 || row === rows[0]) marks.set(row.t, `order ${hex2(row.order)}`)
  const pad = (value: number) => String(value).padStart(3)
  const voices = [...usedVoices]
    .sort((a, b) => a - b)
    .flatMap((index) => {
      const { fm, name } = instruments[index]!
      return [
        `; ${name || `instrument ${hex2(index)}`}`,
        `@${pad(index)} ${fm.alg & 7} ${fm.fb & 7}`,
        ...OP_ORDER.map((k) => {
          const op = fm.op[k]!
          return ` ${[op.ar, op.dr, op.d2r, op.rr, op.sl, op.tl, op.rs, op.mult, DT_REGISTER[op.dt & 7] ?? 0, op.am ? 1 : 0].map(pad).join(' ')}`
        }),
      ]
    })
  const lines = [
    `#Title ${song.name || 'Untitled'}`,
    ...(song.author ? [`#Composer ${song.author}`] : []),
    '',
    `; ${opna ? 'YM2608 (OPNA)' : 'YM2203 (OPN)'}, about ${flow.bpm.toFixed(1)} BPM (T${clamp(first, 0, 255)}), ${flow.exact ? 'one clock a tick' : 'a row is a 1/16'}.`,
    '; Written by NIN8TRACKER from the Furnace song. SSG parts are an octave lower than they sound.',
    ...notes.map((note) => `; NOTE: ${note}`),
    ...(voices.length > 0 ? ['', ';   AR  DR  SR  RR  SL  TL  KS  ML  DT AMS', ...voices] : []),
  ]
  for (const part of written) lines.push('', `; ${part.letter}: ${part.label}`, ...writePart(part, end, flow.loop, marks))
  return { mml: `${lines.join('\n')}\n`, notes }
}
