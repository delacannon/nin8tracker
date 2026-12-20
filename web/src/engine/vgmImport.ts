/**
 * turns a VGM / VGZ / S98 register log of a YM2203 (OPN) or YM2608 (OPNA) into a Furnace module.
 * the transcription comes from the opna-3d project (@opna/analysis, MIT); it is loaded on demand.
 */

const LOG_EXTENSIONS = ['.vgm', '.vgz', '.s98']

export function isRegisterLog(name: string): boolean {
  const lower = name.toLowerCase()
  return LOG_EXTENSIONS.some((ext) => lower.endsWith(ext))
}

export interface ImportedLog {
  /** file name of the resulting module */
  name: string
  data: ArrayBuffer
  /** what the import did, and what it could not reproduce */
  notes: string[]
}

export async function importRegisterLog(name: string, data: ArrayBuffer): Promise<ImportedLog> {
  const [{ parseSong }, { analyseSong, furnaceSong, scanADPCM, scanFM, scanSSG }] = await Promise.all([
    import('@opna/formats'),
    import('@opna/analysis'),
  ])
  const song = await parseSong(new Uint8Array(data))
  const fm = scanFM(song)
  const ssg = scanSSG(song)
  const adp = scanADPCM(song)
  const { grid } = analyseSong(song, { fm, ssg, adp })
  const stem = name.replace(/\.[^.]+$/, '')
  const result = furnaceSong(song, { name: song.tags.title ?? stem, author: song.tags.artist, fm, adp, grid })
  return {
    name: `${stem}.fur`,
    data: result.bytes.buffer,
    notes: [
      `Imported from ${name} (${song.chip} log) as a ${result.chip} project: ${result.notes} notes, ${result.effects} effects, ${result.orders} patterns.`,
      `Instruments: ${result.instruments.fm} FM, ${result.instruments.ssg} SSG, ${result.instruments.adpcm} ADPCM.`,
      ...result.warnings,
    ],
  }
}
