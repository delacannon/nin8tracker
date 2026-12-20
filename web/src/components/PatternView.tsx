import { openContextMenu } from '../engine/contextMenu'
import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { coverSize, useCover } from '../engine/cover'
import { useSettings } from '../engine/settings'
import { tint } from '../engine/theme'
import { channelChars } from '../engine/columns'
import { hex2, noteKind, noteName } from '../engine/format'
import type { OrderData, SongInfo } from '../engine/types'

export const PATTERN_FONT = '"DotGothic16", "MS Gothic", "Osaka-Mono", monospace'
const fontOf = (size: number) => `${size}px ${PATTERN_FONT}`
const GUTTER_CHARS = 5
const PAD_CHARS = 2

// ORCA98-like palette: periwinkle on near-black, indigo highlights, amber cursor
const STOCK_COLORS = {
  bg: '#03031a',
  gutter: '#03031a',
  rowA: '#0a0a2c',
  rowB: '#12124a',
  cursorRow: '#2a2aa8',
  cursorRowEdit: '#8c1f38',
  cursorCell: '#f5a623',
  cursorCellText: '#03031a',
  selection: 'rgba(111, 143, 224, 0.32)',
  separator: '#1c2466',
  rowNum: '#46529c',
  rowNumHi: '#8fa6d8',
  empty: '#232a66',
  note: '#e6ebff',
  off: '#f0424e',
  ins: '#8fa6d8',
  vol: '#2f9fe8',
  fx: '#f5a623',
  fxVal: '#c9b0f8',
  dimmed: 'rgba(3, 3, 26, 0.7)',
}

/** these stay put when the palette is re-toned: they carry meaning, not mood */
const FIXED = new Set<keyof typeof STOCK_COLORS>(['cursorRowEdit', 'cursorCell', 'off', 'fx'])

