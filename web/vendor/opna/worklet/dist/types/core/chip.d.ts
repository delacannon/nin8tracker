import { type EGState } from './tables.ts';
/** Output gains per unit. */
export interface Gains {
    fm: number;
    ssg: number;
    rhy: number;
    adp: number;
}
/** One FM operator slot. */
export interface Slot {
    dt: number;
    mul: number;
    tl: number;
    ksh: number;
    ksr: number;
    ar: number;
    d1r: number;
    d2r: number;
    rr: number;
    sl: number;
    ssg: number;
    ssgn: number;
    am: number;
    key: number;
    phase: number;
    incr: number;
    state: EGState;
    vol: number;
    volOut: number;
    shAr: number;
    selAr: number;
    shD1: number;
    selD1: number;
    shD2: number;
    selD2: number;
    shRr: number;
    selRr: number;
}
/** One FM channel: four slots in register order S1, S3, S2, S4. */
export interface FMChannel {
    s: [Slot, Slot, Slot, Slot];
    alg: number;
    fbSh: number;
    op1: [number, number];
    memV: number;
    fnum: number;
    blk: number;
    ams: number;
    pms: number;
    pl: number;
    pr: number;
    dirty: number;
}
/** One rhythm instrument's playback state. */
export interface RhythmVoice {
    on: number;
    pos: number;
    il: number;
    l: number;
    r: number;
    g: number;
}
/** Mute bits: 0–5 FM1–6, 6–8 SSG A–C, 9 rhythm, 10 ADPCM. */
export declare const MUTE_ALL = 2047;
/** Number of peak meters reported, in mute-bit order. */
export declare const METER_COUNT = 11;
/** Size of the ADPCM-B memory: 2 MB. */
export declare const ADPCM_MEMORY_SIZE: number;
/**
 * Emulates one YM2608 (OPNA): FM, SSG, ADPCM-B and rhythm.
 *
 * `write(port, addr, data)` takes register writes; `sample()` advances one chip sample
 * (φM / 144, about 55.5 kHz at 7.9872 MHz) and leaves the stereo mix in `L` and `R`.
 */
export declare class Chip {
    /** ADPCM-B memory. */
    readonly mem: Uint8Array<ArrayBuffer>;
    rbuf: Float32Array[];
    rrate: number[];
    romLoaded: boolean;
    g: Gains;
    /** Mute mask, see MUTE_ALL. */
    mute: number;
    /** Peak levels since last reset, in mute-bit order. */
    readonly pk: Float32Array<ArrayBuffer>;
    private readonly v;
    clock: number;
    /** Clock divider: 2 for YM2608, 1 for YM2203 / PSG. */
    pd: number;
    fmRate: number;
    ssgPer: number;
    pres: number;
    ch: FMChannel[];
    fnH: number;
    fnH3: number;
    s3fn: number[];
    s3blk: number[];
    mode27: number;
    egT: number;
    egCnt: number;
    lfoOn: number;
    lfoPer: number;
    lfoT: number;
    lfoPos: number;
    lfoAM: number;
    lfoPM: number;
    /** SSG registers $00–$0F. */
    sr: Uint8Array<ArrayBuffer>;
    tp: number[];
    tc: number[];
    tb: number[];
    np: number;
    nc: number;
    rng: number;
    nb: number;
    ep: number;
    ec: number;
    eStep: number;
    eAtt: number;
    eHold: number;
    eAlt: number;
    eHolding: number;
    eVol: number;
    ssgAcc: number;
    so: number[];
    rtl: number;
    rhy: RhythmVoice[];
    /** ADPCM registers $00–$10 (A1 = 1). */
    ar: Uint8Array<ArrayBuffer>;
    ps: number;
    busy: number;
    start: number;
    end: number;
    limit: number;
    addr: number;
    seek: number;
    nowStep: number;
    acc: number;
    prev: number;
    dlt: number;
    nowData: number;
    dn: number;
    lvl: number;
    aL: number;
    aR: number;
    fifo: number[];
    nib: number;
    cur: number;
    adpOut: number;
    /** Left output of the last sample. */
    L: number;
    /** Right output of the last sample. */
    R: number;
    constructor();
    /** Sets the master clock and divider (2 = YM2608, 1 = YM2203/PSG), then resets. */
    setup(clock: number, pd: number): void;
    private rates;
    reset(): void;
    /** Replaces one rhythm instrument with a float buffer at `rate` Hz. */
    setRhythm(i: number, data: Float32Array, rate?: number): void;
    /** Loads the 8 KB rhythm ROM. */
    setRhythmROM(rom: ArrayLike<number>): void;
    /** Writes a register. `port` is A1 (0 or 1). */
    write(port: number, a: number, v: number): void;
    private comW;
    private fmW;
    private refresh;
    private slotF;
    private egRates;
    /** Recomputes a slot's output attenuation. */
    vo(s: Slot): void;
    private keyOn;
    private keyOff;
    private ssgEG;
    private egStep;
    private calc;
    private ssgW;
    private ssgRun;
    private rhyW;
    private rhyGain;
    /** ADPCM-B register write (A1 = 1, $00–$10). */
    adpW(a: number, v: number): void;
    private adr;
    private adpRun;
    /** Advances one chip sample; the result is in `L` and `R`. */
    sample(): void;
}
