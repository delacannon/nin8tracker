export interface ChipInfo {
  name: string
  vol: number
  pan: number
  panFR: number
  /** key=value lines */
  flags: string
  channels: number
}

export interface ChannelInfo {
  name: string
  shortName: string
  chip: number
  effectCols: number
  maxVol: number
  muted: number
}

export interface SubSongInfo {
  name: string
  patLen: number
  ordersLen: number
  hz: number
  hilightA: number
  hilightB: number
  speeds: number[]
}

export interface InstrumentSummary {
  name: string
  type: number
}

export interface FmOperator {
  enable: number
  am: number
  ar: number
  dr: number
  mult: number
  rr: number
  sl: number
  tl: number
  dt2: number
  rs: number
  dt: number
  d2r: number
  ssgEnv: number
  ksl: number
  sus: number
  vib: number
  ws: number
  ksr: number
}

export type FmOperatorParam = keyof FmOperator
export type FmGlobalParam = 'alg' | 'fb' | 'fms' | 'ams' | 'fms2' | 'ams2' | 'opllPreset'

export interface MacroData {
  type: number
  len: number
  /** 255 = none */
  loop: number
  /** 255 = none */
  rel: number
  speed: number
  delay: number
  mode: number
  val: number[]
}

export interface InstrumentData {
  index: number
  name: string
  type: number
  /** the sample a sample instrument (ADPCM-B…) plays, -1 = none */
  sample: number
  fm: Record<FmGlobalParam, number> & { ops: number; op: FmOperator[] }
  /** the 22 general macros, then the operator macros: type = 32 + parameter + operator × 32 */
  macros: MacroData[]
}

export interface SampleSummary {
  name: string
  /** sample rate; a C-4 plays it as recorded */
  rate: number
  /** length in sample frames */
  len: number
  /** DivSampleDepth: 16 = 16-bit PCM, 6 = ADPCM-B… */
  depth: number
  loop: number
}

export interface SongInfo {
  name: string
  author: string
  systemName: string
  category: string
  notes: string
  version: number
  curSubSong: number
  instruments: number
  wavetables: number
  samples: number
  sampleList: SampleSummary[]
  /** bytes of the chip's sample memory in use, and its size; 0 when no chip has one */
  sampleMemUsed: number
  sampleMemCap: number
  instrumentList: InstrumentSummary[]
  chips: ChipInfo[]
  channels: ChannelInfo[]
  subsongs: SubSongInfo[]
}

/** Pattern data of one order: `rowLen` int16 values per row, all channels side by side. */
export interface OrderData {
  order: number
  rows: number
  rowLen: number
  /** pattern index per channel */
  patterns: number[]
  data: Int16Array
}

/** one pattern cell write. col: 0 note, 1 octave, 2 instrument, 3 volume, 4+ effect/value pairs */
export interface CellChange {
  chan: number
  row: number
  col: number
  value: number
}

export type ExportFormat = 'fur' | 'dmf' | 'vgm' | 'txt' | 'cmd' | 'wav'

