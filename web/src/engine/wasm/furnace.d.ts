export interface FurnaceModule {
  HEAPU8: Uint8Array
  HEAP16: Int16Array
  HEAP32: Int32Array
  HEAPF32: Float32Array
  UTF8ToString(ptr: number): string
  stringToUTF8(str: string, ptr: number, maxBytes: number): void
  lengthBytesUTF8(str: string): number
  _malloc(size: number): number
  _free(ptr: number): void
  _fw_init(rate: number): number
  _fw_version(): number
  _fw_load(data: number, len: number, name: number): number
  _fw_new(kind: number): number
  _fw_ins_add(type: number): number
  _fw_ins_stash(data: number, len: number, name: number): number
  _fw_ins_stash_list(): number
  _fw_ins_stash_take(index: number): number
  _fw_ins_stash_clear(): void
  _fw_order_op(op: number, pos: number): number
  _fw_set_repeat_pattern(on: number): void
  _fw_song_set_speeds(vals: number, len: number): number
  _fw_orders_restore(data: number, len: number): number
  _fw_subsong_add(): number
  _fw_subsong_remove(index: number): number
  _fw_subsong_set_name(index: number, name: number): number
  _fw_ins_del(index: number): number
  _fw_ins_dup(index: number): number
  _fw_ins_move(index: number, dir: number): number
  _fw_chan_set_effect_cols(chan: number, cols: number): number
  _fw_order_set(chan: number, order: number, pattern: number): number
  _fw_song_set_text(which: number, text: number): number
  _fw_song_set_timing(speed: number, hz: number, patLen: number, hiA: number, hiB: number): number
  _fw_last_error(): number
  _fw_warnings(): number
  _fw_song_info(): number
  _fw_order_data(order: number): number
  _fw_order_pattern(chan: number, order: number): number
  _fw_play(): void
  _fw_stop(): void
  _fw_is_playing(): number
  _fw_set_order(order: number): void
  _fw_set_subsong(index: number): void
  _fw_mute(chan: number, mute: number): void
  _fw_get_order(): number
  _fw_get_row(): number
  _fw_render(frames: number): number
  _fw_out(chan: number): number
  _fw_chan_peak(chan: number): number
  _fw_reg_pool(sys: number): number
  _fw_reg_pool_size(): number
  _fw_orders(): number
  _fw_ins_get(index: number): number
  _fw_ins_set_param(index: number, op: number, name: number, value: number): number
  _fw_ins_set_macro(
    index: number,
    type: number,
    len: number,
    loop: number,
    rel: number,
    speed: number,
    values: number,
  ): number
  _fw_ins_set_name(index: number, name: number): number
  _fw_sample_add(pcm: number, frames: number, rate: number, name: number): number
  _fw_sample_del(index: number): number
  _fw_sample_set(index: number, name: number, rate: number, loop: number): number
  _fw_sample_preview(index: number): number
  _fw_note_on(ins: number, note: number): number
  _fw_note_off(note: number): void
  _fw_note_off_all(): void
  _fw_save(): number
  _fw_pat_set(order: number, chan: number, row: number, col: number, value: number): number
  _fw_play_row(row: number): number
  _fw_chip_set_mix(index: number, vol: number, pan: number, panFR: number): number
  _fw_chip_set_flags(index: number, flags: number): number
  _fw_ins_set_type(index: number, type: number): number
  _fw_export(kind: number, loop: number): number
  _fw_effect_desc(effect: number, chan: number): number
  _fw_crop_begin(order: number, from: number, to: number): number
  _fw_crop_end(): void
  _fw_render_begin(loops: number): number
  _fw_render_end(): void
  _fw_save_data(): number
}

export default function createFurnaceModule(options?: {
  print?: (text: string) => void
  printErr?: (text: string) => void
}): Promise<FurnaceModule>
