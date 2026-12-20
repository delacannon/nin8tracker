import { Chip } from './chip.ts';
import type { OPNAMessage, OPNAStatus } from './messages.ts';
/**
 * Sequences a register log on a Chip, resamples it to the output rate and handles
 * loops, fades, seeking, mutes, solo and a separate audition chip for the keyboard.
 */
export declare class Player {
    readonly rate: number;
    readonly chip: Chip;
    /** Last value written to each register, bank × 256 + address. */
    readonly regs: Uint8Array<ArrayBuffer>;
    /** Write counts since the last status. */
    readonly dirty: Uint8Array<ArrayBuffer>;
    n: number;
    idx: number;
    t: number;
    playing: boolean;
    forever: boolean;
    master: number;
    endFlag: boolean;
    full: boolean;
    private times;
    private cmds;
    private loopIdx;
    private loopT;
    private dur;
    private blocks;
    private passes;
    private fadeLeft;
    private fadeLen;
    private tail;
    private frac;
    private pL;
    private pR;
    private cL;
    private cR;
    private dcL;
    private dcR;
    private dxL;
    private dxR;
    private userMute;
    private solo;
    private soloCnt;
    private aud;
    private afrac;
    private aP;
    private aC;
    private aPr;
    private aCr;
    private aIdle;
    private aOn;
    private aHeld;
    private aFree;
    private sv;
    private sch;
    private sFree;
    private sAcc;
    private sClock;
    private av;
    private adpNote;
    constructor(rate: number);
    /** Handles one message from the page. */
    msg(m: OPNAMessage): void;
    private audMsg;
    private ssgClk;
    private ssgOn;
    private ssgFrame;
    private adpOn;
    private setSolo;
    private soloMask;
    private load;
    private apply;
    /** Resets the chip and re-applies every write up to `t` seconds. */
    seekTo(t: number): void;
    private step;
    private finish;
    /** Renders `n` stereo frames at the output rate. */
    render(L: Float32Array, R: Float32Array, n: number): void;
    /** Snapshot for the page; clears the dirty counts and peak meters. */
    status(): OPNAStatus;
}
