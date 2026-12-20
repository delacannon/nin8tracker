import { importRegisterLog, isRegisterLog } from './vgmImport'
import { dedupeProjects, deleteProject, fingerprint, listProjects, newProjectId, readProject, writeProject, type ProjectLook, type ProjectMeta } from './projects'
import workletUrl from './playerWorklet.js?url&no-inline'
import { getSettings, subscribeSettings, updateSettings } from './settings'
import { applyCover, getCover, subscribeCover } from './cover'
import { buildColumns, channelOffsets, type Column } from './columns'
import type {
  CellChange,
  LoopRange,
  RowRange,
  ExportFormat,
  FmGlobalParam,
  FmOperatorParam,
  InstrumentData,
  MacroData,
  OrderData,
  PositionMessage,
  SongInfo,
  WorkerRequest,
  WorkerResponse,
  NewSongChip,
  SongTiming,
  OrderOp,
  StashedInstrument,
} from './types'

export interface PlayerState {
  status: 'starting' | 'ready' | 'error'
  version: string
  error: string
  song: SongInfo | null
  fileName: string
  loading: boolean
  loadError: string
  warnings: string
  playing: boolean
  /** playback kept inside one pattern or a block of its rows */
  loop: LoopRange | null
  muted: boolean[]
  /** order matrix: ordersLen rows of `channels` pattern indexes */
  orders: Uint8Array
  selectedIns: number
  ins: InstrumentData | null
  /** the instrument editor is open: selecting an instrument alone only makes it the one the keys play */
  insEditing: boolean
  /** instruments read from another song, waiting for the user to pick */
  insPicker: { name: string; items: StashedInstrument[] } | null
  /** true once the song was edited in this session */
  dirty: boolean
  /** pattern edit mode: note / hex keys write into the pattern */
  editMode: boolean
  octave: number
  editStep: number
  /** text shown while an export is running */
  exporting: string
  /** songs opened or made here before, newest first: the start screen's cards */
  recent: ProjectMeta[]
}

export interface Position {
  order: number
  row: number
  peaks: Uint16Array
  /** registers of the OPN / OPNA chip, while the chip view is open and the song or a note plays */
  regs?: Uint8Array
}

type Listener = () => void

export interface SongDump {
  patterns: OrderData[]
  instruments: InstrumentData[]
}

export interface ExportResult {
  data: Uint8Array | null
  error: string
}

interface UndoCell extends CellChange {
  old: number
}

interface CellUndo {
  order: number
  cells: UndoCell[]
}

/** order list and timing, as they were before and after a change to them */
interface SongSnap extends SongTiming {
  orders: Uint8Array
}

interface SongUndo {
  before: SongSnap
  after: SongSnap
}

type UndoEntry = CellUndo | SongUndo

/** copied block: rows of values per column, with the column kinds they came from */
interface Clip {
  kinds: Column['kind'][]
  rows: number[][][]
}

const EMPTY_PEAKS = new Uint16Array(0)

export class FurnacePlayer {
  private state: PlayerState = {
    status: 'starting',
    version: '',
    error: '',
    song: null,
    fileName: '',
    loading: false,
    loadError: '',
    warnings: '',
    playing: false,
    loop: null,
    muted: [],
    orders: new Uint8Array(0),
    selectedIns: -1,
    ins: null,
    insEditing: false,
    insPicker: null,
    dirty: false,
    editMode: false,
    octave: 3,
    editStep: 1,
    exporting: '',
    recent: [],
  }
  private listeners = new Set<Listener>()
  private positionListeners = new Set<Listener>()
  private audio: AudioContext
  private gain: GainNode
  private node: AudioWorkletNode | null = null
  private stepId = 0
  private stepResolvers = new Map<number, (audio: { l: Float32Array; r: Float32Array } | null) => void>()
  private worker: Worker
  private requestId = 0
  private songGen = 0
  private orders = new Map<number, OrderData>()
  private pendingOrders = new Set<number>()
  private pendingNames = new Map<number, string>()
  private dirtyKeepId = -1
  private saveResolvers: ((data: Uint8Array | null) => void)[] = []
  private exportId = 0
  private dumpId = 0
  private dumpResolvers = new Map<number, (dump: SongDump) => void>()
  private exportResolve: ((result: ExportResult) => void) | null = null

  position: Position = { order: 0, row: 0, peaks: EMPTY_PEAKS }

  /** pattern cursor: index into `columns`. the cursor row is `position.row`. */
  cursorX = 0
  /** selection anchor; the other corner is the cursor */
  selection: { x: number; row: number } | null = null
  columns: Column[] = []
  private chanOffsets: number[] = []
  private nibble = false
  /** set while a song-level change is on its way to the engine: what it was before */
  private songBefore: SongSnap | null = null
  /** per channel: what each of the 256 effects does there, as the engine describes it */
  private fxTables = new Map<number, string[] | null>()
  private fxWaiters = new Map<number, ((table: string[]) => void)[]>()
  /** cursor row to go back to after a range has played once, -1 when none */
  private rangeReturn = -1
  private rangeToken = 0
  private undoStack: UndoEntry[] = []
  private redoStack: UndoEntry[] = []
  private clipboard: Clip | null = null
  private heldKeys = new Map<string, number>()
  /** stored project the open song is, '' when none */
  private projectId = ''
  /** load request that opens a stored project, and that project */
  private projectLoad: { id: number; project: string; unsaved: boolean; look?: ProjectLook } | null = null
  /** the look as last stored or applied, to tell when the user changes it */
  private lookKey = ''
  /** load request of a new empty song: stored once it is edited */
  private freshId = -1
  /** fingerprint of the file the open project came from, '' for a new song */
  private projectSource = ''
  /** load request of a file, and that file's fingerprint */
  private sourceLoad: { id: number; source: string } | null = null
  private autosaveTimer = 0
  /** when the oldest edit not yet stored was made, 0 when none */
  private unstored = 0

  constructor() {
    this.audio = new AudioContext({ latencyHint: 'interactive' })
    this.gain = this.audio.createGain()
    this.gain.connect(this.audio.destination)
    this.worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    this.worker.onmessage = (ev: MessageEvent<WorkerResponse>) => this.onWorker(ev.data)
    this.worker.onerror = (ev) => this.set({ status: 'error', error: ev.message || 'engine worker failed' })
    this.applySettings()
    subscribeSettings(() => {
      this.applySettings()
      this.lookChanged()
    })
    subscribeCover(() => this.lookChanged())
    this.lookKey = JSON.stringify(this.look())
    this.start().catch((err: unknown) => this.set({ status: 'error', error: String(err) }))
    void dedupeProjects().then(() => this.refreshRecent())
  }

  private async start() {
    await this.audio.audioWorklet.addModule(workletUrl)
    const node = new AudioWorkletNode(this.audio, 'furnace-player', {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [2],
    })
    node.connect(this.gain)
    this.node = node
    node.port.onmessage = (ev: MessageEvent<PositionMessage | { type: 'stepped'; id: number; ready: boolean; l: Float32Array; r: Float32Array }>) => {
      if (ev.data.type === 'stepped') {
        this.stepResolvers.get(ev.data.id)?.(ev.data.ready ? { l: ev.data.l, r: ev.data.r } : null)
        this.stepResolvers.delete(ev.data.id)
        return
      }
      if (this.state.playing) {
        // a preview chunk still in flight when the song started
        if (ev.data.preview) return
        this.position = { order: ev.data.order, row: ev.data.row, peaks: ev.data.peaks, regs: ev.data.regs }
      } else {
        // a note preview: the song stays where it is, the meters and the chip view follow the note
        if (!ev.data.preview) return
        this.position = { ...this.position, peaks: ev.data.peaks, regs: ev.data.regs ?? this.position.regs }
      }
      this.emitPosition()
    }
    const channel = new MessageChannel()
    node.port.postMessage({ type: 'port', port: channel.port2 }, [channel.port2])
    this.send({ type: 'init', rate: this.audio.sampleRate, port: channel.port1 }, [channel.port1])
    this.send({ type: 'config', aheadMs: getSettings().aheadMs, regs: getSettings().showChip })
  }

