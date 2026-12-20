const NOTES_UP = ['C-', 'C#', 'D-', 'D#', 'E-', 'F-', 'F#', 'G-', 'G#', 'A-', 'A#', 'B-']
const NOTES_LOW = ['c_', 'c+', 'd_', 'd+', 'e_', 'f_', 'f+', 'g_', 'g+', 'a_', 'a+', 'b_']
const HEX = Array.from({ length: 256 }, (_, i) => i.toString(16).toUpperCase().padStart(2, '0'))

export type NoteKind = 'empty' | 'note' | 'off'

export function hex2(value: number): string {
  return value < 0 ? '..' : (HEX[value & 0xff] ?? '??')
}

/** same naming as Furnace's pattern view */
export function noteName(note: number, octave: number): string {
  if (note === 100) return 'OFF'
  if (note === 101) return '==='
  if (note === 102) return 'REL'
  if (note === 0 && octave === 0) return '...'
  const signedOctave = (octave << 24) >> 24
  const seek = note + signedOctave * 12 + 60
  if (seek < 0 || seek >= 180) return '???'
  const oct = Math.floor(seek / 12) - 5
  const idx = seek % 12
  return oct < 0 ? `${NOTES_LOW[idx]}${-oct}` : `${NOTES_UP[idx]}${oct}`
}

export function noteKind(note: number, octave: number): NoteKind {
  if (note === 0 && octave === 0) return 'empty'
  return note >= 100 ? 'off' : 'note'
}
