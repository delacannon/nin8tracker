import type { Song } from './types.ts';
export type { AdpcmBlock, ChipKind, Song, SongTags } from './types.ts';
export { parseVGM } from './vgm.ts';
export { parseS98 } from './s98.ts';
export { writeVGM, type VGMWriteInput } from './write-vgm.ts';
export { gunzip, isGzip } from './util.ts';
/** File extensions this package reads. */
export declare const SONG_EXTENSIONS: readonly [".vgm", ".vgz", ".s98"];
/**
 * Detects and parses a VGM, VGZ (gzipped VGM) or S98 file.
 * @throws with a readable message if the file is not a song or has no writes for its chip.
 */
export declare function parseSong(bytes: Uint8Array | ArrayBuffer): Promise<Song>;
