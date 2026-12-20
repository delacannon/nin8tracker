import type { FmGlobalParam, FmOperatorParam, InstrumentData } from './types'

export interface ParamSpec<T extends string> {
  key: T
  label: string
  max: number
}

export interface FmFamily {
  name: string
  /** attack/decay rate range */
  rateMax: number
  global: ParamSpec<FmGlobalParam>[]
  op: ParamSpec<FmOperatorParam>[]
  /** storage index of each displayed operator */
  order: (ins: InstrumentData) => number[]
}

const OPN_ORDER = [0, 2, 1, 3]

const OPN: FmFamily = {
  name: 'OPN',
  rateMax: 31,
  global: [
    { key: 'alg', label: 'Algorithm', max: 7 },
    { key: 'fb', label: 'Feedback', max: 7 },
    { key: 'fms', label: 'FM sens', max: 7 },
    { key: 'ams', label: 'AM sens', max: 3 },
  ],
  op: [
    { key: 'ar', label: 'AR', max: 31 },
    { key: 'dr', label: 'DR', max: 31 },
    { key: 'sl', label: 'SL', max: 15 },
    { key: 'd2r', label: 'D2R', max: 31 },
    { key: 'rr', label: 'RR', max: 15 },
    { key: 'tl', label: 'TL', max: 127 },
    { key: 'mult', label: 'MULT', max: 15 },
    { key: 'dt', label: 'DT', max: 7 },
    { key: 'rs', label: 'RS', max: 3 },
    { key: 'am', label: 'AM', max: 1 },
    { key: 'ssgEnv', label: 'SSG-EG', max: 15 },
  ],
  order: () => OPN_ORDER,
}

const OPM: FmFamily = {
  ...OPN,
  name: 'OPM',
  op: [...OPN.op.filter((p) => p.key !== 'ssgEnv'), { key: 'dt2', label: 'DT2', max: 3 }],
}

const OPL: FmFamily = {
  name: 'OPL',
  rateMax: 15,
  global: [
    { key: 'alg', label: 'Algorithm', max: 3 },
    { key: 'fb', label: 'Feedback', max: 7 },
  ],
  op: [
    { key: 'ar', label: 'AR', max: 15 },
    { key: 'dr', label: 'DR', max: 15 },
    { key: 'sl', label: 'SL', max: 15 },
    { key: 'rr', label: 'RR', max: 15 },
    { key: 'tl', label: 'TL', max: 63 },
    { key: 'mult', label: 'MULT', max: 15 },
    { key: 'ksl', label: 'KSL', max: 3 },
    { key: 'ws', label: 'Wave', max: 7 },
    { key: 'am', label: 'AM', max: 1 },
    { key: 'vib', label: 'VIB', max: 1 },
    { key: 'sus', label: 'SUS', max: 1 },
    { key: 'ksr', label: 'KSR', max: 1 },
  ],
  order: (ins) => (ins.fm.ops >= 4 ? OPN_ORDER : [0, 1]),
}

const OPLL: FmFamily = {
  ...OPL,
  name: 'OPLL',
  global: [
    { key: 'opllPreset', label: 'Preset', max: 16 },
    { key: 'fb', label: 'Feedback', max: 7 },
  ],
  op: OPL.op.filter((p) => p.key !== 'ws' && p.key !== 'sus'),
  order: () => [0, 1],
}

const ESFM: FmFamily = { ...OPL, name: 'ESFM', global: [], order: () => [0, 1, 2, 3] }

const FAMILIES: Record<number, FmFamily> = {
  1: OPN,
  13: OPLL,
  14: OPL,
  19: OPM,
  32: OPL,
  33: OPM,
  55: ESFM,
}

export function fmFamily(type: number): FmFamily | undefined {
  return FAMILIES[type]
}

