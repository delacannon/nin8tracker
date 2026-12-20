import { usePosition } from '../engine/hooks'
import { getPlayer } from '../engine/player'
import { hex2, noteName } from '../engine/format'

/** label and explanation of the pattern cell under the cursor, joined by a tab */
function describe(): string {
  const player = getPlayer()
  const song = player.getState().song
  const col = player.columns[player.cursorX]
  if (!song || !col) return ''
  const chan = song.channels[col.chan]
  const where = chan?.name ?? ''
  const value = player.cursorCell(col.data)
  switch (col.kind) {
    case 'note': {
      const octave = player.cursorCell(1)
      const name = noteName(value, octave)
      if (name === '...') return `Note\t${where}: empty. Which note to play, with its octave. Keys Z–M and Q–U enter notes, 1 a note off.`
      if (name === 'OFF') return `Note OFF\t${where}: stops the note that is sounding.`
      if (name === 'REL' || name === '===') return `Note ${name}\t${where}: releases the note (the instrument's release part plays).`
      return `Note ${name}\t${where}: plays ${name.replace('-', '')} (letter = pitch, number = octave) with the instrument beside it.`
    }
    case 'ins': {
      if (value < 0) return `Instrument\t${where}: empty, the channel keeps the instrument it had. Two hex digits pick one from the list.`
      return `Instrument ${hex2(value)}\t${where}: ${song.instrumentList[value]?.name || 'not in the list'}. Stays in use on this channel until another one is set.`
    }
    case 'vol': {
      const max = chan?.maxVol ?? 0
      if (value < 0) return `Volume\t${where}: empty, volume stays as it was. Range 00–${hex2(max)}.`
      return `Volume ${hex2(value)}\t${where}: ${value} of ${max} (${hex2(max)} = loudest). Stays until changed.`
    }
    default: {
      const fx = col.kind === 'fx' ? value : player.cursorCell(col.data - 1)
      const arg = col.kind === 'fx' ? player.cursorCell(col.data + 1) : value
      const part = col.kind === 'fx' ? 'Effect' : 'Effect value'
      if (fx < 0) {
        return col.kind === 'fx'
          ? `Effect\t${where}: empty. Two hex digits choose a command (pitch slide, vibrato, pan, tempo…), the next two are its value.`
          : `Effect value\t${where}: empty. The amount for the effect on its left.`
      }
      const text = player.effectDesc(col.chan, fx)
      const code = `${hex2(fx)}${arg < 0 ? '..' : hex2(arg)}`
      return `${part} ${code}\t${text || 'does nothing on this channel'}`
    }
  }
}

/** status line telling what the cell under the cursor is and what its value does */
export function CellInfo() {
  const text = usePosition(describe)
  if (!text) return null
  const [label, body] = text.split('\t')
  return (
    <span className="cell-info" aria-live="off" title={body}>
      <b>{label}</b> {body}
    </span>
  )
}
