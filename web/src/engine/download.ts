import { hex2 } from './format'
import type { RowRange } from './types'
import { getPlayer } from './player'
import { songToPmd } from './pmd'
import { vgmToS98 } from './s98'
import type { ExportFormat } from './types'

/** what the File menu can export: the engine's formats, S98 made here from the engine's VGM, and PMD MML from the patterns */
export type FileFormat = ExportFormat | 's98' | 'mml'

export const EXPORT_FORMATS: { format: FileFormat; label: string; ext: string; hint: string }[] = [
  { format: 'wav', label: 'Audio (.wav)', ext: 'wav', hint: '16-bit stereo, rendered offline' },
  { format: 'vgm', label: 'VGM (.vgm)', ext: 'vgm', hint: 'chip register log, v1.71' },
  { format: 's98', label: 'S98 (.s98)', ext: 's98', hint: 'PC-98 register log, v3' },
  { format: 'mml', label: 'PMD MML (.mml)', ext: 'mml', hint: 'PC-98 PMD source, for MC.EXE' },
  { format: 'dmf', label: 'DefleMask (.dmf)', ext: 'dmf', hint: 'only for compatible systems' },
  { format: 'txt', label: 'Text (.txt)', ext: 'txt', hint: 'song as readable text' },
  { format: 'cmd', label: 'Command stream (.bin)', ext: 'bin', hint: 'Furnace command stream' },
]

function saveBlob(data: Uint8Array, name: string) {
  const url = URL.createObjectURL(new Blob([data as BlobPart], { type: 'application/octet-stream' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const baseName = () => getPlayer().getState().fileName.replace(/\.[^.]+$/, '') || 'song'

export async function saveFur() {
  const player = getPlayer()
  if (!player.getState().song) return
  const data = await player.save()
  if (!data) return
  saveBlob(data, `${baseName()}.fur`)
  player.markSaved()
}

/** returns an error message, or '' on success */
export async function exportSong(format: FileFormat, loops: number, rows?: RowRange): Promise<string> {
  const player = getPlayer()
  const state = player.getState()
  if (!state.song) return 'no song loaded'
  const ext = EXPORT_FORMATS.find((f) => f.format === format)?.ext ?? format
  const name = rows ? `${baseName()}-ord${hex2(rows.order)}-rows${rows.from}-${rows.to}` : baseName()
  if (format === 'mml') {
    try {
      const pmd = songToPmd({ song: state.song, ...(await player.dump()) })
      saveBlob(new TextEncoder().encode(pmd.mml), `${baseName()}.mml`)
      // the file is saved; what it leaves out is reported where errors show
      return pmd.notes.join(' ')
    } catch (err) {
      return err instanceof Error ? err.message : String(err)
    }
  }
  const result = await player.export(format === 's98' ? 'vgm' : format, loops, rows)
  if (!result.data) return result.error || 'export failed'
  if (format !== 's98') {
    saveBlob(result.data, `${name}.${ext}`)
    return ''
  }
  try {
    const s98 = vgmToS98(result.data, { title: state.song.name, artist: state.song.author })
    saveBlob(s98.data, `${name}.s98`)
    // the file is saved; what it leaves out is reported where errors show
    return s98.notes.join(' ')
  } catch (err) {
    return err instanceof Error ? err.message : String(err)
  }
}
