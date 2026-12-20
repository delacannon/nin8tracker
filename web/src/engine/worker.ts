/// <reference lib="webworker" />
// Furnace Web engine worker: owns the wasm engine, renders audio ahead of
// playback and streams it to the audio worklet through a MessagePort.
import createFurnaceModule, { type FurnaceModule } from './wasm/furnace.js'
import type { InstrumentData, OrderData, SongInfo, StashedInstrument, WorkerRequest, WorkerResponse, WorkletInput } from './types'

const CHUNK = 1024
const ctx = self as unknown as DedicatedWorkerGlobalScope

let M: FurnaceModule | null = null
let port: MessagePort | null = null
let rate = 48000
let playing = false
/** the user's loop setting; playing a range once borrows the engine's repeat flag */
let loopOn = false
/** rows playback is kept in, when the user loops a selection */
let loopRows: { order: number; from: number; to: number } | null = null
/** rows to play once and then stop */
let onceRows: { order: number; from: number; to: number } | null = null
/** smaller chunks while looping rows, so the jump back lands within a few ms of the last row's end */
const LOOP_CHUNK = 128
let gen = 0
let queued = 0
let info: SongInfo | null = null
let aheadMs = 200
/** send the OPN / OPNA registers along with the audio (chip view open) */
let sendRegs = false
/** index of the song's first OPN / OPNA chip, -1 if none */
let regChip = -1
let heldNotes = 0
let previewUntil = 0
let previewTimer = 0

const active = () => playing || heldNotes > 0 || performance.now() < previewUntil

function withString<T>(m: FurnaceModule, text: string, fn: (ptr: number) => T): T {
  const len = m.lengthBytesUTF8(text) + 1
  const ptr = m._malloc(len)
  m.stringToUTF8(text, ptr, len)
  try {
    return fn(ptr)
  } finally {
    m._free(ptr)
  }
}

function readOrders(m: FurnaceModule, song: SongInfo): Uint8Array {
  const sub = song.subsongs[song.curSubSong]
  const ptr = m._fw_orders()
  if (!sub || !ptr) return new Uint8Array(0)
  return m.HEAPU8.slice(ptr, ptr + sub.ordersLen * song.channels.length)
}

/** the channels the user muted (a solo mutes all the others) */
let mutes: boolean[] = []
/** true while the mutes are lifted for a note preview */
let previewOpen = false

/**
 * a preview note takes whichever channel fits its instrument, muted or not: with the song
 * stopped the mutes are lifted while it sounds, so an instrument can be tried next to a solo.
 */
function openPreview(m: FurnaceModule) {
  if (playing || previewOpen || !mutes.some(Boolean)) return
  previewOpen = true
  mutes.forEach((mute, chan) => mute && m._fw_mute(chan, 0))
}

function closePreview() {
  if (!previewOpen) return
  previewOpen = false
  if (M) for (let chan = 0; chan < mutes.length; chan++) if (mutes[chan]) M._fw_mute(chan, 1)
}

function endPreview() {
  heldNotes = 0
  previewUntil = 0
  clearTimeout(previewTimer)
  closePreview()
}

const post = (msg: WorkerResponse, transfer: Transferable[] = []) => ctx.postMessage(msg, transfer)

function flush() {
  gen++
  queued = 0
  port?.postMessage({ type: 'flush', gen } satisfies WorkletInput)
}