export type WorkerRequest =
  | { type: 'init'; rate: number; port: MessagePort }
  | { type: 'load'; id: number; name: string; data: ArrayBuffer }
  | { type: 'new'; id: number; chip: NewSongChip }
  | { type: 'insAdd'; insType: number }
  | { type: 'sampleAdd'; name: string; rate: number; pcm: Int16Array; insType: number }
  | { type: 'sampleDel'; index: number }
  | { type: 'sampleSet'; index: number; name?: string; rate?: number; loop?: boolean }
  | { type: 'samplePreview'; index: number }
  | { type: 'insStash'; name: string; data: ArrayBuffer }
  | { type: 'insTake'; indices: number[] }
  | { type: 'insStashClear' }
  | { type: 'orderOp'; op: OrderOp; pos: number }
  | { type: 'orderSet'; chan: number; order: number; pattern: number }
  | { type: 'songText'; which: 'name' | 'author'; text: string }
  | ({ type: 'songTiming' } & SongTiming)
  | ({ type: 'songRestore'; orders: Uint8Array } & SongTiming)
  | { type: 'fxCols'; chan: number; cols: number }
  | { type: 'insDel'; index: number }
  | { type: 'insDup'; index: number }
  | { type: 'insMove'; index: number; dir: -1 | 1 }
  | { type: 'subsongAdd'; id: number }
  | { type: 'subsongRemove'; id: number; index: number }
  | { type: 'subsongName'; index: number; name: string }
  | { type: 'play' }
  | { type: 'fxTable'; chan: number }
  | { type: 'playRange'; order: number; from: number; to: number }
  | { type: 'loop'; loop: LoopRange | null }
  | { type: 'stop' }
  | { type: 'seek'; order: number }
  | { type: 'mute'; chan: number; mute: boolean }
  | { type: 'subsong'; id: number; index: number }
  | { type: 'order'; gen: number; order: number }
  | { type: 'dump'; id: number }
  | { type: 'ins'; index: number }
  | { type: 'insParam'; index: number; op: number; name: string; value: number }
  | { type: 'insMacro'; index: number; macro: MacroData }
  | { type: 'insName'; index: number; name: string }
  | { type: 'noteOn'; ins: number; note: number }
  | { type: 'noteOff'; note: number }
  | { type: 'save' }
  | { type: 'patSet'; order: number; cells: CellChange[] }
  | { type: 'playRow'; order: number; row: number }
  | { type: 'panic' }
  | { type: 'chipMix'; index: number; vol: number; pan: number; panFR: number }
  | { type: 'chipFlags'; index: number; flags: string }
  | { type: 'insType'; index: number; insType: number }
  | { type: 'export'; id: number; format: ExportFormat; loops: number; rows?: RowRange }
  | { type: 'config'; aheadMs: number; regs: boolean }

export type WorkerResponse =
  | { type: 'ready'; version: string }
  | { type: 'fatal'; message: string }
  | { type: 'loaded'; id: number; info: SongInfo; warnings: string; orders: Uint8Array }
  | { type: 'ins'; data: InstrumentData | null }
  | { type: 'saved'; data: Uint8Array | null }
  | { type: 'exported'; id: number; data: Uint8Array | null; error: string }
  | { type: 'exportProgress'; id: number; seconds: number }
  | { type: 'info'; info: SongInfo }
  | { type: 'fxTable'; chan: number; table: string[] }
  | { type: 'rangeEnded'; tailMs: number }
  | { type: 'insAdded'; info: SongInfo; index: number }
  | { type: 'songChanged'; info: SongInfo; orders: Uint8Array; order: number; resetUndo?: boolean; selectIns?: number }
  | { type: 'insStashed'; info: SongInfo; name: string; items: StashedInstrument[]; error: string }
  | { type: 'insImported'; info: SongInfo; added: number }
  | { type: 'loadError'; id: number; message: string }
  | { type: 'order'; gen: number; data: OrderData }
  | { type: 'dump'; id: number; patterns: OrderData[]; instruments: InstrumentData[] }
  | { type: 'sampleError'; message: string }
  | { type: 'log'; text: string }

/** worker -> worklet */
export type WorkletInput =
  | {
      type: 'chunk'
      gen: number
      l: Float32Array
      r: Float32Array
      order: number
      row: number
      peaks: Uint16Array
      /** register values of the song's OPN / OPNA chip, when the chip view is open */
      regs?: Uint8Array
      /** rendered for a note preview, not for the song */
      preview: boolean
    }
  | { type: 'flush'; gen: number }

/** worklet -> main */
export interface PositionMessage {
  type: 'pos'
  order: number
  row: number
  peaks: Uint16Array
  regs?: Uint8Array
  preview: boolean
}

/** chip of a new empty song */
export type NewSongChip = 'opna' | 'opn' | 'opna-ext' | 'opn-ext'

/** an instrument read from another song, waiting to be picked */
export interface StashedInstrument {
  name: string
  type: number
  /** the song already has one with the same settings */
  dup: boolean
}

/** edits of the order list, at an order */
export type OrderOp = 'add' | 'repeat' | 'clone' | 'remove' | 'up' | 'down'

/** tempo and shape of the patterns of a subsong */
export interface SongTiming {
  /** ticks per row; more than one value is a groove the rows cycle through */
  speeds: number[]
  /** ticks per second */
  hz: number
  /** rows per pattern */
  patLen: number
  hilightA: number
  hilightB: number
}

/** playback kept inside one order: all of it, or the rows from..to (both included) */
export interface LoopRange {
  order: number
  from: number
  to: number
  /** the whole pattern, not a selection */
  whole: boolean
}

/** a block of rows of one order (both ends included) */
export interface RowRange {
  order: number
  from: number
  to: number
}