function tonedColors(): typeof STOCK_COLORS {
  const out = { ...STOCK_COLORS }
  for (const key of Object.keys(out) as (keyof typeof STOCK_COLORS)[]) {
    if (!FIXED.has(key) && out[key].startsWith('#')) out[key] = tint(out[key])
  }
  const rgba = (hex: string, alpha: number) => {
    const n = parseInt(tint(hex).slice(1), 16)
    return `rgba(${n >> 16}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
  }
  out.selection = rgba('#6f8fe0', 0.32)
  out.dimmed = rgba('#03031a', 0.7)
  return out
}

interface Layout {
  cw: number
  gutterW: number
  /** x offset (px, without gutter) and width of each channel */
  x: number[]
  w: number[]
  /** offset of each channel inside a row of pattern data */
  dataOff: number[]
  total: number
}

function buildLayout(song: SongInfo, cw: number): Layout {
  const x: number[] = []
  const w: number[] = []
  const dataOff: number[] = []
  let px = 0
  let off = 0
  for (const chan of song.channels) {
    const width = (channelChars(chan.effectCols) + PAD_CHARS) * cw
    x.push(px)
    w.push(width)
    dataOff.push(off)
    px += width
    off += 4 + chan.effectCols * 2
  }
  return { cw, gutterW: GUTTER_CHARS * cw, x, w, dataOff, total: px }
}

export function PatternView() {
  const player = getPlayer()
  const { song, muted, editMode } = usePlayerState()
  const { fontSize, hexRows, neighbors, meters, coverDim, coverPixel, coverFit, tone } = useSettings()
  const cover = useCover()
  const [fontsReady, setFontsReady] = useState(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // mouse wheel walks the rows (the cursor row stays centred); sideways wheel scrolls the channels as usual
  const hasSong = usePlayerState().song !== null
  useEffect(() => {
    const el = scrollRef.current
    if (!el) return
    let rest = 0
    const onWheel = (ev: WheelEvent) => {
      if (ev.ctrlKey || ev.metaKey || ev.shiftKey || Math.abs(ev.deltaX) > Math.abs(ev.deltaY)) return
      ev.preventDefault()
      if (player.getState().playing) return
      // one notch of a wheel (100 px, or 3 lines) = 4 rows; touchpads add up smoothly
      rest += ev.deltaMode === 1 ? ev.deltaY * 33 : ev.deltaY
      const rows = Math.trunc(rest / 25)
      if (rows === 0) return
      rest -= rows * 25
      // a selection keeps its first row and follows, so click row N, scroll, Shift+click row M works
      player.moveCursor(0, rows, player.selection !== null)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => el.removeEventListener('wheel', onWheel)
  }, [player, hasSong])
  const headersRef = useRef<HTMLDivElement>(null)
  const meterRefs = useRef<(HTMLSpanElement | null)[]>([])
  const levels = useRef<number[]>([])
  const geometry = useRef({ centerY: 0, rowH: 1 })

  useEffect(() => {
    // the pixel font may finish loading after the first paint
    void document.fonts?.load(fontOf(fontSize)).then(() => setFontsReady((n) => n + 1))
  }, [fontSize])

  // half-width cells, like a text-mode screen
  const layout = useMemo(() => (song ? buildLayout(song, Math.round(fontSize / 2)) : null), [song, fontSize])

  useEffect(() => {
    const scroll = scrollRef.current
    const canvas = canvasRef.current
    if (!scroll || !canvas || !song || !layout) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const sub = song.subsongs[song.curSubSong]
    if (!sub) return

    const COLORS = tonedColors()
    const FONT = fontOf(fontSize)
    const ROW_H = fontSize + 2
    const cw = layout.cw
    let frame = 0
    let width = 0
    let height = 0
    let lastCursorX = -1
    let dprNow = window.devicePixelRatio || 1

    /** text-mode style: every character sits in its own cell */
    const text = (str: string, x: number, y: number) => {
      // over a cover image, a hard black drop shadow keeps the glyphs readable
      if (cover) {
        ctx.shadowColor = '#000'
        ctx.shadowOffsetX = dprNow
        ctx.shadowOffsetY = dprNow
      }
      for (let i = 0; i < str.length; i++) ctx.fillText(str[i] ?? '', x + i * cw + cw / 2, y)
      if (cover) ctx.shadowColor = 'transparent'
    }

    const drawRow = (data: OrderData, row: number, y: number, firstChan: number, lastChan: number, scrollX: number) => {
      const base = row * data.rowLen
      for (let ch = firstChan; ch <= lastChan; ch++) {
        const chan = song.channels[ch]
        if (!chan) continue
        const d = base + (layout.dataOff[ch] ?? 0)
        const x = layout.gutterW + (layout.x[ch] ?? 0) - scrollX + cw
        const note = data.data[d] ?? 0
        const octave = data.data[d + 1] ?? 0
        const kind = noteKind(note, octave)
        ctx.fillStyle = kind === 'empty' ? COLORS.empty : kind === 'off' ? COLORS.off : COLORS.note
        text(noteName(note, octave), x, y)
        const ins = data.data[d + 2] ?? -1
        ctx.fillStyle = ins < 0 ? COLORS.empty : COLORS.ins
        text(hex2(ins), x + cw * 4, y)
        const vol = data.data[d + 3] ?? -1
        ctx.fillStyle = vol < 0 ? COLORS.empty : COLORS.vol
        text(hex2(vol), x + cw * 7, y)
        for (let fx = 0; fx < chan.effectCols; fx++) {
          const effect = data.data[d + 4 + fx * 2] ?? -1
          const value = data.data[d + 5 + fx * 2] ?? -1
          ctx.fillStyle = effect < 0 ? COLORS.empty : COLORS.fx
          text(hex2(effect), x + cw * (10 + fx * 5), y)
          ctx.fillStyle = value < 0 ? COLORS.empty : COLORS.fxVal
          text(hex2(value), x + cw * (12 + fx * 5), y)
        }
      }
    }

    const columnX = (index: number) => {
      const col = player.columns[index]
      if (!col) return 0
      return layout.gutterW + (layout.x[col.chan] ?? 0) + cw * (1 + col.charX)
    }

    const draw = () => {
      frame = 0
      const dpr = window.devicePixelRatio || 1
      dprNow = dpr
      const { order, row } = player.position
      const state = player.getState()

      // keep the cursor column in view
      if (player.cursorX !== lastCursorX) {
        lastCursorX = player.cursorX
        const col = player.columns[player.cursorX]
        if (col) {
          const left = columnX(player.cursorX) - layout.gutterW - cw
          const right = left + (col.chars + 2) * cw
          if (left < scroll.scrollLeft) scroll.scrollLeft = left
          else if (right > scroll.scrollLeft + width - layout.gutterW) scroll.scrollLeft = right - (width - layout.gutterW)
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.font = FONT
      ctx.textBaseline = 'middle'
      ctx.textAlign = 'center'
      // with a cover image the canvas is see-through: only a dark veil is painted over it
      ctx.clearRect(0, 0, width, height)
      ctx.globalAlpha = cover ? coverDim : 1
      ctx.fillStyle = COLORS.bg
      ctx.fillRect(0, 0, width, height)
      ctx.globalAlpha = 1
      const veil = cover ? 0.55 : 1

      const scrollX = scroll.scrollLeft
      const centerY = Math.floor(height / 2 / ROW_H) * ROW_H
      geometry.current = { centerY, rowH: ROW_H }
      const rowsAbove = Math.ceil(centerY / ROW_H)
      const rowsBelow = Math.ceil((height - centerY) / ROW_H)
      const textY = ROW_H / 2 + 1

      let firstChan = 0
      let lastChan = song.channels.length - 1
      for (let i = 0; i < song.channels.length; i++) {
        if ((layout.x[i] ?? 0) + (layout.w[i] ?? 0) < scrollX) firstChan = i + 1
        if ((layout.x[i] ?? 0) > scrollX + width && lastChan === song.channels.length - 1) lastChan = i - 1
      }

      /** order / row shown `i` rows away from the cursor row */
      const at = (i: number) => {
        let o = order
        let r = row + i
        if (r < 0) {
          o--
          r += sub.patLen
        } else if (r >= sub.patLen) {
          o++
          r -= sub.patLen
        }
        const valid = o >= 0 && o < sub.ordersLen && r >= 0 && r < sub.patLen && (o === order || neighbors)
        return { o, r, valid }
      }

      const rect = player.selection ? player.selectionRect() : null

      for (let i = -rowsAbove; i <= rowsBelow; i++) {
        const { o, r, valid } = at(i)
        if (!valid) continue
        const y = centerY + i * ROW_H
        const beat = sub.hilightB > 0 && r % sub.hilightB === 0
        const step = sub.hilightA > 0 && r % sub.hilightA === 0
        const rowAlpha = o === order ? 1 : 0.4
        ctx.globalAlpha = rowAlpha * (i === 0 ? Math.max(veil, 0.8) : veil)
        if (i === 0) {
          ctx.fillStyle = state.editMode ? COLORS.cursorRowEdit : COLORS.cursorRow
          ctx.fillRect(0, y, width, ROW_H)
        } else if (beat || step) {
          ctx.fillStyle = beat ? COLORS.rowB : COLORS.rowA
          ctx.fillRect(0, y, width, ROW_H)
        }
        ctx.globalAlpha = rowAlpha
        if (rect && o === order && r >= rect.row0 && r <= rect.row1) {
          const x0 = columnX(rect.x0) - scrollX
          const last = player.columns[rect.x1]
          const x1 = columnX(rect.x1) - scrollX + (last?.chars ?? 2) * cw
          ctx.fillStyle = COLORS.selection
          ctx.fillRect(x0, y, x1 - x0, ROW_H)
        }
        const data = player.getOrderData(o)
        if (data && r < data.rows) drawRow(data, r, y + textY, firstChan, lastChan, scrollX)
      }
      ctx.globalAlpha = 1

      // cursor cell: inverse video
      const cursorCol = player.columns[player.cursorX]
      const cursorData = player.getOrderData(order)
      if (cursorCol && cursorData) {
        const x = columnX(player.cursorX) - scrollX
        ctx.fillStyle = COLORS.cursorCell
        ctx.fillRect(x - 1, centerY, cursorCol.chars * cw + 2, ROW_H)
        const d = row * cursorData.rowLen + (layout.dataOff[cursorCol.chan] ?? 0) + cursorCol.data
        const label =
          cursorCol.kind === 'note'
            ? noteName(cursorData.data[d] ?? 0, cursorData.data[d + 1] ?? 0)
            : hex2(cursorData.data[d] ?? -1)
        ctx.fillStyle = COLORS.cursorCellText
        text(label, x, centerY + textY)
      }

      // dim muted channels, draw separators
      for (let ch = firstChan; ch <= lastChan; ch++) {
        const x = layout.gutterW + (layout.x[ch] ?? 0) - scrollX
        if (state.muted[ch]) {
          ctx.fillStyle = COLORS.dimmed
          ctx.fillRect(x, 0, layout.w[ch] ?? 0, height)
        }
        ctx.fillStyle = COLORS.separator
        ctx.fillRect(x, 0, 1, height)
      }

      // sticky row-number gutter
      ctx.globalAlpha = cover ? Math.max(coverDim, 0.75) : 1
      ctx.fillStyle = COLORS.gutter
      ctx.fillRect(0, 0, layout.gutterW, height)
      ctx.globalAlpha = 1
      ctx.fillStyle = state.editMode ? COLORS.cursorRowEdit : COLORS.cursorRow
      ctx.fillRect(0, centerY, layout.gutterW, ROW_H)
      for (let i = -rowsAbove; i <= rowsBelow; i++) {
        const { o, r, valid } = at(i)
        if (!valid) continue
        const hi = sub.hilightA > 0 && r % sub.hilightA === 0
        ctx.globalAlpha = o === order ? 1 : 0.4
        ctx.fillStyle = hi || i === 0 ? COLORS.rowNumHi : COLORS.rowNum
        text(hexRows ? ` ${hex2(r)}` : String(r).padStart(3, ' '), cw, centerY + i * ROW_H + textY)
      }
      ctx.globalAlpha = 1
      ctx.fillStyle = COLORS.separator
      ctx.fillRect(layout.gutterW - 1, 0, 1, height)

      // channel meters
      const peaks = player.position.peaks
      let decaying = false
      for (let ch = 0; ch < song.channels.length; ch++) {
        const target = meters && state.playing ? Math.min(1, Math.sqrt((peaks[ch] ?? 0) / 24000)) : 0
        const level = Math.max(target, (levels.current[ch] ?? 0) * 0.86)
        levels.current[ch] = level < 0.01 ? 0 : level
        if (levels.current[ch]) decaying = true
        const el = meterRefs.current[ch]
        if (el) el.style.transform = `scaleX(${levels.current[ch]})`
      }
      if (decaying) schedule()
    }

    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(draw)
    }

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      width = scroll.clientWidth
      height = Math.max(ROW_H * 3, scroll.clientHeight - (headersRef.current?.offsetHeight ?? 0))
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      scroll.style.backgroundSize = cover ? coverSize(cover, scroll.clientWidth, scroll.clientHeight, coverFit, coverPixel) : ''
      schedule()
    }

    const observer = new ResizeObserver(resize)
    observer.observe(scroll)
    scroll.addEventListener('scroll', schedule, { passive: true })
    const offPosition = player.onPosition(schedule)
    const offState = player.subscribe(schedule)
    resize()

    return () => {
      observer.disconnect()
      scroll.removeEventListener('scroll', schedule)
      offPosition()
      offState()
      if (frame) cancelAnimationFrame(frame)
    }
  }, [player, song, layout, fontSize, hexRows, neighbors, meters, fontsReady, cover, coverDim, coverPixel, coverFit, tone])

  if (!song || !layout) return null

  const onPointerDown = (ev: PointerEvent<HTMLCanvasElement>) => {
    const scroll = scrollRef.current
    if (!scroll || player.getState().playing) return
    // right-click inside a selection keeps it, so the menu acts on the block
    if (ev.button === 2 && player.selection) return
    const rect = ev.currentTarget.getBoundingClientRect()
    const { centerY, rowH } = geometry.current
    const row = player.position.row + Math.floor((ev.clientY - rect.top - centerY) / rowH)
    const px = ev.clientX - rect.left + scroll.scrollLeft - layout.gutterW
    if (px < 0) {
      // row number: the whole row; Shift extends from the first selected row
      player.selectRows(row, ev.shiftKey)
      return
    }
    let best = -1
    let bestDistance = Infinity
    player.columns.forEach((col, i) => {
      const start = (layout.x[col.chan] ?? 0) + layout.cw * (1 + col.charX)
      const center = start + (col.chars * layout.cw) / 2
      const distance = Math.abs(px - center)
      if (distance < bestDistance) {
        bestDistance = distance
        best = i
      }
    })
    if (best >= 0) player.setCursor(best, row, ev.shiftKey)
  }

  return (
    <div
      className={`pattern${cover ? ' has-cover' : ''}${coverPixel ? ' is-pixel' : ''}`}
      ref={scrollRef}
      style={cover ? { backgroundImage: `url(${cover.url})` } : undefined}
    >
      <div className="chan-headers" ref={headersRef} style={{ width: layout.gutterW + layout.total, paddingLeft: layout.gutterW }}>
        {song.channels.map((chan, i) => (
          <div
            key={i}
            className={`chan-header${muted[i] ? ' is-muted' : ''}`}
            style={{ width: layout.w[i] }}
            title={`${chan.name} · ${song.chips[chan.chip]?.name ?? ''}`}
            onContextMenu={(ev) =>
              openContextMenu(
                ev,
                [
                  { label: 'Mute', checked: muted[i] ?? false, run: () => player.setMute(i, !muted[i]) },
                  { label: 'Solo', run: () => player.solo(i) },
                  { label: 'Unmute all', run: () => player.muteAll(false) },
                  'sep',
                  { label: 'Add effect column', hint: `${chan.effectCols}/8`, disabled: chan.effectCols >= 8, run: () => player.setEffectCols(i, chan.effectCols + 1) },
                  { label: 'Remove effect column', disabled: chan.effectCols <= 1, run: () => player.setEffectCols(i, chan.effectCols - 1) },
                ],
                chan.name,
              )
            }
          >
            <button
              type="button"
              className="chan-name"
              aria-pressed={!muted[i]}
              title={muted[i] ? `Unmute ${chan.name}` : `Mute ${chan.name}`}
              onClick={() => player.setMute(i, !muted[i])}
            >
              {chan.name}
            </button>
            <span className="chan-fx" role="group" aria-label={`Effect columns of ${chan.name}: ${chan.effectCols}`}>
              <button type="button" title="One effect column fewer (its data is kept)" disabled={chan.effectCols <= 1} onClick={() => player.setEffectCols(i, chan.effectCols - 1)}>
                ‹
              </button>
              <button type="button" title="One more effect column" disabled={chan.effectCols >= 8} onClick={() => player.setEffectCols(i, chan.effectCols + 1)}>
                ›
              </button>
            </span>
            <button type="button" className="chan-solo" title={`Solo ${chan.name}`} onClick={() => player.solo(i)}>
              S
            </button>
            <span className="chan-meter" aria-hidden="true">
              <span
                ref={(el) => {
                  meterRefs.current[i] = el
                }}
              />
            </span>
          </div>
        ))}
      </div>
      <canvas
        ref={canvasRef}
        role="img"
        aria-label={`Pattern data${editMode ? ' (edit mode)' : ''}`}
        onPointerDown={onPointerDown}
        onContextMenu={(ev) => {
          const edit = player.getState().editMode
          const sel = player.selection !== null
          const loop = player.getState().loop
          const chan = player.cursorChannel()
          const chanName = song.channels[chan]?.name ?? ''
          const at = { clientX: ev.clientX, clientY: ev.clientY, preventDefault: () => {}, stopPropagation: () => {} }
          const openEffects = () =>
            void player.effectList(chan).then((list) =>
              openContextMenu(
                at,
                list.map(({ code, desc }) => ({ label: desc, run: () => player.insertEffect(code) })),
                `Effects of ${chanName}: click to write one`,
                true,
              ),
            )
          openContextMenu(
            ev,
            [
              { label: 'Edit mode', hint: 'Space', checked: edit, run: () => player.toggleEdit() },
              'sep',
              { label: 'Cut', hint: 'Ctrl+X', disabled: !edit, run: () => player.cut() },
              { label: 'Copy', hint: 'Ctrl+C', run: () => player.copy() },
              { label: 'Paste', hint: 'Ctrl+V', disabled: !edit, run: () => player.paste() },
              { label: 'Paste mix', hint: 'Ctrl+Shift+V', disabled: !edit, run: () => player.paste(true) },
              { label: sel ? 'Clear selection' : 'Clear cell', hint: 'Del', disabled: !edit, run: () => player.deleteCells() },
              { label: 'Select pattern', hint: 'Ctrl+A', run: () => player.selectAll() },
              { label: 'Effects…', hint: chanName, run: openEffects },
              'sep',
              {
                caption: 'Row',
                row: [
                  { label: 'Insert', hint: 'Insert a row (Ins)', disabled: !edit, run: () => player.shiftRows('insert') },
                  { label: 'Remove', hint: 'Remove the row (Backspace)', disabled: !edit, run: () => player.shiftRows('pull') },
                ],
              },
              {
                caption: 'Transpose',
                row: [
                  { label: '−12', hint: 'Octave down', disabled: !edit, run: () => player.transpose(-12) },
                  { label: '−1', hint: 'Semitone down', disabled: !edit, run: () => player.transpose(-1) },
                  { label: '+1', hint: 'Semitone up', disabled: !edit, run: () => player.transpose(1) },
                  { label: '+12', hint: 'Octave up', disabled: !edit, run: () => player.transpose(12) },
                ],
              },
              {
                caption: 'Loop',
                row: [
                  { label: 'Pattern', hint: 'Loop this pattern', checked: loop?.whole === true, run: () => player.setLoop('pattern') },
                  { label: 'Rows', hint: sel ? 'Loop the selected rows' : 'Select rows first', checked: loop?.whole === false, disabled: !sel, run: () => player.setLoop('selection') },
                  { label: 'Off', hint: 'Play on to the next order', disabled: !loop, run: () => player.setLoop('off') },
                ],
              },
              {
                caption: 'History',
                row: [
                  { label: 'Undo', hint: 'Ctrl+Z', run: () => player.undo() },
                  { label: 'Redo', hint: 'Ctrl+Y', run: () => player.redo() },
                ],
              },
              'sep',
              { label: sel ? 'Play selected rows' : 'Play this row', hint: 'Ctrl+Enter', run: () => player.playSelection() },
              { label: 'Play from here', hint: 'Shift+Enter', run: () => player.playFromCursor() },
            ],
            sel ? 'Selection' : 'Pattern',
          )
        }}
      />
    </div>
  )
}