  private applySettings() {
    const { volume, aheadMs, showChip } = getSettings()
    // perceptual-ish volume curve
    this.gain.gain.value = volume * volume
    this.worker.postMessage({ type: 'config', aheadMs, regs: showChip } satisfies WorkerRequest)
  }

  private send(msg: WorkerRequest, transfer: Transferable[] = []) {
    this.worker.postMessage(msg, transfer)
  }

  private set(patch: Partial<PlayerState>) {
    this.state = { ...this.state, ...patch }
    if (patch.dirty) this.touch()
    for (const l of this.listeners) l()
  }

  // ---- stored projects ----

  private async refreshRecent() {
    this.set({ recent: await listProjects() })
  }

  /** cover image and how it is shown: kept with each project */
  private look(): ProjectLook {
    const { coverDim, coverPixel, coverFit } = getSettings()
    return { cover: getCover(), coverDim, coverPixel, coverFit }
  }

  /** the cover or its settings changed: the open project keeps them (the song itself is not edited by it) */
  private lookChanged() {
    const key = JSON.stringify(this.look())
    if (key === this.lookKey) return
    this.lookKey = key
    if (this.state.song && this.projectId) this.touch()
  }

  /** the song was edited: store it once the edits pause, at the latest 20 s after the first */
  private touch() {
    const now = Date.now()
    if (!this.unstored) this.unstored = now
    clearTimeout(this.autosaveTimer)
    const wait = Math.max(0, Math.min(2000, this.unstored + 20000 - now))
    this.autosaveTimer = window.setTimeout(() => void this.persist(), wait)
  }

  /** true while the last edits are not in the browser's storage yet */
  get hasUnstoredEdits(): boolean {
    return this.unstored !== 0
  }

  /** writes the open song to the browser's storage as its project */
  private async persist() {
    clearTimeout(this.autosaveTimer)
    this.unstored = 0
    const { song, dirty, fileName } = this.state
    const id = this.projectId
    if (!song || !id) return
    const sub = song.subsongs[song.curSubSong]
    // what the song is now: by the time the engine has written it, another may be open
    const meta: ProjectMeta = {
      id,
      name: fileName || 'untitled.fur',
      title: song.name,
      author: song.author,
      chips: song.chips.map((c) => c.name).join(' + '),
      instruments: song.instrumentList.length,
      orders: sub?.ordersLen ?? 0,
      time: Date.now(),
      unsaved: dirty,
      look: this.look(),
      source: this.projectSource || undefined,
    }
    const data = await this.save()
    if (!data) return
    await writeProject({ ...meta, data })
    await this.refreshRecent()
  }

  /** stores edits not stored yet, now. called before the song is replaced and when the page is hidden. */
  async flushAutosave() {
    if (this.unstored) await this.persist()
  }

  /** the song was saved to a file: nothing is unsaved */
  markSaved() {
    this.set({ dirty: false })
    void this.persist()
  }

  /** opens a stored project */
  async openProject(id: string) {
    void this.flushAutosave()
    const rec = await readProject(id)
    if (!rec) {
      await deleteProject(id)
      await this.refreshRecent()
      return
    }
    this.importNotes = ''
    const request = ++this.requestId
    this.projectLoad = { id: request, project: rec.id, unsaved: rec.unsaved, look: rec.look }
    this.sourceLoad = rec.source ? { id: request, source: rec.source } : null
    this.pendingNames.set(request, rec.name)
    this.set({ loading: true, loadError: '', playing: false })
    const data = rec.data.slice().buffer
    this.send({ type: 'load', id: request, name: rec.name, data }, [data])
  }

  async removeProject(id: string) {
    if (id === this.projectId) this.projectId = ''
    await deleteProject(id)
    await this.refreshRecent()
  }

  /** back to the start screen. the song stays in the stored projects. */
  closeSong() {
    if (!this.state.song) return
    this.send({ type: 'stop' })
    void this.persist()
    this.projectId = ''
    this.songGen++
    this.orders.clear()
    this.set({ song: null, playing: false, dirty: false, selectedIns: -1, ins: null, insEditing: false, insPicker: null, loadError: '', warnings: '' })
  }

  private emitPosition() {
    for (const l of this.positionListeners) l()
  }

