import type { Song } from '@opna/formats';
/** The parts of a parsed song the scanners read. */
export type SongInput = Pick<Song, 'kind' | 'clock' | 'real' | 'pd' | 'times' | 'cmds' | 'dur' | 'blocks' | 'q'>;
/** One note of a voice through the song. */
export interface Note {
    /** Start in seconds. */
    t: number;
    /** Pitch as a fractional MIDI note (ADPCM: 60 = original speed). */
    p: number;
    /** Duration in seconds. */
    d: number;
    /** Channel: FM 0–5, SSG 0–2, ADPCM 0. */
    ch: number;
}
/** Fields every extracted sound has. */
export interface VoiceBase {
    /** 1-based number in order of first use. */
    n: number;
    /** Times it was keyed on / played. */
    count: number;
    /** First use in seconds. */
    t: number;
    notes: Note[];
}
export interface FMOperator {
    ar: number;
    dr: number;
    sr: number;
    rr: number;
    sl: number;
    tl: number;
    ks: number;
    ml: number;
    /** Raw DT register value 0–7 (bit 2 is the sign). */
    dt: number;
    am: number;
    ssg: number;
    /** This slot is a carrier in the voice's algorithm. */
    car: boolean;
}
/** An FM voice captured at key-on. `ops` run S1, S2, S3, S4. */
export interface FMVoice extends VoiceBase {
    alg: number;
    fb: number;
    ops: FMOperator[];
    ams: number;
    pms: number;
    /** Register $22 at first use. */
    lfo: number;
    /** FM channels (0–5) that played it. */
    chans: Set<number>;
}
/** An SSG instrument: level, pitch and noise every 10 ms from the start of a note. */
export interface SSGInstrument extends VoiceBase {
    /**
     * Five values per 10 ms frame: level (0–15, 16 = hardware envelope), pitch in cents
     * from the note, tone on, noise on, noise period.
     */
    f: number[];
    /** Hardware envelope `[shape, period]`, or null. */
    hw: [number, number] | null;
    /** Key of `hw` used for matching. */
    hk: string;
    /** SSG channels (0–2) that played it. */
    chans: Set<number>;
}
/** An ADPCM-B sample taken from memory when it starts. */
export interface ADPCMSample extends VoiceBase {
    /** Start and end byte addresses. */
    start: number;
    end: number;
    /** 4-bit ADPCM bytes, high nibble first. */
    data: Uint8Array;
    /** DELTA-N at first play. */
    dn: number;
    /** Level register. */
    lvl: number;
    l: number;
    r: number;
    rep: boolean;
    /** Memory type bits ($01 & 3). */
    ram: number;
    /** Sample rate in Hz. */
    rate: number;
}
export type VoiceKind = 'fm' | 'ssg' | 'adp';
