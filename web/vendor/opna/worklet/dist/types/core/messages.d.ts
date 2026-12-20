import type { Gains } from './chip.ts';
/** An ADPCM memory image to preload: `data` goes to `addr` in the 2 MB ADPCM-B memory. */
export interface AdpcmBlock {
    addr: number;
    data: Uint8Array;
}
/**
 * A register-write log ready to play.
 *
 * Each write is packed in `cmds` as `port << 16 | address << 8 | data` (port is A1),
 * with its time in seconds in the matching slot of `times` (sorted ascending).
 */
export interface SongData {
    /** Master clock φM in Hz (for PSG logs, twice the AY clock). */
    clock: number;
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
    /** ADPCM memory images. */
    blocks: AdpcmBlock[];
}
/** An SSG instrument for the audition keyboard: 10 ms frames. */
export interface SSGVoiceData {
    /**
     * Five values per frame: level (0–15, 16 = hardware envelope), pitch offset in cents,
     * tone on (0/1), noise on (0/1), noise period.
     */
    f: ArrayLike<number>;
    /** Hardware envelope `[shape, period]`, or null. */
    hw: readonly [number, number] | null;
}
export type AuditionKind = 'fm' | 'ssg' | 'adp';
export type AuditionMessage = {
    type: 'aud';
    op: 'voice';
    regs: readonly (readonly [number, number])[];
    lfo: number;
    kind?: AuditionKind;
} | {
    type: 'aud';
    op: 'ssgvoice';
    v: SSGVoiceData;
    kind?: AuditionKind;
} | {
    type: 'aud';
    op: 'adpvoice';
    data: Uint8Array;
    dn: number;
    lvl: number;
    rep: boolean;
    kind?: AuditionKind;
} | {
    type: 'aud';
    op: 'on' | 'off';
    note: number;
    kind?: AuditionKind;
} | {
    type: 'aud';
    op: 'alloff';
    kind?: AuditionKind;
};
/** Messages from the page to the engine. */
export type OPNAMessage = ({
    type: 'load';
    autoplay?: boolean;
} & SongData) | {
    type: 'play';
} | {
    type: 'pause';
} | {
    type: 'stop';
} | {
    type: 'seek';
    t: number;
} | {
    type: 'mix';
    g: Partial<Gains>;
    master?: number | null;
} | {
    type: 'mute';
    mask: number;
} | {
    type: 'solo';
    on: boolean;
    spans?: Float64Array | null;
} | {
    type: 'loop';
    forever: boolean;
} | {
    type: 'rom';
    data: Uint8Array;
} | {
    type: 'rwav';
    i: number;
    data: Float32Array;
    rate: number;
} | {
    type: 'rsynth';
} | AuditionMessage;
/** Status from the engine, sent every 2048 frames, after each message and at the end of a song. */
export interface OPNAStatus {
    type: 'st';
    /** Song position in seconds. */
    t: number;
    playing: boolean;
    /** The song has finished. */
    end: boolean;
    /** A rhythm ROM is loaded. */
    rom: boolean;
    /** Register values, bank × 256 + address. */
    regs: Uint8Array;
    /** Write counts since the last status, bank × 256 + address. */
    dirty: Uint8Array;
    /** Peak levels since the last status, in mute-bit order. */
    pk: Float32Array;
    /** This status follows a seek or load: every register changed. */
    full: boolean;
}