  private onWorker(msg: WorkerResponse) {
    switch (msg.type) {
      case 'ready':
        this.set({ status: 'ready', version: msg.version })
        break
      case 'fatal':
        this.set({ status: 'error', error: msg.message, playing: false })
        break
      case 'log':
        console.info('[furnace]', msg.text)
        break
      case 'loaded': {
        if (msg.id !== this.requestId) break
        this.songGen++
        this.orders.clear()
        this.pendingOrders.clear()
        this.position = { order: 0, row: 0, peaks: EMPTY_PEAKS }
        this.columns = buildColumns(msg.info)
        this.chanOffsets = channelOffsets(msg.info)
        this.fxTables.clear()
        this.cursorX = Math.min(this.cursorX, Math.max(0, this.columns.length - 1))
        this.selection = null
        this.nibble = false
        if (msg.id !== this.dirtyKeepId) this.cursorX = 0
        // another song or subsong: the history belongs to the one before
        this.undoStack = []
        this.redoStack = []
        this.songBefore = null
        this.set({
          song: msg.info,
          fileName: this.pendingNames.get(msg.id) ?? this.state.fileName,
          loading: false,
          loadError: '',
          warnings: [this.importNotes, msg.warnings].filter(Boolean).join('\n'),
          playing: false,
          muted: msg.info.channels.map((c) => c.muted !== 0),
          orders: msg.orders,
          selectedIns: -1,
          ins: null,
          insPicker: null,
          dirty: msg.id === this.dirtyKeepId ? this.state.dirty : this.importNotes !== '' || (this.projectLoad?.id === msg.id && this.projectLoad.unsaved),
        })
        this.pendingNames.clear()
        if (msg.id !== this.dirtyKeepId) {
          // another song: a stored project opened again, or a new project
          const stored = this.projectLoad?.id === msg.id ? this.projectLoad.project : ''
          const look = stored ? this.projectLoad?.look : undefined
          this.projectLoad = null
          // each song has its own cover: a project shows the one stored with it, any other song none.
          // the key is set first, so showing it does not count as the user changing it.
          if (look) {
            this.lookKey = JSON.stringify(look)
            applyCover(look.cover)
            updateSettings({ coverDim: look.coverDim, coverPixel: look.coverPixel, coverFit: look.coverFit })
          } else {
            this.lookKey = JSON.stringify({ ...this.look(), cover: null })
            applyCover(null)
          }
          // the same file opened again is the same project, not a second card. one with edits never
          // saved to a file is left alone: the file opens beside it.
          const again = stored || msg.id === this.freshId ? undefined : this.state.recent.find((item) => item.name === this.state.fileName && !item.unsaved)
          this.projectSource = this.sourceLoad?.id === msg.id ? this.sourceLoad.source : ''
          this.sourceLoad = null
          this.projectId = stored || again?.id || newProjectId()
          // an empty new song becomes a project with its first edit
          if (msg.id !== this.freshId) void this.persist()
        }
        this.emitPosition()
        break
      }
      case 'loadError':
        if (msg.id !== this.requestId) break
        this.pendingNames.clear()
        this.songGen++
        this.orders.clear()
        this.set({ song: null, loading: false, loadError: msg.message, playing: false })
        break
      case 'ins':
        if (msg.data && msg.data.index === this.state.selectedIns) this.set({ ins: msg.data })
        break
      case 'saved':
        this.saveResolvers.shift()?.(msg.data)
        break
      case 'info':
        this.set({ song: msg.info })
        break
      case 'sampleError':
        this.set({ loadError: msg.message })
        break
      case 'insStashed':
        this.set({
          song: msg.info,
          playing: false,
          // the engine loaded the song again: channel mutes are back to the file's
          muted: msg.info.channels.map((c) => c.muted !== 0),
          insPicker: msg.items.length > 0 ? { name: msg.name, items: msg.items } : null,
          loadError: msg.error
            ? `no instruments read from ${msg.name}: ${msg.error}`
            : msg.items.length === 0
              ? `no instruments read from ${msg.name}: it has none`
              : '',
        })
        break
      case 'insImported': {
        const first = msg.info.instrumentList.length - msg.added
        this.set({ song: msg.info, dirty: this.state.dirty || msg.added > 0 })
        if (msg.added > 0) this.selectInstrument(first)
        break
      }
      case 'songChanged': {
        // orders, pattern length or columns changed: cached pattern data no longer lines up
        this.songGen++
        this.orders.clear()
        this.pendingOrders.clear()
        this.columns = buildColumns(msg.info)
        this.chanOffsets = channelOffsets(msg.info)
        this.fxTables.clear()
        this.cursorX = Math.min(this.cursorX, Math.max(0, this.columns.length - 1))
        this.selection = null
        const sub = msg.info.subsongs[msg.info.curSubSong]
        const order = Math.max(0, Math.min((sub?.ordersLen ?? 1) - 1, msg.order < 0 ? this.position.order : msg.order))
        const jumped = msg.order >= 0 && order !== this.position.order
        this.position = { ...this.position, order, row: jumped ? 0 : Math.min(this.position.row, (sub?.patLen ?? 1) - 1) }
        // rows and orders may have moved: a loop range would point at the wrong place
        this.send({ type: 'loop', loop: null })
        this.set({ song: msg.info, orders: msg.orders, playing: false, dirty: true, loop: null })
        if (msg.resetUndo) {
          this.undoStack = []
          this.redoStack = []
        } else if (this.songBefore) {
          const after = this.songSnap()
          if (after) {
            this.undoStack.push({ before: this.songBefore, after })
            if (this.undoStack.length > 500) this.undoStack.shift()
            this.redoStack = []
          }
        }
        this.songBefore = null
        if (msg.selectIns !== undefined) this.selectInstrument(msg.selectIns)
        this.send({ type: 'seek', order })
        this.emitPosition()
        break
      }
      case 'rangeEnded': {
        // the engine is done, the output is still playing what it was given
        const token = ++this.rangeToken
        window.setTimeout(() => {
          if (token !== this.rangeToken || this.rangeReturn < 0) return
          // the cursor goes back where it was, so the selection is still the same rows
          this.set({ playing: false })
          this.position = { ...this.position, row: this.rangeReturn }
          this.rangeReturn = -1
          this.emitPosition()
        }, msg.tailMs)
        break
      }
      case 'insAdded':
        this.set({ song: msg.info, dirty: true })
        this.editInstrument(msg.index)
        break
      case 'exportProgress':
        if (msg.id === this.exportId) this.set({ exporting: `Rendering… ${Math.round(msg.seconds)} s` })
        break
      case 'exported': {
        if (msg.id !== this.exportId) break
        const resolve = this.exportResolve
        this.exportResolve = null
        this.set({ exporting: '' })
        resolve?.({ data: msg.data, error: msg.error })
        break
      }
      case 'fxTable':
        this.fxTables.set(msg.chan, msg.table)
        for (const resolve of this.fxWaiters.get(msg.chan) ?? []) resolve(msg.table)
        this.fxWaiters.delete(msg.chan)
        this.emitPosition()
        break
      case 'dump':
        this.dumpResolvers.get(msg.id)?.({ patterns: msg.patterns, instruments: msg.instruments })
        this.dumpResolvers.delete(msg.id)
        break
      case 'order':
        if (msg.gen !== this.songGen) break
        this.pendingOrders.delete(msg.data.order)
        this.orders.set(msg.data.order, msg.data)
        this.emitPosition()
        break
    }
  }

