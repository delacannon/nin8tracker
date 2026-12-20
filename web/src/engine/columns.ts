import type { SongInfo } from './types'

export type ColumnKind = 'note' | 'ins' | 'vol' | 'fx' | 'fxv'

/** one cursor stop in the pattern view */
export interface Column {
  chan: number
  kind: ColumnKind
  /** index into the channel's pattern data (note also owns data + 1 = octave) */
  data: number
  /** character offset inside the channel, and width in characters */
  charX: number
  chars: number
}

/** characters used by a channel in the pattern view, without padding */
export function channelChars(effectCols: number): number {
  return 9 + effectCols * 5
}

export function buildColumns(song: SongInfo): Column[] {
  const cols: Column[] = []
  song.channels.forEach((chan, c) => {
    cols.push({ chan: c, kind: 'note', data: 0, charX: 0, chars: 3 })
    cols.push({ chan: c, kind: 'ins', data: 2, charX: 4, chars: 2 })
    cols.push({ chan: c, kind: 'vol', data: 3, charX: 7, chars: 2 })
    for (let fx = 0; fx < chan.effectCols; fx++) {
      cols.push({ chan: c, kind: 'fx', data: 4 + fx * 2, charX: 10 + fx * 5, chars: 2 })
      cols.push({ chan: c, kind: 'fxv', data: 5 + fx * 2, charX: 12 + fx * 5, chars: 2 })
    }
  })
  return cols
}

/** offset of each channel inside a row of order data */
export function channelOffsets(song: SongInfo): number[] {
  const offsets: number[] = []
  let off = 0
  for (const chan of song.channels) {
    offsets.push(off)
    off += 4 + chan.effectCols * 2
  }
  return offsets
}
