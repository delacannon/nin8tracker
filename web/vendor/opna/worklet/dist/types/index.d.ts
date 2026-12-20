/**
 * @opna/worklet — a YM2608 (OPNA) emulator in an AudioWorklet.
 *
 * - `createOPNA(ctx)` loads the processor and returns a typed controller.
 * - `@opna/worklet/core` has the emulator itself (Chip, Player) with no Web Audio dependency.
 * - `@opna/worklet/processor` is the processor module, if you load it yourself.
 */
export { createOPNA, processorUrl } from './client.ts';
export type { OPNA, OPNAAudition, OPNAMode, CreateOPNAOptions, LoadOptions, StatusListener } from './client.ts';
export { PROCESSOR_NAME, STATUS_INTERVAL } from './constants.ts';
export * from './core/index.ts';
