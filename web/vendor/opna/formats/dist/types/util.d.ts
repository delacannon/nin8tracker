import type { Song } from './types.ts';
/** Reads `n` bytes at `o` as Latin-1 text. */
export declare const ascii: (u: Uint8Array, o: number, n: number) => string;
/** Decodes text, falling back to UTF-8 when the encoding is unsupported. */
export declare const decodeText: (b: Uint8Array, enc: string) => string;
/** True if the bytes start with the gzip magic number. */
export declare const isGzip: (u: Uint8Array) => boolean;
/** Gunzips with the platform's DecompressionStream (browsers, Node 18+). */
export declare const gunzip: (u: Uint8Array) => Promise<Uint8Array>;
export type SongDraft = Omit<Song, 'times' | 'cmds'>;
export declare const finish: (o: SongDraft, T: number[], Cm: number[], t: number) => Song;