function pump() {
  if (!M || !port || !active() || !info) return
  const target = (rate * aheadMs) / 1000
  const chans = info.channels.length
  while (queued < target) {
    if (playing && onceRows) {
      const row = M._fw_get_row()
      if (M._fw_get_order() !== onceRows.order || row > onceRows.to || row < onceRows.from) {
        // the last row has played: stop here, what is already queued still sounds
        onceRows = null
        playing = false
        M._fw_stop()
        // tailMs: how long the audio already handed to the output still lasts
        post({ type: 'rangeEnded', tailMs: (queued / rate) * 1000 })
        break
      }
    }
    const looping = playing && (loopRows !== null || onceRows !== null)
    if (looping && loopRows && !onceRows) {
      // past the last row, or carried somewhere else by a jump effect: back to the first row
      const row = M._fw_get_row()
      if (M._fw_get_order() !== loopRows.order || row > loopRows.to || row < loopRows.from) {
        M._fw_set_order(loopRows.order)
        M._fw_play_row(loopRows.from)
      }
    }
    const n = M._fw_render(looping ? LOOP_CHUNK : CHUNK)
    if (n <= 0) break
    const l = M.HEAPF32.slice(M._fw_out(0) >> 2, (M._fw_out(0) >> 2) + n)
    const r = M.HEAPF32.slice(M._fw_out(1) >> 2, (M._fw_out(1) >> 2) + n)
    const peaks = new Uint16Array(chans)
    for (let i = 0; i < chans; i++) peaks[i] = M._fw_chan_peak(i)
    let regs: Uint8Array | undefined
    if (sendRegs && regChip >= 0) {
      const ptr = M._fw_reg_pool(regChip)
      const size = M._fw_reg_pool_size()
      if (ptr && size > 0) regs = M.HEAPU8.slice(ptr, ptr + size)
    }
    const msg: WorkletInput = {
      type: 'chunk',
      gen,
      l,
      r,
      order: M._fw_get_order(),
      // while looping rows the engine may be a few ms into the row after the last one
      row: looping ? Math.min(M._fw_get_row(), (onceRows ?? loopRows)?.to ?? 255) : M._fw_get_row(),
      peaks,
      regs,
      preview: !playing,
    }
    port.postMessage(msg, regs ? [l.buffer, r.buffer, peaks.buffer, regs.buffer] : [l.buffer, r.buffer, peaks.buffer])
    queued += n
  }
}

function readInfo(m: FurnaceModule): SongInfo {
  const song = JSON.parse(m.UTF8ToString(m._fw_song_info())) as SongInfo
  regChip = song.chips.findIndex((chip) => /YM2608|YM2203/.test(chip.name))
  // the engine holds the mutes; while a preview has them lifted, the user's own are told instead
  if (previewOpen) song.channels.forEach((chan, i) => (chan.muted = mutes[i] ? 1 : 0))
  else mutes = song.channels.map((chan) => chan.muted !== 0)
  return song
}

function orderData(m: FurnaceModule, song: SongInfo, order: number): OrderData | null {
  const sub = song.subsongs[song.curSubSong]
  const ptr = m._fw_order_data(order)
  if (!sub || !ptr) return null
  const rowLen = song.channels.reduce((sum, c) => sum + 4 + c.effectCols * 2, 0)
  const data = m.HEAP16.slice(ptr >> 1, (ptr >> 1) + rowLen * sub.patLen)
  const patterns = song.channels.map((_, i) => m._fw_order_pattern(i, order))
  return { order, rows: sub.patLen, rowLen, patterns, data }
}

const MAX_EXPORT_SECONDS = 60 * 60

/** renders the whole song offline and encodes it as 16-bit stereo WAV */
async function exportWav(m: FurnaceModule, id: number, loops: number) {
  if (!m._fw_render_begin(loops)) {
    post({ type: 'exported', id, data: null, error: 'could not start playback' })
    return
  }
  const chunks: Int16Array[] = []
  let frames = 0
  let lastReport = 0
  while (m._fw_is_playing() && frames < rate * MAX_EXPORT_SECONDS) {
    const n = m._fw_render(4096)
    if (n <= 0) break
    const l = m.HEAPF32.subarray(m._fw_out(0) >> 2, (m._fw_out(0) >> 2) + n)
    const r = m.HEAPF32.subarray(m._fw_out(1) >> 2, (m._fw_out(1) >> 2) + n)
    const pcm = new Int16Array(n * 2)
    for (let i = 0; i < n; i++) {
      pcm[i * 2] = Math.max(-32768, Math.min(32767, Math.round((l[i] ?? 0) * 32767)))
      pcm[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round((r[i] ?? 0) * 32767)))
    }
    chunks.push(pcm)
    frames += n
    if (frames - lastReport >= rate * 2) {
      lastReport = frames
      post({ type: 'exportProgress', id, seconds: frames / rate })
      // let other messages through
      await new Promise((resolve) => setTimeout(resolve, 0))
    }
  }
  m._fw_render_end()
  const dataBytes = frames * 4
  const out = new Uint8Array(44 + dataBytes)
  const view = new DataView(out.buffer)
  const tag = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i))
  }
  tag(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  tag(8, 'WAVE')
  tag(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 2, true)
  view.setUint32(24, rate, true)
  view.setUint32(28, rate * 4, true)
  view.setUint16(32, 4, true)
  view.setUint16(34, 16, true)
  tag(36, 'data')
  view.setUint32(40, dataBytes, true)
  let offset = 44
  for (const chunk of chunks) {
    out.set(new Uint8Array(chunk.buffer), offset)
    offset += chunk.byteLength
  }
  post({ type: 'exported', id, data: out, error: '' }, [out.buffer])
}

