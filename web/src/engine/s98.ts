/**
 * S98 v3 from a VGM of one YM2608 (OPNA) or YM2203 (OPN): the same register writes at the same
 * times, in the log format PC-98 players read. One S98 sync is one VGM sample (1/44100 s).
 */

export interface S98Result {
  data: Uint8Array
  /** things the S98 could not carry over */
  notes: string[]
}

const S98_OPN = 2
const S98_OPNA = 4
/** operand bytes of the VGM commands this converter skips, by command range */
const SKIP: readonly [from: number, to: number, operands: number][] = [
  [0x30, 0x3f, 1],
  [0x40, 0x4e, 2],
  [0x4f, 0x50, 1],
  [0x51, 0x5f, 2],
  [0xa0, 0xbf, 2],
  [0xc0, 0xdf, 3],
  [0xe0, 0xff, 4],
]

export function vgmToS98(vgm: Uint8Array, tag: { title?: string; artist?: string } = {}): S98Result {
  const view = new DataView(vgm.buffer, vgm.byteOffset, vgm.byteLength)
  if (vgm.length < 0x40 || view.getUint32(0, true) !== 0x206d6756) throw new Error('not a VGM file')
  const version = view.getUint32(0x08, true)
  const clockAt = (at: number) => (version >= 0x151 && vgm.length > at + 3 ? view.getUint32(at, true) & 0x3fffffff : 0)
  const opnaClock = clockAt(0x48)
  const opnClock = clockAt(0x44)
  if (!opnaClock && !opnClock) throw new Error('S98 export needs a YM2608 or YM2203 song')
  const notes: string[] = []
  if (opnaClock && opnClock) notes.push('Two chips in the song: only the YM2608 is in the S98.')
  const [device, clock, write0, write1] = opnaClock ? [S98_OPNA, opnaClock, 0x56, 0x57] : [S98_OPN, opnClock, 0x55, -1]

  const dataRel = version >= 0x150 ? view.getUint32(0x34, true) : 0
  let at = dataRel ? 0x34 + dataRel : 0x40
  const loopRel = view.getUint32(0x1c, true)
  const loopAt = loopRel ? 0x1c + loopRel : -1

  const HEADER = 0x20 + 16
  const out: number[] = []
  let wait = 0
  let loopOut = -1
  let skipped = 0
  let adpcm = false
  let adpcmPlayed = false
  const flush = () => {
    if (wait === 1) out.push(0xff)
    else if (wait > 1) {
      // 0xFE n: n + 2 syncs, n as 7 bits per byte, low bits first
      out.push(0xfe)
      let n = wait - 2
      do {
        out.push((n & 0x7f) | (n > 0x7f ? 0x80 : 0))
        n = Math.floor(n / 128)
      } while (n > 0)
    }
    wait = 0
  }

  for (let done = false; !done && at < vgm.length; ) {
    if (at === loopAt) {
      flush()
      loopOut = HEADER + out.length
    }
    const cmd = vgm[at++] ?? 0x66
    if (cmd === write0 || cmd === write1) {
      flush()
      out.push(cmd === write0 ? 0x00 : 0x01, vgm[at] ?? 0, vgm[at + 1] ?? 0)
      // ADPCM-B control, start bit: the song plays a sample from memory
      if (cmd === write1 && vgm[at] === 0x00 && (vgm[at + 1] ?? 0) & 0x80) adpcmPlayed = true
      at += 2
    } else if (cmd === 0x61) {
      wait += view.getUint16(at, true)
      at += 2
    } else if (cmd === 0x62) wait += 735
    else if (cmd === 0x63) wait += 882
    else if (cmd >= 0x70 && cmd <= 0x7f) wait += (cmd & 15) + 1
    else if (cmd === 0x66) done = true
    else if (cmd === 0x67) {
      // data block: 0x67 0x66 type size32 data. S98 has no place for sample memory.
      adpcm ||= (vgm[at + 1] ?? 0) === 0x81 && view.getUint32(at + 2, true) > 8
      at += 6 + view.getUint32(at + 2, true)
    } else {
      const skip = SKIP.find(([from, to]) => cmd >= from && cmd <= to)
      if (!skip) throw new Error(`VGM command 0x${cmd.toString(16)} is not understood`)
      at += skip[2]
      skipped++
    }
  }
  flush()
  out.push(0xfd)
  if (adpcm && adpcmPlayed) notes.push('Saved, but ADPCM samples are not in the S98: the format has no sample memory, so the ADPCM channel stays silent.')
  if (skipped) notes.push(`Saved, but ${skipped} writes to other chips were left out.`)

  const lines = [tag.title ? `title=${tag.title}` : '', tag.artist ? `artist=${tag.artist}` : ''].filter(Boolean)
  const tagBytes = lines.length > 0 ? new TextEncoder().encode(`[S98]\ufeff${lines.join('\n')}\n`) : new Uint8Array(0)
  const data = new Uint8Array(HEADER + out.length + (tagBytes.length ? tagBytes.length + 1 : 0))
  const head = new DataView(data.buffer)
  data.set([0x53, 0x39, 0x38, 0x33]) // "S983"
  head.setUint32(0x04, 1, true) // sync = 1 / 44100 s
  head.setUint32(0x08, 44100, true)
  head.setUint32(0x0c, 0, true) // not compressed
  head.setUint32(0x10, tagBytes.length ? HEADER + out.length : 0, true)
  head.setUint32(0x14, HEADER, true)
  head.setUint32(0x18, loopOut < 0 ? 0 : loopOut, true)
  head.setUint32(0x1c, 1, true) // one device
  head.setUint32(0x20, device, true)
  head.setUint32(0x24, clock, true)
  data.set(out, HEADER)
  data.set(tagBytes, HEADER + out.length)
  return { data, notes }
}
