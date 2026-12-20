import type { AdpcmBlock, SongTags } from './types.ts';
export interface VGMWriteInput {
    /** YM2608 clock in Hz (7987200 on the PC-98). */
    clock: number;
    /** Write times in seconds, ascending. */
    times: ArrayLike<number>;
    /** Writes packed as `port << 16 | address << 8 | data`. */
    cmds: ArrayLike<number>;
    /** ADPCM memory images, written as data blocks before the music. */
    blocks?: readonly AdpcmBlock[];
    tags?: SongTags & {
        notes?: string;
        ripper?: string;
    };
    /** Silence after the last write, in seconds. Default 1. */
    tail?: number;
}
/**
 * Writes a YM2608 register log as an uncompressed VGM 1.51 file, with the ADPCM memory
 * as data blocks (type 0x81) and GD3 tags. The inverse of `parseVGM` for OPNA logs.
 */
export declare function writeVGM(o: VGMWriteInput): Uint8Array<ArrayBuffer>;
