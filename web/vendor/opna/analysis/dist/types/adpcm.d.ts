import type { ADPCMSample, SongInput } from './types.ts';
/**
 * Finds every ADPCM-B sample played from memory: replays the ADPCM writes on a chip and
 * copies the memory between start and stop at each start.
 */
export declare function scanADPCM(song: SongInput): ADPCMSample[];
/** Decodes 4-bit ADPCM-B bytes (high nibble first) to floats in −1…1. */
export declare function decodeADPCM(u: Uint8Array): Float32Array;
