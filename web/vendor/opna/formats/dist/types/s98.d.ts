import type { Song } from './types.ts';
/**
 * Parses an S98 log (v1–v3). Keeps the first YM2608, else YM2203, else PSG device.
 * @throws if the file has none of those devices.
 */
export declare function parseS98(u: Uint8Array): Song;
