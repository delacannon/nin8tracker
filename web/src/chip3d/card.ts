/** Selection of the 3D chip view. The opna-3d page drew an info card here; NIN8TRACKER only keeps the state. */
import { blkOfPin } from './datasheet.ts';
import { hooks, st, type Mode } from './state.ts';

const listeners = new Set<() => void>();
const changed = () => {
  for (const l of listeners) l();
};

/** Calls back whenever the mode or the selection changes. */
export const onSelection = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const setMode = (m: Mode) => {
  st.mode = m;
  st.card = m === 'pkg' ? 'pin' : m === 'reg' ? 'reg' : 'blk';
  hooks.mode(m);
  changed();
};
export const selPin = (n: number) => {
  st.pin = n;
  st.card = 'pin';
  if (blkOfPin[n]) st.blk = blkOfPin[n];
  hooks.sel();
  changed();
};
export const selBlk = (id: string) => {
  st.blk = id;
  st.card = 'blk';
  hooks.sel();
  changed();
};
export const selReg = (bk: number, a: number) => {
  st.reg = [bk, a];
  st.card = 'reg';
  hooks.sel();
  changed();
};
export const stopSeq = () => {
  st.seq = null;
  hooks.flash(null);
};
