import type { ADPCMSample } from './types.ts';
export declare function crc32(u: Uint8Array): number;
export interface ZipEntry {
    name: string;
    data: Uint8Array;
}
/** Builds an uncompressed (stored) ZIP archive. */
export declare function zipBytes(files: readonly ZipEntry[]): Uint8Array<ArrayBuffer>;
/** Encodes mono floats (−1…1) as a 16-bit PCM WAV file. */
export declare function wavBytes(p: Float32Array, rate: number): Uint8Array<ArrayBuffer>;
/** The sample decoded to floats (cached). */
export declare function samplePCM(V: ADPCMSample): Float32Array;
/** WAV, raw ADPCM and setup-writes text for one sample, named `adpcm_NN.*`. */
export declare function adpcmSampleFiles(V: ADPCMSample): ZipEntry[];
