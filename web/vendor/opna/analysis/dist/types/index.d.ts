/**
 * @opna/analysis — pulls FM voices, SSG instruments and ADPCM samples out of a YM2608
 * register log, estimates its tempo, and exports them as text, WAV and ZIP.
 */
export type { ADPCMSample, FMOperator, FMVoice, Note, SSGInstrument, SongInput, VoiceBase, VoiceKind, } from './types.ts';
export { scanFM, fmVoiceRegisters, signedDetune, CARRIERS, FEEDBACK_NAMES, SLOT_OFFSETS } from './fm.ts';
export type { FMScan } from './fm.ts';
export { scanSSG, ssgKind, SSG_FRAME } from './ssg.ts';
export { scanADPCM, decodeADPCM } from './adpcm.ts';
export { analyseTempo, bpmAt } from './tempo.ts';
export type { TempoAnalysis, TempoFound, TempoUnknown, TempoSegment, TempoSource } from './tempo.ts';
export { noteStats, soloSpans } from './notes.ts';
export type { NoteStats } from './notes.ts';
export { TEXT_FORMATS, FM_FORMATS, SSG_FORMATS, ADPCM_FORMATS, fmChannelList, ssgChannelList } from './text-formats.ts';
export type { TextFormat, TextFormatId } from './text-formats.ts';
export { wavBytes, zipBytes, crc32, samplePCM, adpcmSampleFiles } from './export.ts';
export type { ZipEntry } from './export.ts';
export { furnaceFM, furnaceSSG, furnaceADPCM, furnaceFiles } from './furnace.ts';
export { furnaceSong } from './furnace-song.ts';
export type { FurnaceSongInput, FurnaceSongOptions, FurnaceSongResult } from './furnace-song.ts';
export type { FurnaceOptions, FurnaceSSGOptions, FurnaceSounds } from './furnace.ts';
export { hx, hex2, fmtTime, fmtDuration } from './format.ts';
export { analyseSong, formatSongAnalysis, leadSheet, chordsInBar, findCopies, detectChords, buildGrid, beatAt, barAt, timeAtBeat, channelKind, CHANNEL_LABELS, CHANNEL_COUNT, DRUM_NAMES, ROLE_NAMES, } from './song.ts';
export type { SongAnalysis, AnalyseSongInput, BeatGrid, ChordSegment, ChannelRole, ChannelSummary, ChannelKind, CopyRelation, DrumHit, PanSide, Role, Section, SongNote, Technique, } from './song.ts';
export { matchChord, chordName, romanNumeral, estimateKeys, fitScale, fitPentatonic, noteName, pcName, pcOf, prefersFlats, CHORD_QUALITIES, MODE_NAMES, } from './harmony.ts';
export type { ChordMatch, ChordQuality, KeyEstimate, ModeName, PitchClassProfile, ScaleFit } from './harmony.ts';
export * from './midi.ts';
export * from './remix.ts';
export * from './arrange.ts';
export * from './pmd.ts';
export * from './transcribe.ts';