export const MACRO_NAMES: readonly string[] = [
  'Volume',
  'Arpeggio',
  'Duty / Noise',
  'Waveform',
  'Pitch',
  'Extra 1',
  'Extra 2',
  'Extra 3',
  'Algorithm',
  'Feedback',
  'FM sens',
  'AM sens',
  'Pan left',
  'Pan right',
  'Phase reset',
  'Extra 4',
  'Extra 5',
  'Extra 6',
  'Extra 7',
  'Extra 8',
  'Extra 9',
  'Extra 10',
]

const MACRO_RANGES: Record<number, [number, number]> = {
  0: [0, 15],
  1: [-12, 12],
  2: [0, 3],
  3: [0, 7],
  4: [-32, 32],
  8: [0, 7],
  9: [0, 7],
  10: [0, 7],
  11: [0, 3],
  12: [0, 1],
  13: [0, 1],
  14: [0, 1],
}

/** values this large are flags (e.g. fixed arpeggio), not plain numbers */
export const MACRO_SPECIAL = 4096

export function macroRange(type: number, values: number[]): [number, number] {
  const om = opMacro(type)
  let [min, max] = om ? [0, OP_MACRO_PARAMS[om.param]?.max ?? 15] : (MACRO_RANGES[type] ?? [0, 15])
  for (const v of values) {
    if (Math.abs(v) >= MACRO_SPECIAL) continue
    if (v < min) min = v
    if (v > max) max = v
  }
  return [min, max]
}

/** what the general macros do on an SSG (AY) instrument, which is made of macros only */
const SSG_MACRO_NAMES: Readonly<Record<number, string>> = {
  2: 'Noise frequency',
  3: 'Waveform (1 tone · 2 noise · 4 envelope)',
  6: 'Envelope shape',
  7: 'Auto envelope ×',
  8: 'Auto envelope ÷',
}

/** first operator macro type; type = OP_MACRO_BASE + parameter + operator × 32 */
export const OP_MACRO_BASE = 32

/** parameters an operator macro can drive, in the engine's order, with the operator field they follow */
export const OP_MACRO_PARAMS: readonly { label: string; key: FmOperatorParam | null; max: number }[] = [
  { label: 'AM', key: 'am', max: 1 },
  { label: 'AR', key: 'ar', max: 31 },
  { label: 'DR', key: 'dr', max: 31 },
  { label: 'MULT', key: 'mult', max: 15 },
  { label: 'RR', key: 'rr', max: 15 },
  { label: 'SL', key: 'sl', max: 15 },
  { label: 'TL', key: 'tl', max: 127 },
  { label: 'DT2', key: 'dt2', max: 3 },
  { label: 'RS', key: 'rs', max: 3 },
  { label: 'DT', key: 'dt', max: 7 },
  { label: 'D2R', key: 'd2r', max: 31 },
  { label: 'SSG-EG', key: 'ssgEnv', max: 15 },
  { label: 'DAM', key: null, max: 1 },
  { label: 'DVB', key: null, max: 1 },
  { label: 'EGT', key: null, max: 1 },
  { label: 'KSL', key: 'ksl', max: 3 },
  { label: 'SUS', key: 'sus', max: 1 },
  { label: 'VIB', key: 'vib', max: 1 },
  { label: 'WS', key: 'ws', max: 7 },
  { label: 'KSR', key: 'ksr', max: 1 },
]

/** operator (storage index) and parameter of an operator macro type, undefined for a general macro */
export function opMacro(type: number): { op: number; param: number } | undefined {
  if (type < OP_MACRO_BASE) return undefined
  return { op: (type - OP_MACRO_BASE) >> 5, param: (type - OP_MACRO_BASE) & 31 }
}

/** `order`: storage index of each displayed operator, so an operator macro is named as its operator is shown */
export function macroName(type: number, insType?: number, order?: readonly number[]): string {
  const om = opMacro(type)
  if (om) {
    const slot = order ? order.indexOf(om.op) : om.op
    return `OP${(slot < 0 ? om.op : slot) + 1} ${OP_MACRO_PARAMS[om.param]?.label ?? om.param}`
  }
  return (insType === 6 ? SSG_MACRO_NAMES[type] : undefined) ?? MACRO_NAMES[type] ?? `Macro ${type}`
}
