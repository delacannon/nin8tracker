import type { Song } from './types.ts';
/**
 * Parses a VGM log (uncompressed). Keeps the first YM2608, else YM2203, else AY-3-8910.
 * @throws if the file has none of those chips.
 */
export declare function parseVGM(u: Uint8Array): Song;