function handle(msg: WorkerRequest) {
  if (msg.type === 'init') {
    rate = msg.rate
    port = msg.port
    port.onmessage = (ev: MessageEvent<{ type: 'consumed'; gen: number; frames: number }>) => {
      if (ev.data.gen !== gen) return
      queued -= ev.data.frames
      pump()
    }
    createFurnaceModule({
      print: (text) => post({ type: 'log', text }),
      printErr: (text) => post({ type: 'log', text }),
    })
      .then((m) => {
        if (!m._fw_init(rate)) throw new Error('engine init failed')
        M = m
        post({ type: 'ready', version: m.UTF8ToString(m._fw_version()) })
      })
      .catch((err: unknown) => post({ type: 'fatal', message: String(err) }))
    return
  }
  if (msg.type === 'config') {
    aheadMs = Math.max(60, Math.min(1000, msg.aheadMs))
    sendRegs = msg.regs
    return
  }
  const m = M
  if (!m) return
  switch (msg.type) {
    case 'load': {
      playing = false
      endPreview()
      flush()
      const bytes = new Uint8Array(msg.data)
      const dataPtr = m._malloc(bytes.length)
      const nameLen = m.lengthBytesUTF8(msg.name) + 1
      const namePtr = m._malloc(nameLen)
      m.HEAPU8.set(bytes, dataPtr)
      m.stringToUTF8(msg.name, namePtr, nameLen)
      let ok = false
      let error = ''
      try {
        ok = m._fw_load(dataPtr, bytes.length, namePtr) !== 0
        if (!ok) error = m.UTF8ToString(m._fw_last_error())
      } catch (err) {
        error = `engine crashed while loading: ${String(err)}`
      }
      m._free(dataPtr)
      m._free(namePtr)
      if (!ok) {
        info = null
        post({ type: 'loadError', id: msg.id, message: error || 'unknown error' })
        return
      }
      info = readInfo(m)
      post({ type: 'loaded', id: msg.id, info, warnings: m.UTF8ToString(m._fw_warnings()), orders: readOrders(m, info) })
      return
    }
    case 'new': {
      playing = false
      endPreview()
      flush()
      let ok = false
      let error = ''
      try {
        ok = m._fw_new({ opna: 0, opn: 1, 'opna-ext': 2, 'opn-ext': 3 }[msg.chip]) !== 0
      } catch (err) {
        error = `engine crashed while making a new song: ${String(err)}`
      }
      if (!ok) {
        info = null
        post({ type: 'loadError', id: msg.id, message: error || 'could not make a new song' })
        return
      }
      info = readInfo(m)
      post({ type: 'loaded', id: msg.id, info, warnings: '', orders: readOrders(m, info) })
      return
    }
    case 'insStash': {
      playing = false
      endPreview()
      flush()
      const bytes = new Uint8Array(msg.data)
      const dataPtr = m._malloc(bytes.length)
      const nameLen = m.lengthBytesUTF8(msg.name) + 1
      const namePtr = m._malloc(nameLen)
      m.HEAPU8.set(bytes, dataPtr)
      m.stringToUTF8(msg.name, namePtr, nameLen)
      let items: StashedInstrument[] = []
      let error = ''
      try {
        if (m._fw_ins_stash(dataPtr, bytes.length, namePtr) < 0) error = m.UTF8ToString(m._fw_last_error()) || 'not a song the engine can read'
        else {
          const raw = JSON.parse(m.UTF8ToString(m._fw_ins_stash_list())) as { name: string; type: number; dup: number }[]
          items = raw.map((item) => ({ name: item.name, type: item.type, dup: item.dup !== 0 }))
        }
      } catch (err) {
        error = `engine crashed while reading: ${String(err)}`
      }
      m._free(dataPtr)
      m._free(namePtr)
      info = readInfo(m)
      post({ type: 'insStashed', info, name: msg.name, items, error })
      return
    }
    case 'insTake': {
      let added = 0
      for (const index of msg.indices) if (m._fw_ins_stash_take(index) >= 0) added++
      m._fw_ins_stash_clear()
      info = readInfo(m)
      post({ type: 'insImported', info, added })
      return
    }
    case 'insStashClear':
      m._fw_ins_stash_clear()
      return
    case 'orderOp': {
      if (!info) return
      playing = false
      endPreview()
      flush()
      const ops = { add: 0, repeat: 1, clone: 2, remove: 3, up: 4, down: 5 } as const
      const order = m._fw_order_op(ops[msg.op], msg.pos)
      if (order < 0) return
      info = readInfo(m)
      post({ type: 'songChanged', info, orders: readOrders(m, info), order })
      return
    }
    case 'orderSet': {
      if (!info || !m._fw_order_set(msg.chan, msg.order, msg.pattern)) return
      post({ type: 'songChanged', info, orders: readOrders(m, info), order: msg.order })
      return
    }
    case 'songText': {
      if (!info) return
      const len = m.lengthBytesUTF8(msg.text) + 1
      const ptr = m._malloc(len)
      m.stringToUTF8(msg.text, ptr, len)
      m._fw_song_set_text(msg.which === 'name' ? 0 : 1, ptr)
      m._free(ptr)
      info = readInfo(m)
      post({ type: 'info', info })
      return
    }
    case 'songTiming':
    case 'songRestore': {
      if (!info) return
      playing = false
      endPreview()
      flush()
      if (msg.type === 'songRestore') {
        const chans = info.channels.length
        const ptr = m._malloc(msg.orders.length)
        m.HEAPU8.set(msg.orders, ptr)
        m._fw_orders_restore(ptr, Math.floor(msg.orders.length / chans))
        m._free(ptr)
      }
      if (m._fw_song_set_timing(msg.speeds[0] ?? 6, msg.hz, msg.patLen, msg.hilightA, msg.hilightB)) {
        const ptr = m._malloc(msg.speeds.length * 4)
        m.HEAP32.set(msg.speeds, ptr >> 2)
        m._fw_song_set_speeds(ptr, msg.speeds.length)
        m._free(ptr)
      }
      info = readInfo(m)
      post({ type: 'songChanged', info, orders: readOrders(m, info), order: -1 })
      return
    }
    case 'fxCols': {
      if (!info || !m._fw_chan_set_effect_cols(msg.chan, msg.cols)) return
      info = readInfo(m)
      post({ type: 'songChanged', info, orders: readOrders(m, info), order: -1 })
      return
    }
    case 'insDel':
    case 'insMove': {
      if (!info) return
      playing = false
      endPreview()
      flush()
      const selectIns = msg.type === 'insDel' ? (m._fw_ins_del(msg.index) ? -1 : -2) : m._fw_ins_move(msg.index, msg.dir)
      if (selectIns === -2 || (msg.type === 'insMove' && selectIns < 0)) return
      info = readInfo(m)
      // instrument numbers in the patterns changed: cell undo no longer fits
      post({ type: 'songChanged', info, orders: readOrders(m, info), order: -1, resetUndo: true, selectIns })
      return
    }
    case 'insDup': {
      const index = m._fw_ins_dup(msg.index)
      if (index < 0) return
      info = readInfo(m)
      post({ type: 'insAdded', info, index })
      return
    }
    case 'subsongAdd':
    case 'subsongRemove': {
      if (!info) return
      playing = false
      endPreview()
      flush()
      if (msg.type === 'subsongAdd') m._fw_subsong_add()
      else m._fw_subsong_remove(msg.index)
      info = readInfo(m)
      post({ type: 'loaded', id: msg.id, info, warnings: '', orders: readOrders(m, info) })
      return
    }
    case 'subsongName': {
      if (!info) return
      const len = m.lengthBytesUTF8(msg.name) + 1
      const ptr = m._malloc(len)
      m.stringToUTF8(msg.name, ptr, len)
      m._fw_subsong_set_name(msg.index, ptr)
      m._free(ptr)
      info = readInfo(m)
      post({ type: 'info', info })
      return
    }
    case 'insAdd': {
      const index = m._fw_ins_add(msg.insType)
      if (index < 0) return
      info = readInfo(m)
      post({ type: 'insAdded', info, index })
      return
    }
    case 'sampleAdd': {
      const ptr = m._malloc(msg.pcm.length * 2)
      m.HEAP16.set(msg.pcm, ptr >> 1)
      const index = withString(m, msg.name, (name) => m._fw_sample_add(ptr, msg.pcm.length, msg.rate, name))
      m._free(ptr)
      if (index < 0) {
        post({ type: 'sampleError', message: `could not add sample ${msg.name}: ${m.UTF8ToString(m._fw_last_error()) || 'the song is full'}` })
        return
      }
      // an instrument that plays it, so it can be used straight away
      const ins = msg.insType >= 0 ? m._fw_ins_add(msg.insType) : -1
      if (ins >= 0) {
        withString(m, 'sample', (name) => m._fw_ins_set_param(ins, -1, name, index))
        withString(m, msg.name, (name) => m._fw_ins_set_name(ins, name))
      }
      info = readInfo(m)
      if (ins >= 0) post({ type: 'insAdded', info, index: ins })
      else post({ type: 'info', info })
      return
    }
    case 'sampleDel':
      if (!m._fw_sample_del(msg.index)) return
      info = readInfo(m)
      post({ type: 'info', info })
      return
    case 'sampleSet': {
      const set = (name: number) => m._fw_sample_set(msg.index, name, msg.rate ?? 0, msg.loop === undefined ? -1 : msg.loop ? 1 : 0)
      if (msg.name === undefined) set(0)
      else withString(m, msg.name, set)
      info = readInfo(m)
      post({ type: 'info', info })
      return
    }
    case 'samplePreview': {
      if (!info || playing) return
      if (!active()) flush()
      const ms = m._fw_sample_preview(msg.index)
      // keep rendering for as long as the sample lasts
      previewUntil = ms > 0 ? Math.max(previewUntil, performance.now() + ms + 150) : previewUntil
      pump()
      return
    }
    case 'subsong':
      playing = false
      endPreview()
      flush()
      m._fw_set_subsong(msg.index)
      info = readInfo(m)
      post({ type: 'loaded', id: msg.id, info, warnings: '', orders: readOrders(m, info) })
      return
    case 'fxTable': {
      const table: string[] = []
      for (let fx = 0; fx < 256; fx++) table.push(m.UTF8ToString(m._fw_effect_desc(fx, msg.chan)))
      post({ type: 'fxTable', chan: msg.chan, table })
      return
    }
    case 'loop':
      loopOn = msg.loop !== null
      loopRows = msg.loop && !msg.loop.whole ? { order: msg.loop.order, from: msg.loop.from, to: msg.loop.to } : null
      m._fw_set_repeat_pattern(msg.loop ? 1 : 0)
      return
    case 'playRange':
      if (!info) return
      endPreview()
      flush()
      onceRows = { order: msg.order, from: msg.from, to: msg.to }
      m._fw_set_repeat_pattern(1)
      m._fw_set_order(msg.order)
      m._fw_play_row(msg.from)
      playing = true
      pump()
      return
    case 'play':
      if (!info) return
      endPreview()
      flush()
      onceRows = null
      m._fw_set_repeat_pattern(loopOn ? 1 : 0)
      if (loopRows) {
        m._fw_set_order(loopRows.order)
        m._fw_play_row(loopRows.from)
      } else m._fw_play()
      playing = true
      pump()
      return
    case 'stop':
      playing = false
      onceRows = null
      endPreview()
      m._fw_stop()
      flush()
      return
    case 'seek':
      m._fw_set_order(msg.order)
      flush()
      pump()
      return
    case 'mute':
      mutes[msg.chan] = msg.mute
      // while a preview sounds the mutes wait: they come back when it ends
      if (!previewOpen) m._fw_mute(msg.chan, msg.mute ? 1 : 0)
      return
    case 'ins':
      post({ type: 'ins', data: JSON.parse(m.UTF8ToString(m._fw_ins_get(msg.index))) as InstrumentData | null })
      return
    case 'insParam':
      withString(m, msg.name, (name) => m._fw_ins_set_param(msg.index, msg.op, name, msg.value))
      return
    case 'insName':
      withString(m, msg.name, (name) => m._fw_ins_set_name(msg.index, name))
      return
    case 'insMacro': {
      const len = Math.min(255, msg.macro.val.length)
      const ptr = m._malloc(Math.max(4, len * 4))
      m.HEAP32.set(msg.macro.val.slice(0, len), ptr >> 2)
      m._fw_ins_set_macro(msg.index, msg.macro.type, len, msg.macro.loop, msg.macro.rel, msg.macro.speed, ptr)
      m._free(ptr)
      return
    }
    case 'noteOn': {
      if (!info) return
      const idle = !active()
      if (idle) flush()
      openPreview(m)
      if (m._fw_note_on(msg.ins, msg.note)) heldNotes++
      clearTimeout(previewTimer)
      pump()
      return
    }
    case 'noteOff':
      m._fw_note_off(msg.note)
      heldNotes = Math.max(0, heldNotes - 1)
      if (heldNotes === 0 && !playing) {
        // let the release tail ring out, then put the engine back to rest
        previewUntil = performance.now() + 2500
        clearTimeout(previewTimer)
        previewTimer = self.setTimeout(() => {
          if (playing || heldNotes > 0) return
          previewUntil = 0
          m._fw_stop()
          closePreview()
          flush()
        }, 2600)
      }
      return
    case 'patSet':
      for (const cell of msg.cells) m._fw_pat_set(msg.order, cell.chan, cell.row, cell.col, cell.value)
      return
    case 'playRow':
      if (!info) return
      endPreview()
      flush()
      onceRows = null
      m._fw_set_repeat_pattern(loopOn ? 1 : 0)
      m._fw_set_order(msg.order)
      m._fw_play_row(msg.row)
      playing = true
      pump()
      return
    case 'panic':
      playing = false
      endPreview()
      m._fw_note_off_all()
      m._fw_stop()
      flush()
      return
    case 'chipMix':
      m._fw_chip_set_mix(msg.index, msg.vol, msg.pan, msg.panFR)
      return
    case 'chipFlags':
      withString(m, msg.flags, (flags) => m._fw_chip_set_flags(msg.index, flags))
      if (info) {
        // flags can change channel volumes and names
        info = readInfo(m)
        post({ type: 'info', info })
      }
      return
    case 'insType':
      m._fw_ins_set_type(msg.index, msg.insType)
      return
    case 'export':
      playing = false
      endPreview()
      flush()
      if (msg.rows && !m._fw_crop_begin(msg.rows.order, msg.rows.from, msg.rows.to)) {
        post({ type: 'exported', id: msg.id, data: null, error: 'those rows are not in the song' })
        return
      }
      if (msg.format === 'wav') void exportWav(m, msg.id, msg.loops).finally(() => m._fw_crop_end())
      else {
        const kinds = { fur: 0, dmf: 1, vgm: 2, txt: 3, cmd: 4 } as const
        const size = m._fw_export(kinds[msg.format], msg.loops > 0 ? 1 : 0)
        const ptr = m._fw_save_data()
        const data = size > 0 && ptr ? m.HEAPU8.slice(ptr, ptr + size) : null
        m._fw_crop_end()
        post(
          { type: 'exported', id: msg.id, data, error: data ? '' : m.UTF8ToString(m._fw_last_error()) || 'export failed' },
          data ? [data.buffer] : [],
        )
      }
      return
    case 'save': {
      const size = m._fw_save()
      const ptr = m._fw_save_data()
      const data = size > 0 && ptr ? m.HEAPU8.slice(ptr, ptr + size) : null
      post({ type: 'saved', data }, data ? [data.buffer] : [])
      return
    }
    case 'dump': {
      // every order and instrument of the song, for the exports written outside the engine
      if (!info) return
      const song = info
      const count = song.subsongs[song.curSubSong]?.ordersLen ?? 0
      const patterns = Array.from({ length: count }, (_, order) => orderData(m, song, order)).filter((data) => data !== null)
      const instruments = Array.from({ length: song.instruments }, (_, index) => JSON.parse(m.UTF8ToString(m._fw_ins_get(index))) as InstrumentData | null).filter((data) => data !== null)
      post({ type: 'dump', id: msg.id, patterns, instruments })
      return
    }
    case 'order': {
      if (!info) return
      const data = orderData(m, info, msg.order)
      if (data) post({ type: 'order', gen: msg.gen, data }, [data.data.buffer])
      return
    }
  }
}

ctx.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  try {
    handle(ev.data)
  } catch (err) {
    post({ type: 'fatal', message: String(err) })
  }
}
