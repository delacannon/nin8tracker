import { type Score } from './arrange.ts';
import { scanFM } from './fm.ts';
import { scanSSG } from './ssg.ts';
import type { ADPCMSample, SongInput } from './types.ts';
export interface PmdExport {
    /** The MML text. */
    mml: string;
    /** ADPCM bank for part J (`#PPCFile`), or null without ADPCM. */
    ppc: Uint8Array | null;
    /** DOS 8.3 name the MML gives the bank. */
    ppcName: string;
    /** Length in ticks (24 per quarter). */
    ticks: number;
    /** Estimated size of the compiled .M in bytes (PMD plays at most 64 KB). */
    bytes: number;
    /** Detail level the song needed to fit (0 = full). */
    detail: number;
    /** Things the MML cannot carry. */
    warnings: string[];
}
/** Timer B value for a tempo: PMD counts 24 ticks per quarter on a 2304 / 7987200 s step. */
export declare const pmdTimerB: (bpm: number) => number;
/** PMD .PPC bank: 30-byte magic, next free 32-byte unit, 256 (start, stop) pairs, data from unit 0x26. */
export declare function buildPpc(samples: Uint8Array[]): Uint8Array;
/** Options for {@link scoreToPMD}. */
export interface PmdOptions {
    /** Name the `.ppc` bank is derived from (8.3). */
    fileName?: string;
    /** `#Arranger` line. */
    arranger?: string;
    /** Extra comment lines for the header. */
    notes?: string[];
    /** Scans already made of the song. */
    scans?: {
        fm?: ReturnType<typeof scanFM>;
        ssg?: ReturnType<typeof scanSSG>;
        adp?: ADPCMSample[];
    };
    /** Budget for the compiled song in bytes (default 60 000, under PMD's 64 KB). */
    maxBytes?: number;
}
/**
 * Writes a score as PMD MML for OPNAvoid, with the song's own voices and samples. A song too
 * big for PMD's 64 KB is written with less detail, level by level, until it fits.
 */
export declare function scoreToPMD(song: SongInput & {
    tags?: {
        artist?: string;
        game?: string;
    };
}, score: Score, opts?: PmdOptions): PmdExport;
