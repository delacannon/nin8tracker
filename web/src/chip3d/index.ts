/**
 * YM2608 in 3D: the scene of the opna-3d project (MIT), in the NIN8TRACKER palette.
 * Loaded on demand, as it brings three.js with it.
 */
import { FI, hx, PINS, blkOfReg, byId, chanOfReg, litFor, regAt, regWho } from './datasheet.ts';
import { GN, UN } from './dom.ts';
import { PL, st } from './state.ts';

export { init3D, type Scene3D } from './scene3d.ts';
export { setMode, onSelection, selReg } from './card.ts';
export { ALG, ALGD } from './datasheet.ts';
export { hooks, st, PL, type LiveStatus, type Mode } from './state.ts';

export interface SelectionText {
  title: string;
  text: string;
}

/** What is selected in the scene, in words. */
export function describeSelection(): SelectionText {
  if (st.card === 'pin') {
    const p = PINS[st.pin];
    return p ? { title: `Pin ${st.pin} · ${p.name}`, text: `${p.dir} · ${GN[p.g] ?? ''}` } : { title: '', text: '' };
  }
  if (st.card === 'reg') {
    const [bk, a] = st.reg,
      e = regAt[bk]?.[a];
    if (!e) return { title: `${hx(a)} · A1 = ${bk}`, text: 'unused' };
    const who = regWho(bk, a, e);
    return { title: `${hx(a)} · A1 = ${bk}`, text: e.t + (who ? ' · ' + who : '') };
  }
  const b = byId[st.blk];
  return b ? { title: b.n.replace('\n', ' '), text: `${UN[b.u] ?? ''} · ${b.s}` } : { title: '', text: '' };
}

export interface RegField {
  name: string;
  /** Highest and lowest bit. */
  hi: number;
  lo: number;
  help: string;
}

/** The fields of a register, from bit 7 down; null for an unused address. */
export function regFields(bk: number, a: number): { name: string; who: string; fields: RegField[] } | null {
  const e = regAt[bk]?.[a];
  if (!e) return null;
  return {
    name: e.t,
    who: regWho(bk, a, e),
    fields: e.f.map(([name, hi, lo]) => ({ name, hi, lo, help: FI[name] ?? '' })).sort((x, y) => y.hi - x.hi),
  };
}

/** True when a write belongs to the channel followed (0–5 FM, 6–8 SSG; -1 follows all). */
export function writeFollows(follow: number, bk: number, a: number, value: number): boolean {
  if (follow < 0) return true;
  // the key-on register is shared: its value names the channel
  if (a === 0x28 && !bk) return (value & 3) + (value & 4 ? 3 : 0) === follow;
  const e = regAt[bk]?.[a];
  return !!e && litFor(follow, chanOfReg(bk, a, e));
}

/** A register write in words, and the blocks its pulse runs through. */
export function describeWrite(bk: number, a: number, value: number): SelectionText | null {
  const e = regAt[bk]?.[a];
  if (!e) return null;
  const who = regWho(bk, a, e),
    to = blkOfReg(bk, a, e),
    name = (id: string) => (byId[id]?.n ?? id).replace('\n', ' ');
  // the traces run bus → registers → block; the operators and the mixer sit behind the phase generator
  const via = to === 'op' ? ['pg'] : to === 'acc' ? ['pg', 'op'] : [];
  const path = ['bus', 'reg', ...via, ...(to === 'reg' ? [] : [to])].map(name).join(' › ');
  return { title: `${hx(a)} ← ${hx(value)}${bk ? ' · A1' : ''}`, text: `${e.t}${who ? ' · ' + who : ''} · D0–D7 › ${path}` };
}

/** Tells the scene whether a song is there to light it. */
export function setLoaded(loaded: boolean): void {
  PL.loaded = loaded;
}