  subscribe = (listener: Listener) => {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  getState = () => this.state

  onPosition(listener: Listener) {
    this.positionListeners.add(listener)
    return () => {
      this.positionListeners.delete(listener)
    }
  }

  /** notes of the VGM import that produced the module being loaded */
  private importNotes = ''

  /** source: fingerprint of the file the user opened, when it is not `data` itself (an imported log) */
  load(name: string, data: ArrayBuffer, source = fingerprint(data)) {
    void this.flushAutosave()
    const id = ++this.requestId
    this.sourceLoad = { id, source }
    this.pendingNames.set(id, name)
    this.set({ loading: true, loadError: '', playing: false })
    this.send({ type: 'load', id, name, data }, [data])
  }

  /** replaces the song with an empty one for the chip. unsaved changes are lost: ask first. */
  newSong(chip: NewSongChip) {
    void this.flushAutosave()
    const id = ++this.requestId
    this.freshId = id
    this.importNotes = ''
    this.pendingNames.set(id, 'untitled.fur')
    this.set({ loading: true, loadError: '', playing: false })
    this.send({ type: 'new', id, chip })
  }

  /** order list and timing right now, for undo */
  private songSnap(): SongSnap | null {
    const sub = this.state.song?.subsongs[this.state.song.curSubSong]
    if (!sub) return null
    return { orders: this.state.orders.slice(), speeds: [...sub.speeds], hz: sub.hz, patLen: sub.patLen, hilightA: sub.hilightA, hilightB: sub.hilightB }
  }

  /** edits the order list at an order. playback stops. */
  orderOp(op: OrderOp, pos = this.position.order) {
    if (!this.state.song) return
    this.songBefore = this.songSnap()
    this.send({ type: 'orderOp', op, pos })
  }

  /** which pattern a channel plays at an order */
  setOrderPattern(chan: number, order: number, pattern: number) {
    if (!this.state.song) return
    this.songBefore = this.songSnap()
    this.send({ type: 'orderSet', chan, order, pattern: Math.max(0, Math.min(255, Math.round(pattern))) })
  }

  setSongText(which: 'name' | 'author', text: string) {
    if (!this.state.song) return
    this.send({ type: 'songText', which, text })
    this.set({ dirty: true })
  }

  /** speeds (ticks per row; several make a groove), tick rate, rows per pattern and the row colours. playback stops. */
  setSongTiming(patch: Partial<SongTiming>) {
    const sub = this.state.song?.subsongs[this.state.song.curSubSong]
    if (!sub) return
    const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))
    const speeds = (patch.speeds ?? sub.speeds).slice(0, 16).map((v) => clamp(Math.round(v), 1, 255))
    this.songBefore = this.songSnap()
    this.send({
      type: 'songTiming',
      speeds: speeds.length > 0 ? speeds : [6],
      hz: clamp(patch.hz ?? sub.hz, 1, 999),
      patLen: clamp(Math.round(patch.patLen ?? sub.patLen), 1, 256),
      hilightA: clamp(Math.round(patch.hilightA ?? sub.hilightA), 1, 255),
      hilightB: clamp(Math.round(patch.hilightB ?? sub.hilightB), 1, 255),
    })
  }

  /** effect columns of a channel, 1 to 8. hidden columns keep their data. */
  setEffectCols(chan: number, cols: number) {
    const cur = this.state.song?.channels[chan]?.effectCols
    const next = Math.max(1, Math.min(8, Math.round(cols)))
    if (cur === undefined || cur === next) return
    this.send({ type: 'fxCols', chan, cols: next })
  }

  /** removes an instrument; the engine renumbers the ones after it in the patterns. pattern undo is cleared. */
  deleteInstrument(index: number) {
    if (!this.state.song) return
    this.send({ type: 'insDel', index })
  }

  duplicateInstrument(index: number) {
    if (!this.state.song) return
    this.send({ type: 'insDup', index })
  }

  /** moves an instrument one place; patterns follow. pattern undo is cleared. */
  moveInstrument(index: number, dir: -1 | 1) {
    if (!this.state.song) return
    this.send({ type: 'insMove', index, dir })
  }

  addSubSong() {
    if (!this.state.song) return
    const id = ++this.requestId
    this.dirtyKeepId = id
    this.set({ playing: false, dirty: true })
    this.send({ type: 'subsongAdd', id })
  }

  removeSubSong(index: number) {
    if (!this.state.song || this.state.song.subsongs.length <= 1) return
    const id = ++this.requestId
    this.dirtyKeepId = id
    this.set({ playing: false, dirty: true })
    this.send({ type: 'subsongRemove', id, index })
  }

  setSubSongName(index: number, name: string) {
    if (!this.state.song) return
    this.send({ type: 'subsongName', index, name })
    this.set({ dirty: true })
  }

  /** adds an instrument of a type at the end of the list and selects it */
  addInstrument(type: number) {
    if (!this.state.song) return
    this.send({ type: 'insAdd', insType: type })
  }

  /**
   * reads the instruments of another song so the user can pick which to add (state.insPicker).
   * a VGM / S98 log is transcribed first, so its FM patches and SSG envelopes come as instruments.
   */
  async readInstruments(file: File) {
    if (!this.state.song) return
    this.set({ loadError: '', playing: false, insPicker: null })
    try {
      let data = await file.arrayBuffer()
      if (isRegisterLog(file.name)) data = (await importRegisterLog(file.name, data)).data
      this.send({ type: 'insStash', name: file.name, data }, [data])
    } catch (err) {
      this.set({ loadError: `no instruments read from ${file.name}: ${err instanceof Error ? err.message : String(err)}` })
    }
  }

  /** adds the picked instruments (indices into state.insPicker.items) to the end of the list */
  takeInstruments(indices: number[]) {
    this.set({ insPicker: null })
    this.send(indices.length > 0 ? { type: 'insTake', indices } : { type: 'insStashClear' })
  }

  /** a file already open as a project opens that project (with the edits made to it), not a second card */
  private openAgain(source: string): boolean {
    const known = this.state.recent.find((item) => item.source === source)
    if (!known) return false
    void this.openProject(known.id)
    return true
  }

  async loadFile(file: File) {
    const data = await file.arrayBuffer()
    const source = fingerprint(data)
    if (this.openAgain(source)) return
    if (!isRegisterLog(file.name)) {
      this.importNotes = ''
      this.load(file.name, data, source)
      return
    }
    // VGM / S98 register log: transcribe it to a Furnace module first
    this.set({ loading: true, loadError: '', playing: false })
    try {
      const imported = await importRegisterLog(file.name, data)
      this.importNotes = imported.notes.join('\n')
      this.load(imported.name, imported.data, source)
    } catch (err) {
      this.set({ loading: false, loadError: `could not import ${file.name}: ${err instanceof Error ? err.message : String(err)}` })
    }
  }

  async loadUrl(url: string, name: string) {
    this.importNotes = ''
    this.set({ loading: true, loadError: '' })
    try {
      const res = await fetch(url)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)
      const data = await res.arrayBuffer()
      const source = fingerprint(data)
      if (this.openAgain(source)) {
        this.set({ loading: false })
        return
      }
      if (isRegisterLog(name)) {
        // VGM / S98 register log: transcribe it to a Furnace module first
        const imported = await importRegisterLog(name, data)
        this.importNotes = imported.notes.join('\n')
        this.load(imported.name, imported.data, source)
        return
      }
      this.load(name, data, source)
    } catch (err) {
      this.set({ loading: false, loadError: `could not fetch ${name}: ${String(err)}` })
    }
  }

  /**
   * Offline rendering (`pnpm video`): the audio output goes quiet and the song only moves when
   * `step` is called, so a video can be built frame by frame, however long each frame takes.
   */
  setOffline(on: boolean) {
    this.node?.port.postMessage({ type: 'offline', on })
  }

  /** the song's sample rate */
  get sampleRate(): number {
    return this.audio.sampleRate
  }

  /** moves the song on by `frames` samples and gives their audio; null when the engine has not rendered that far yet */
  step(frames: number): Promise<{ l: Float32Array; r: Float32Array } | null> {
    const id = ++this.stepId
    return new Promise((resolve) => {
      this.stepResolvers.set(id, resolve)
      this.node?.port.postMessage({ type: 'step', id, frames })
    })
  }

  /** the song's audio as a stream, for a recording; `release` when done with it */
  captureAudio(): { stream: MediaStream; release: () => void } {
    const out = this.audio.createMediaStreamDestination()
    this.gain.connect(out)
    return { stream: out.stream, release: () => this.gain.disconnect(out) }
  }

  play() {
    this.rangeToken++
    this.rangeReturn = -1
    if (!this.state.song) return
    void this.audio.resume()
    const loop = this.state.loop
    this.send({ type: 'seek', order: loop && !loop.whole ? loop.order : this.position.order })
    this.send({ type: 'play' })
    this.set({ playing: true })
  }

  stop() {
    this.rangeToken++
    this.rangeReturn = -1
    this.send({ type: 'stop' })
    this.set({ playing: false })
    this.position = { ...this.position, peaks: EMPTY_PEAKS }
    this.emitPosition()
  }

  toggle() {
    if (this.state.playing) this.stop()
    else this.play()
  }

  /** the engine's description of an effect on a channel; '' until it has been fetched or when the effect does nothing there */
  effectDesc(chan: number, effect: number): string {
    const table = this.fxTables.get(chan)
    if (table === undefined) {
      this.fxTables.set(chan, null)
      this.send({ type: 'fxTable', chan })
    }
    return table?.[effect] ?? ''
  }

  /** channel the cursor is in */
  cursorChannel(): number {
    return this.columns[this.cursorX]?.chan ?? 0
  }

  /** the effects a channel knows, as the engine describes them ("04xy: Vibrato…"), by code */
  async effectList(chan: number): Promise<{ code: number; desc: string }[]> {
    this.effectDesc(chan, 0)
    const table =
      this.fxTables.get(chan) ??
      (await new Promise<string[]>((resolve) => this.fxWaiters.set(chan, [...(this.fxWaiters.get(chan) ?? []), resolve])))
    return table.flatMap((desc, code) => (desc && !/^invalid/i.test(desc) ? [{ code, desc }] : []))
  }

  /**
   * writes an effect at the cursor's row: in the effect column the cursor is on, else in the
   * channel's first free one. The cursor moves to its value and edit mode comes on, ready for the digits.
   */
  insertEffect(code: number) {
    const col = this.columns[this.cursorX]
    const chanInfo = col && this.state.song?.channels[col.chan]
    if (!col || !chanInfo) return
    const row = this.position.row
    let data = col.kind === 'fx' ? col.data : col.kind === 'fxv' ? col.data - 1 : -1
    if (data < 0) {
      data = 4
      for (let k = 0; k < chanInfo.effectCols; k++) {
        if (this.cell(row, col.chan, 4 + k * 2) < 0) {
          data = 4 + k * 2
          break
        }
      }
    }
    const changes: CellChange[] = [{ chan: col.chan, row, col: data, value: code }]
    if (this.cell(row, col.chan, data + 1) < 0) changes.push({ chan: col.chan, row, col: data + 1, value: 0 })
    this.apply(changes)
    // the value is typed next: that needs edit mode
    if (!this.state.editMode) this.set({ editMode: true })
    const at = this.columns.findIndex((c) => c.chan === col.chan && c.kind === 'fxv' && c.data === data + 1)
    if (at >= 0) this.cursorX = at
    this.selection = null
    this.nibble = false
    this.emitPosition()
  }

  /** value of the cell under the cursor (`col` as in the pattern data), -1 when empty or not loaded */
  cursorCell(col: number): number {
    const chan = this.columns[this.cursorX]?.chan ?? 0
    return this.cell(this.position.row, chan, col)
  }

  /** the selected rows as a range of the current order, null when nothing is selected */
  selectedRows(): RowRange | null {
    if (!this.selection) return null
    const { row0, row1 } = this.selectionRect()
    return { order: this.position.order, from: row0, to: row1 }
  }

  /** plays the selected rows once (the cursor's row when nothing is selected) and stops */
  playSelection() {
    if (!this.state.song) return
    const { row0, row1 } = this.selectionRect()
    void this.audio.resume()
    this.rangeToken++
    this.rangeReturn = this.position.row
    this.send({ type: 'playRange', order: this.position.order, from: row0, to: row1 })
    this.set({ playing: true })
  }

  /** keeps playback in the current pattern (`pattern`), in the selected rows (`selection`), or lets it run on (`off`) */
  setLoop(mode: 'off' | 'pattern' | 'selection') {
    const sub = this.state.song?.subsongs[this.state.song.curSubSong]
    if (!sub) return
    let loop: LoopRange | null = null
    if (mode === 'pattern') loop = { order: this.position.order, from: 0, to: sub.patLen - 1, whole: true }
    else if (mode === 'selection') {
      const { row0, row1 } = this.selectionRect()
      loop = { order: this.position.order, from: row0, to: row1, whole: false }
    }
    this.applyLoop(loop)
  }

  private applyLoop(loop: LoopRange | null) {
    this.send({ type: 'loop', loop })
    this.set({ loop })
    if (this.state.playing && loop) {
      // start over inside the range
      this.send({ type: 'seek', order: loop.order })
      this.send({ type: 'play' })
    }
  }

  seek(order: number) {
    const sub = this.state.song?.subsongs[this.state.song.curSubSong]
    if (!sub) return
    const clamped = Math.max(0, Math.min(sub.ordersLen - 1, order))
    this.position = { ...this.position, order: clamped, row: 0 }
    this.send({ type: 'seek', order: clamped })
    this.emitPosition()
  }

  setMute(chan: number, mute: boolean) {
    const muted = this.state.muted.slice()
    muted[chan] = mute
    this.send({ type: 'mute', chan, mute })
    this.set({ muted })
  }

  /** solo a channel, or unmute everything if it is already the only one audible */
  solo(chan: number) {
    const alreadySolo = this.state.muted.every((m, i) => (i === chan ? !m : m))
    const muted = this.state.muted.map((_, i) => (alreadySolo ? false : i !== chan))
    muted.forEach((mute, i) => {
      if (mute !== this.state.muted[i]) this.send({ type: 'mute', chan: i, mute })
    })
    this.set({ muted })
  }

  setSubSong(index: number) {
    const id = ++this.requestId
    this.dirtyKeepId = id
    this.set({ playing: false })
    this.send({ type: 'subsong', id, index })
  }

  /** selects an instrument and opens its editor */
  editInstrument(index: number) {
    this.selectInstrument(index)
    this.set({ insEditing: index >= 0 })
  }

  closeInstrumentEditor() {
    this.set({ insEditing: false })
  }

  selectInstrument(index: number) {
    if (index < 0) {
      this.set({ selectedIns: -1, ins: null, insEditing: false })
      return
    }
    this.set({ selectedIns: index, ins: this.state.ins?.index === index ? this.state.ins : null })
    this.send({ type: 'ins', index })
  }

  setFmParam(name: FmGlobalParam, value: number) {
    const ins = this.state.ins
    if (!ins) return
    this.send({ type: 'insParam', index: ins.index, op: -1, name, value })
    this.set({ ins: { ...ins, fm: { ...ins.fm, [name]: value } }, dirty: true })
  }

  setOpParam(op: number, name: FmOperatorParam, value: number) {
    const ins = this.state.ins
    if (!ins) return
    this.send({ type: 'insParam', index: ins.index, op, name, value })
    const ops = ins.fm.op.map((o, i) => (i === op ? { ...o, [name]: value } : o))
    this.set({ ins: { ...ins, fm: { ...ins.fm, op: ops } }, dirty: true })
  }

  setMacro(macro: MacroData) {
    const ins = this.state.ins
    if (!ins) return
    const len = Math.min(255, macro.val.length)
    const clean: MacroData = {
      ...macro,
      len,
      val: macro.val.slice(0, len),
      loop: macro.loop < len ? macro.loop : 255,
      rel: macro.rel < len ? macro.rel : 255,
    }
    this.send({ type: 'insMacro', index: ins.index, macro: clean })
    this.set({ ins: { ...ins, macros: ins.macros.map((m) => (m.type === clean.type ? clean : m)) }, dirty: true })
  }

  /** the sample a sample instrument plays, -1 for none */
  setInsSample(sample: number) {
    const ins = this.state.ins
    if (!ins) return
    this.send({ type: 'insParam', index: ins.index, op: -1, name: 'sample', value: sample })
    this.set({ ins: { ...ins, sample }, dirty: true })
  }

  // ---- samples ----

  /**
   * adds an audio file (anything the browser decodes: WAV, MP3, OGG, FLAC…) as a sample, mixed to
   * mono at `rate`. on a chip with sample memory an ADPCM-B instrument that plays it is added too.
   */
  async importSample(file: File, rate: number) {
    const song = this.state.song
    if (!song) return
    this.set({ loadError: '' })
    try {
      const pcm = await decodeSample(await file.arrayBuffer(), rate)
      // ADPCM-B holds two samples in a byte
      const room = song.sampleMemCap > 0 ? (song.sampleMemCap - song.sampleMemUsed) * 2 : 16777215
      if (pcm.length > room) {
        const need = (pcm.length / rate).toFixed(1)
        throw new Error(`it lasts ${need} s at ${rate} Hz, the sample memory has room for ${(Math.max(0, room) / rate).toFixed(1)} s. Pick a lower rate or a shorter sample.`)
      }
      const name = file.name.replace(/\.[^.]+$/, '').slice(0, 64)
      this.send({ type: 'sampleAdd', name, rate, pcm, insType: song.sampleMemCap > 0 ? 38 : -1 }, [pcm.buffer])
      this.set({ dirty: true })
    } catch (err) {
      this.set({ loadError: `could not add sample ${file.name}: ${err instanceof Error ? err.message : String(err)}` })
    }
  }

  /** removes a sample; instruments that played it play none */
  deleteSample(index: number) {
    if (!this.state.song) return
    this.send({ type: 'sampleDel', index })
    // the open instrument may have pointed at it, or at one after it
    if (this.state.selectedIns >= 0) this.send({ type: 'ins', index: this.state.selectedIns })
    this.set({ dirty: true })
  }

  setSample(index: number, patch: { name?: string; rate?: number; loop?: boolean }) {
    if (!this.state.song) return
    const rate = patch.rate === undefined ? undefined : Math.max(1000, Math.min(96000, Math.round(patch.rate)))
    this.send({ type: 'sampleSet', index, ...patch, rate })
    this.set({ dirty: true })
  }

  /** plays a sample as recorded (not through the chip). -1 stops. */
  previewSample(index: number) {
    void this.audio.resume()
    this.send({ type: 'samplePreview', index })
  }

  setInstrumentName(name: string) {
    const { ins, song } = this.state
    if (!ins || !song) return
    this.send({ type: 'insName', index: ins.index, name })
    const instrumentList = song.instrumentList.map((item, i) => (i === ins.index ? { ...item, name } : item))
    this.set({ ins: { ...ins, name }, song: { ...song, instrumentList }, dirty: true })
  }

  /** instrument used for note entry and preview */
  get currentIns(): number {
    const count = this.state.song?.instrumentList.length ?? 0
    if (count === 0) return -1
    return this.state.selectedIns >= 0 ? this.state.selectedIns : 0
  }

  noteOn(note: number) {
    if (this.currentIns < 0) return
    void this.audio.resume()
    this.send({ type: 'noteOn', ins: this.currentIns, note })
  }

  noteOff(note: number) {
    this.send({ type: 'noteOff', note })
  }

  // ---- transport extras ----

  playFromStart() {
    this.rangeToken++
    this.rangeReturn = -1
    if (!this.state.song) return
    this.position = { ...this.position, order: 0, row: 0 }
    this.emitPosition()
    this.play()
  }

  playFromCursor() {
    this.rangeToken++
    this.rangeReturn = -1
    if (!this.state.song) return
    void this.audio.resume()
    this.send({ type: 'playRow', order: this.position.order, row: this.position.row })
    this.set({ playing: true })
  }

  panic() {
    this.heldKeys.clear()
    this.send({ type: 'panic' })
    this.set({ playing: false })
    this.position = { ...this.position, peaks: EMPTY_PEAKS }
    this.emitPosition()
  }

  // ---- edit state ----

  toggleEdit() {
    this.nibble = false
    this.set({ editMode: !this.state.editMode })
  }

  setOctave(octave: number) {
    this.set({ octave: Math.max(-5, Math.min(9, octave)) })
  }

  setEditStep(step: number) {
    this.set({ editStep: Math.max(0, Math.min(64, step)) })
  }

  /** select the next / previous instrument for note entry */
  stepInstrument(delta: number) {
    const count = this.state.song?.instrumentList.length ?? 0
    if (count === 0) return
    this.selectInstrument(Math.max(0, Math.min(count - 1, this.currentIns + delta)))
  }

  // ---- cursor ----

  private get sub() {
    const song = this.state.song
    return song ? song.subsongs[song.curSubSong] : undefined
  }

  private touchCursor() {
    this.nibble = false
    this.emitPosition()
  }

  /** move the cursor to a row, crossing into the neighbouring orders */
  private setRow(row: number) {
    const sub = this.sub
    if (!sub || this.state.playing) return
    let order = this.position.order
    if (row < 0) {
      if (order > 0) {
        order--
        row += sub.patLen
      } else row = 0
    } else if (row >= sub.patLen) {
      if (order < sub.ordersLen - 1) {
        order++
        row -= sub.patLen
      } else row = sub.patLen - 1
    }
    row = Math.max(0, Math.min(sub.patLen - 1, row))
    if (order !== this.position.order) {
      this.selection = null
      this.send({ type: 'seek', order })
    }
    this.position = { ...this.position, order, row }
  }

  moveCursor(dx: number, dy: number, select = false) {
    if (this.columns.length === 0) return
    if (select) this.selection ??= { x: this.cursorX, row: this.position.row }
    else this.selection = null
    this.cursorX = Math.max(0, Math.min(this.columns.length - 1, this.cursorX + dx))
    if (dy !== 0) {
      if (select) {
        const sub = this.sub
        if (sub && !this.state.playing) {
          this.position = { ...this.position, row: Math.max(0, Math.min(sub.patLen - 1, this.position.row + dy)) }
        }
      } else this.setRow(this.position.row + dy)
    }
    this.touchCursor()
  }

  /** jump to the first column of the next / previous channel */
  moveChannel(delta: number) {
    const chan = this.columns[this.cursorX]?.chan ?? 0
    const target = Math.max(0, Math.min((this.state.song?.channels.length ?? 1) - 1, chan + delta))
    const x = this.columns.findIndex((c) => c.chan === target)
    if (x >= 0) this.cursorX = x
    this.selection = null
    this.touchCursor()
  }

  /** selects a whole row across every channel; with `extend`, all rows from the selection's first row to this one */
  selectRows(row: number, extend = false) {
    const sub = this.sub
    if (!sub || this.columns.length === 0 || this.state.playing) return
    const target = Math.max(0, Math.min(sub.patLen - 1, row))
    // anchor on the last column, cursor on the first: the whole row is covered and the view stays at the left
    this.selection = { x: this.columns.length - 1, row: extend ? (this.selection?.row ?? this.position.row) : target }
    this.cursorX = 0
    this.position = { ...this.position, row: target }
    this.touchCursor()
  }

  setCursor(x: number, row: number, select = false) {
    const sub = this.sub
    if (!sub || this.columns.length === 0) return
    if (select) this.selection ??= { x: this.cursorX, row: this.position.row }
    else this.selection = null
    this.cursorX = Math.max(0, Math.min(this.columns.length - 1, x))
    if (!this.state.playing) this.position = { ...this.position, row: Math.max(0, Math.min(sub.patLen - 1, row)) }
    this.touchCursor()
  }

  cursorHome(end: boolean) {
    const sub = this.sub
    if (!sub || this.state.playing) return
    this.selection = null
    this.position = { ...this.position, row: end ? sub.patLen - 1 : 0 }
    this.touchCursor()
  }

  selectAll() {
    const sub = this.sub
    if (!sub || this.columns.length === 0 || this.state.playing) return
    this.selection = { x: 0, row: 0 }
    this.cursorX = this.columns.length - 1
    this.position = { ...this.position, row: sub.patLen - 1 }
    this.touchCursor()
  }

  clearSelection() {
    this.selection = null
    this.touchCursor()
  }

  /** selected block, or the single cell under the cursor */
  selectionRect(): { x0: number; x1: number; row0: number; row1: number } {
    const a = this.selection ?? { x: this.cursorX, row: this.position.row }
    return {
      x0: Math.min(a.x, this.cursorX),
      x1: Math.max(a.x, this.cursorX),
      row0: Math.min(a.row, this.position.row),
      row1: Math.max(a.row, this.position.row),
    }
  }

  // ---- pattern data ----

  private cell(row: number, chan: number, col: number): number {
    const data = this.orders.get(this.position.order)
    if (!data) return col === 0 || col === 1 ? 0 : -1
    return data.data[row * data.rowLen + (this.chanOffsets[chan] ?? 0) + col] ?? -1
  }

  /** writes cells of the current order: engine, local cache and undo history */
  private apply(changes: CellChange[], record = true) {
    const order = this.position.order
    const data = this.orders.get(order)
    if (!data || changes.length === 0) return
    const cells: UndoCell[] = []
    for (const change of changes) {
      const index = change.row * data.rowLen + (this.chanOffsets[change.chan] ?? 0) + change.col
      const old = data.data[index] ?? -1
      if (old === change.value) continue
      data.data[index] = change.value
      cells.push({ ...change, old })
    }
    if (cells.length === 0) return
    this.send({ type: 'patSet', order, cells })
    // other orders may share the edited patterns
    for (const key of [...this.orders.keys()]) if (key !== order) this.orders.delete(key)
    if (record) {
      this.undoStack.push({ order, cells })
      if (this.undoStack.length > 500) this.undoStack.shift()
      this.redoStack = []
    }
    if (this.state.dirty) this.touch()
    else this.set({ dirty: true })
    this.emitPosition()
  }

  private replay(entry: CellUndo, useOld: boolean) {
    if (entry.order !== this.position.order) {
      if (this.state.playing) this.stop()
      this.seek(entry.order)
      // the order's data may not be cached yet; write straight to the engine
      this.send({
        type: 'patSet',
        order: entry.order,
        cells: entry.cells.map((c) => ({ ...c, value: useOld ? c.old : c.value })),
      })
      this.orders.clear()
      this.emitPosition()
      return
    }
    this.apply(
      entry.cells.map((c) => ({ chan: c.chan, row: c.row, col: c.col, value: useOld ? c.old : c.value })),
      false,
    )
  }

  undo() {
    const entry = this.undoStack.pop()
    if (!entry) return
    this.redoStack.push(entry)
    if ('cells' in entry) this.replay(entry, true)
    else this.restoreSong(entry.before)
  }

  redo() {
    const entry = this.redoStack.pop()
    if (!entry) return
    this.undoStack.push(entry)
    if ('cells' in entry) this.replay(entry, false)
    else this.restoreSong(entry.after)
  }

  /** puts back an order list and timing (undo / redo of a song-level change) */
  private restoreSong(snap: SongSnap) {
    this.songBefore = null
    this.send({ type: 'songRestore', ...snap, orders: snap.orders.slice() })
  }

  private advance() {
    if (!this.state.playing && this.state.editStep > 0) this.setRow(this.position.row + this.state.editStep)
    this.emitPosition()
  }

  /** values that make a column empty */
  private emptyOf(col: Column): CellChange[] {
    const row = this.position.row
    if (col.kind === 'note') {
      return [
        { chan: col.chan, row, col: 0, value: 0 },
        { chan: col.chan, row, col: 1, value: 0 },
      ]
    }
    return [{ chan: col.chan, row, col: col.data, value: -1 }]
  }

  /**
   * note entry (Furnace semantics). value: 0-99 = semitone relative to the current octave,
   * 100 = note off, 101 = note off + release, 102 = macro release.
   */
  inputNote(value: number) {
    const col = this.columns[this.cursorX]
    if (!col || col.kind !== 'note') return
    const row = this.position.row
    const chan = col.chan
    if (value >= 100) {
      this.apply([
        { chan, row, col: 0, value },
        { chan, row, col: 1, value: 0 },
      ])
    } else {
      const num = value + this.state.octave * 12
      if (num < -60 || num >= 120) return
      let note = ((num % 12) + 12) % 12
      let octave = Math.floor(num / 12)
      if (note === 0) {
        note = 12
        octave--
      }
      const changes: CellChange[] = [
        { chan, row, col: 0, value: note },
        { chan, row, col: 1, value: octave & 0xff },
      ]
      if (this.currentIns >= 0) changes.push({ chan, row, col: 2, value: this.currentIns })
      this.apply(changes)
    }
    this.nibble = false
    this.advance()
  }

  /** hex digit entry on instrument / volume / effect columns */
  inputHex(digit: number) {
    const col = this.columns[this.cursorX]
    const song = this.state.song
    if (!col || !song || col.kind === 'note') return
    const row = this.position.row
    const current = Math.max(0, this.cell(row, col.chan, col.data))
    let value = this.nibble ? ((current << 4) | digit) & 0xff : digit
    let twoDigits = true
    if (col.kind === 'ins') {
      const count = song.instrumentList.length
      if (count === 0) return
      if (value >= count) value = Math.min(value & 0x0f, count - 1)
      twoDigits = count >= 16
    } else if (col.kind === 'vol') {
      const maxVol = song.channels[col.chan]?.maxVol ?? 127
      twoDigits = maxVol >= 16
      if (this.nibble || !twoDigits) value = Math.min(value, maxVol)
    }
    this.apply([{ chan: col.chan, row, col: col.data, value }])
    if (twoDigits && !this.nibble) {
      this.nibble = true
      return
    }
    this.nibble = false
    this.advance()
  }

  /** clear the selection, or the cell under the cursor (then advance) */
  deleteCells() {
    const rect = this.selectionRect()
    const changes: CellChange[] = []
    for (let x = rect.x0; x <= rect.x1; x++) {
      const col = this.columns[x]
      if (!col) continue
      for (let row = rect.row0; row <= rect.row1; row++) {
        for (const change of this.emptyOf(col)) changes.push({ ...change, row })
      }
    }
    this.apply(changes)
    if (!this.selection) this.advance()
  }

  /** shift the cursor's channel up (pull delete) or down (insert) from the cursor row */
  shiftRows(direction: 'pull' | 'insert') {
    const sub = this.sub
    const col = this.columns[this.cursorX]
    const song = this.state.song
    if (!sub || !col || !song || this.state.playing) return
    const chan = col.chan
    const width = 4 + (song.channels[chan]?.effectCols ?? 1) * 2
    const empty = (c: number) => (c < 2 ? 0 : -1)
    const changes: CellChange[] = []
    if (direction === 'pull') {
      if (this.position.row === 0) return
      const start = this.position.row - 1
      for (let row = start; row < sub.patLen; row++) {
        for (let c = 0; c < width; c++) {
          changes.push({ chan, row, col: c, value: row + 1 < sub.patLen ? this.cell(row + 1, chan, c) : empty(c) })
        }
      }
      this.apply(changes)
      this.setRow(start)
    } else {
      for (let row = sub.patLen - 1; row >= this.position.row; row--) {
        for (let c = 0; c < width; c++) {
          changes.push({ chan, row, col: c, value: row > this.position.row ? this.cell(row - 1, chan, c) : empty(c) })
        }
      }
      this.apply(changes)
    }
    this.emitPosition()
  }

  /** transpose notes (semitones) in the selection or under the cursor */
  transpose(amount: number) {
    const rect = this.selectionRect()
    const changes: CellChange[] = []
    for (let x = rect.x0; x <= rect.x1; x++) {
      const col = this.columns[x]
      if (!col || col.kind !== 'note') continue
      for (let row = rect.row0; row <= rect.row1; row++) {
        const note = this.cell(row, col.chan, 0)
        const octave = (this.cell(row, col.chan, 1) << 24) >> 24
        if (note < 1 || note > 12) continue
        const num = Math.max(-60, Math.min(119, note + octave * 12 + amount))
        let n = ((num % 12) + 12) % 12
        let o = Math.floor(num / 12)
        if (n === 0) {
          n = 12
          o--
        }
        changes.push({ chan: col.chan, row, col: 0, value: n }, { chan: col.chan, row, col: 1, value: o & 0xff })
      }
    }
    this.apply(changes)
  }

  /** add to instrument / volume / effect values in the selection or under the cursor */
  changeValues(amount: number) {
    const rect = this.selectionRect()
    const changes: CellChange[] = []
    for (let x = rect.x0; x <= rect.x1; x++) {
      const col = this.columns[x]
      if (!col || col.kind === 'note') continue
      for (let row = rect.row0; row <= rect.row1; row++) {
        const value = this.cell(row, col.chan, col.data)
        if (value < 0) continue
        changes.push({ chan: col.chan, row, col: col.data, value: Math.max(0, Math.min(255, value + amount)) })
      }
    }
    this.apply(changes)
  }

  copy() {
    const rect = this.selectionRect()
    const cols = this.columns.slice(rect.x0, rect.x1 + 1)
    const rows: number[][][] = []
    for (let row = rect.row0; row <= rect.row1; row++) {
      rows.push(
        cols.map((col) =>
          col.kind === 'note' ? [this.cell(row, col.chan, 0), this.cell(row, col.chan, 1)] : [this.cell(row, col.chan, col.data)],
        ),
      )
    }
    this.clipboard = { kinds: cols.map((c) => c.kind), rows }
  }

  cut() {
    this.copy()
    const hadSelection = this.selection !== null
    this.selection ??= { x: this.cursorX, row: this.position.row }
    this.deleteCells()
    if (!hadSelection) this.selection = null
    this.emitPosition()
  }

  /** paste at the cursor; `mix` only fills empty cells */
  paste(mix = false) {
    const clip = this.clipboard
    const sub = this.sub
    if (!clip || !sub) return
    const changes: CellChange[] = []
    clip.rows.forEach((cells, dy) => {
      const row = this.position.row + dy
      if (row >= sub.patLen) return
      cells.forEach((values, dx) => {
        const col = this.columns[this.cursorX + dx]
        // only paste onto columns of the same kind (note onto note, effect onto effect...)
        if (!col || col.kind !== clip.kinds[dx]) return
        if (col.kind === 'note') {
          const empty = this.cell(row, col.chan, 0) === 0 && this.cell(row, col.chan, 1) === 0
          if (mix && !empty) return
          if (mix && values[0] === 0 && values[1] === 0) return
          changes.push({ chan: col.chan, row, col: 0, value: values[0] ?? 0 }, { chan: col.chan, row, col: 1, value: values[1] ?? 0 })
        } else {
          if (mix && (this.cell(row, col.chan, col.data) >= 0 || (values[0] ?? -1) < 0)) return
          changes.push({ chan: col.chan, row, col: col.data, value: values[0] ?? -1 })
        }
      })
    })
    this.apply(changes)
  }

  // ---- computer keyboard as piano ----

  /** returns false if the key is already held */
  keyNoteOn(code: string, value: number): boolean {
    if (this.heldKeys.has(code)) return false
    const note = value + this.state.octave * 12
    if (note < 0 || note >= 120) return true
    this.heldKeys.set(code, note)
    this.noteOn(note)
    return true
  }

  keyNoteOff(code: string) {
    const note = this.heldKeys.get(code)
    if (note === undefined) return
    this.heldKeys.delete(code)
    this.noteOff(note)
  }

  releaseAllKeys() {
    for (const code of [...this.heldKeys.keys()]) this.keyNoteOff(code)
  }

  muteAll(mute: boolean) {
    const muted = this.state.muted.map(() => mute)
    muted.forEach((m, i) => {
      if (m !== this.state.muted[i]) this.send({ type: 'mute', chan: i, mute: m })
    })
    this.set({ muted })
  }

  // ---- chips, instrument type, exports ----

  setChipMix(index: number, patch: { vol?: number; pan?: number; panFR?: number }) {
    const song = this.state.song
    const chip = song?.chips[index]
    if (!song || !chip) return
    const next = { ...chip, ...patch }
    this.send({ type: 'chipMix', index, vol: next.vol, pan: next.pan, panFR: next.panFR })
    this.set({ song: { ...song, chips: song.chips.map((c, i) => (i === index ? next : c)) }, dirty: true })
  }

  setChipFlags(index: number, flags: string) {
    const song = this.state.song
    const chip = song?.chips[index]
    if (!song || !chip) return
    const text = flags.endsWith('\n') || flags === '' ? flags : `${flags}\n`
    this.send({ type: 'chipFlags', index, flags: text })
    this.set({ song: { ...song, chips: song.chips.map((c, i) => (i === index ? { ...c, flags: text } : c)) }, dirty: true })
  }

  setInstrumentType(type: number) {
    const { ins, song } = this.state
    if (!ins || !song) return
    this.send({ type: 'insType', index: ins.index, insType: type })
    const instrumentList = song.instrumentList.map((item, i) => (i === ins.index ? { ...item, type } : item))
    this.set({ ins: { ...ins, type }, song: { ...song, instrumentList }, dirty: true })
  }

  /** exports the song. playback stops. WAV is rendered offline and can take a while. */
  export(format: ExportFormat, loops = 0, rows?: RowRange): Promise<ExportResult> {
    if (this.exportResolve) return Promise.resolve({ data: null, error: 'another export is running' })
    const id = ++this.exportId
    this.heldKeys.clear()
    this.set({ playing: false, exporting: format === 'wav' ? 'Rendering…' : 'Exporting…' })
    return new Promise((resolve) => {
      this.exportResolve = resolve
      this.send({ type: 'export', id, format, loops, rows })
    })
  }

  /** every order's pattern data and every instrument of the song, as the engine has them now */
  dump(): Promise<SongDump> {
    const id = ++this.dumpId
    return new Promise((resolve) => {
      this.dumpResolvers.set(id, resolve)
      this.send({ type: 'dump', id })
    })
  }

  /** serializes the (possibly edited) song as a .fur file */
  save(): Promise<Uint8Array | null> {
    return new Promise((resolve) => {
      this.saveResolvers.push(resolve)
      this.send({ type: 'save' })
    })
  }

  /** returns cached pattern data of an order, requesting it from the engine if missing */
  getOrderData(order: number): OrderData | undefined {
    const cached = this.orders.get(order)
    if (cached || !this.state.song || this.pendingOrders.has(order)) return cached
    this.pendingOrders.add(order)
    this.send({ type: 'order', gen: this.songGen, order })
    return undefined
  }
}

/** decodes an audio file to mono 16-bit PCM at a sample rate */
async function decodeSample(data: ArrayBuffer, rate: number): Promise<Int16Array> {
  // decoding in a context of the wanted rate resamples to it
  const audio = await new OfflineAudioContext(1, 1, rate).decodeAudioData(data)
  const chans = Array.from({ length: audio.numberOfChannels }, (_, i) => audio.getChannelData(i))
  if (audio.length === 0 || chans.length === 0) throw new Error('it has no audio')
  const pcm = new Int16Array(audio.length)
  for (let i = 0; i < pcm.length; i++) {
    let sum = 0
    for (const chan of chans) sum += chan[i] ?? 0
    pcm[i] = Math.max(-32768, Math.min(32767, Math.round((sum / chans.length) * 32767)))
  }
  return pcm
}

let instance: FurnacePlayer | null = null

export function getPlayer(): FurnacePlayer {
  if (!instance) {
    instance = new FurnacePlayer()
    // dev server only: the player on the console, for debugging and browser tests
    if (import.meta.env.DEV) (window as unknown as { kiln?: FurnacePlayer }).kiln = instance
  }
  return instance
}
