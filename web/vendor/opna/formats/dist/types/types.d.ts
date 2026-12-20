/** Which sound chip a log drives. */
export type ChipKind = 'opna' | 'opn' | 'psg';
/** An ADPCM memory image: `data` goes to `addr` in the ADPCM-B memory. */
export interface AdpcmBlock {
    addr: number;
    data: Uint8Array;
}
/** Song metadata. VGM fills title, game, system, artist, year; S98 v3 can add any key. */
export interface SongTags {
    title?: string;
    game?: string;
    system?: string;
    artist?: string;
    year?: string;
    [key: string]: string | undefined;
}
/**
 * A parsed register-write log.
 *
 * Each write is packed in `cmds` as `port << 16 | address << 8 | data` (port is A1),
 * with its time in seconds in the matching slot of `times`.
 * Structurally compatible with `SongData` from `@opna/worklet`.
 */
export interface Song {
    kind: ChipKind;
    /** Chip name for display, e.g. 'YM2608'. */
    chip: string;
    /** Clock the engine runs at (twice the real clock for AY/PSG logs). */
    clock: number;
    /** The chip's real clock in Hz. */
    real: number;
    /** Clock divider: 2 for YM2608, 1 for YM2203 / PSG. */
    pd: number;
    times: Float64Array;
    cmds: Uint32Array;
    /** Index of the first write in the loop, or -1. */
    loopIdx: number;
    /** Loop start in seconds. */
    loopT: number;
    /** Duration in seconds. */
    dur: number;
    blocks: AdpcmBlock[];
    tags: SongTags;
    /** Format and version, e.g. 'VGM 1.51'. */
    format: string;
    /** Time resolution of the log in seconds (1/44100 for VGM). */
    q: number;
}
