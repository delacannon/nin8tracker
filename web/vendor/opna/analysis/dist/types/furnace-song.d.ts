import { type FMScan } from './fm.ts';
import type { BeatGrid } from './song.ts';
import type { ADPCMSample, SongInput } from './types.ts';
export interface FurnaceSongOptions {
    name?: string;
    author?: string;
    fm?: FMScan;
    adp?: readonly ADPCMSample[];
    /** Beat grid from `analyseSong`: sets row colours and lines patterns up with bars. */
    grid?: BeatGrid;
    /**
     * `auto` (default) writes a YM2203 module when the log only plays what that chip has: FM1–3 and
     * the SSG, with no panning, LFO, rhythm or ADPCM. `opna` always writes a YM2608 module.
     */
    chip?: 'auto' | 'opna';
    /**
     * `auto` (default) makes a row as long as a step of the music: when the sound only changes on
     * every k-th tick, a row is k ticks. `ticks` keeps one row per tick of the log.
     */
    rows?: 'auto' | 'ticks';
}
export interface FurnaceSongResult {
    bytes: Uint8Array<ArrayBuffer>;
    /** The chip of the module. */
    chip: 'YM2608' | 'YM2203';
    rows: number;
    orders: number;
    notes: number;
    effects: number;
    instruments: {
        fm: number;
        ssg: number;
        adpcm: number;
    };
    /** Start of each row in seconds, as in the log. */
    rowTimes: readonly number[];
    /** Things in the log the module does not reproduce. */
    warnings: string[];
}
/** Song fields the transcription reads; the loop is optional. */
export type FurnaceSongInput = SongInput & {
    loopIdx?: number;
};
/** The whole song as a YM2608 or YM2203 Furnace module (.fur): notes, volumes and register effects. */
export declare function furnaceSong(song: FurnaceSongInput, opts?: FurnaceSongOptions): FurnaceSongResult;
