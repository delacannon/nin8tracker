/**
 * The YM2608 emulator and sequencer, with no Web Audio dependency.
 * Runs in a worklet, a worker, the main thread or Node.
 */
export { Chip, MUTE_ALL, METER_COUNT, ADPCM_MEMORY_SIZE } from './chip.ts';
export type { Gains, Slot, FMChannel, RhythmVoice } from './chip.ts';
export { Player } from './player.ts';
export { decodeRhythmROM, synthDrums, RHYTHM_NAMES, RHYTHM_VOICES, RHYTHM_ROM_SIZE } from './rhythm.ts';
export { BASE_RATE, DEFAULT_CLOCK } from './tables.ts';
export type { AdpcmBlock, SongData, SSGVoiceData, AuditionKind, AuditionMessage, OPNAMessage, OPNAStatus, } from './messages.ts';
