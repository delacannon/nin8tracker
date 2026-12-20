/** friendly settings for the Yamaha OPN (YM2203) and OPNA (YM2608) chips, as used in PC-88 / PC-98 */
import type { NewSongChip } from './types'


export interface OpnChipSpec {
  label: string
  clocks: { value: number; label: string }[]
  prescales: { value: number; label: string }[]
  fmLabel: string
  /** OPNA only: what the ADPCM-B sample memory is */
  hasMemory: boolean
}

const YM2203: OpnChipSpec = {
  label: 'OPN',
  clocks: [
    { value: 4, label: '3.9936 MHz (PC-88 / PC-98)' },
    { value: 0, label: '3.58 MHz (NTSC)' },
    { value: 1, label: '3.54 MHz (PAL)' },
    { value: 2, label: '4 MHz' },
    { value: 3, label: '3 MHz' },
    { value: 5, label: '1.5 MHz' },
  ],
  prescales: [
    { value: 0, label: 'FM /72, SSG /16' },
    { value: 1, label: 'FM /36, SSG /8' },
    { value: 2, label: 'FM /24, SSG /4' },
  ],
  fmLabel: 'FM volume',
  hasMemory: false,
}

const YM2608: OpnChipSpec = {
  label: 'OPNA',
  clocks: [
    { value: 1, label: '7.987 MHz (PC-88 / PC-98)' },
    { value: 0, label: '8 MHz (arcade)' },
  ],
  prescales: [
    { value: 0, label: 'FM /144, SSG /32' },
    { value: 1, label: 'FM /72, SSG /16' },
    { value: 2, label: 'FM /48, SSG /8' },
  ],
  fmLabel: 'FM / ADPCM vol',
  hasMemory: true,
}

export function opnChip(name: string): OpnChipSpec | undefined {
  if (name.includes('YM2203')) return YM2203
  if (name.includes('YM2608')) return YM2608
  return undefined
}

export function parseFlags(text: string): Map<string, string> {
  const flags = new Map<string, string>()
  for (const line of text.split('\n')) {
    const eq = line.indexOf('=')
    if (eq > 0) flags.set(line.slice(0, eq).trim(), line.slice(eq + 1).trim())
  }
  return flags
}

export function serializeFlags(flags: Map<string, string>): string {
  return [...flags].map(([key, value]) => `${key}=${value}\n`).join('')
}

export function flagInt(flags: Map<string, string>, key: string, fallback: number): number {
  const value = Number(flags.get(key))
  return Number.isFinite(value) && flags.has(key) ? value : fallback
}

export function flagBool(flags: Map<string, string>, key: string, fallback: boolean): boolean {
  const value = flags.get(key)
  return value === undefined ? fallback : value === 'true'
}

/** chips a new song can start with. ext: channel 3's four operators as separate channels. */
export const NEW_SONGS: readonly { chip: NewSongChip; name: string; family: string; ext: boolean; voices: string[] }[] = [
  { chip: 'opna', name: 'YM2608', family: 'OPNA', ext: false, voices: ['6 FM', '3 SSG', 'Rhythm', 'ADPCM'] },
  { chip: 'opna-ext', name: 'YM2608', family: 'OPNA', ext: true, voices: ['5 FM + 4 OP', '3 SSG', 'Rhythm', 'ADPCM'] },
  { chip: 'opn', name: 'YM2203', family: 'OPN', ext: false, voices: ['3 FM', '3 SSG'] },
  { chip: 'opn-ext', name: 'YM2203', family: 'OPN', ext: true, voices: ['2 FM + 4 OP', '3 SSG'] },
]
