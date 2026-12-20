import { toggleRecording } from './record'
import type { FurnacePlayer } from './player'

/**
 * Furnace's default note keys (physical key positions, like the native app):
 * Z S X D C V G B H N J M = lower octave, Q 2 W 3 E R 5 T 6 Y 7 U I 9 O 0 P [ ] = upper octaves.
 * values: semitones from the current octave; 100 = note off, 101 = off + release, 102 = macro release.
 */
export const NOTE_KEYS: Record<string, number> = {
  KeyZ: 0,
  KeyS: 1,
  KeyX: 2,
  KeyD: 3,
  KeyC: 4,
  KeyV: 5,
  KeyG: 6,
  KeyB: 7,
  KeyH: 8,
  KeyN: 9,
  KeyJ: 10,
  KeyM: 11,
  KeyQ: 12,
  Digit2: 13,
  KeyW: 14,
  Digit3: 15,
  KeyE: 16,
  KeyR: 17,
  Digit5: 18,
  KeyT: 19,
  Digit6: 20,
  KeyY: 21,
  Digit7: 22,
  KeyU: 23,
  KeyI: 24,
  Digit9: 25,
  KeyO: 26,
  Digit0: 27,
  KeyP: 28,
  BracketLeft: 29,
  BracketRight: 31,
  Digit1: 100,
  Tab: 100,
  Equal: 101,
  Backquote: 102,
}

const HEX_KEYS: Record<string, number> = {
  Digit0: 0,
  Digit1: 1,
  Digit2: 2,
  Digit3: 3,
  Digit4: 4,
  Digit5: 5,
  Digit6: 6,
  Digit7: 7,
  Digit8: 8,
  Digit9: 9,
  Numpad0: 0,
  Numpad1: 1,
  Numpad2: 2,
  Numpad3: 3,
  Numpad4: 4,
  Numpad5: 5,
  Numpad6: 6,
  Numpad7: 7,
  Numpad8: 8,
  Numpad9: 9,
  KeyA: 10,
  KeyB: 11,
  KeyC: 12,
  KeyD: 13,
  KeyE: 14,
  KeyF: 15,
}

/** keyboard shortcuts shown in the Keys menu. same defaults as native Furnace. */
export const KEY_HELP: { group: string; keys: [string, string][] }[] = [
  {
    group: 'Playback',
    keys: [
      ['Enter', 'Play / stop'],
      ['F5', 'Play from start'],
      ['F2', 'Record the screen to WebM: plays the song twice, then stops'],
      ['Shift+Enter', 'Play from cursor'],
      ['Ctrl+Enter', 'Play selected rows once'],
      ['F12', 'Panic'],
    ],
  },
  {
    group: 'Notes',
    keys: [
      ['Z S X D C V G B H N J M', 'Lower octave'],
      ['Q 2 W 3 E R 5 T 6 Y 7 U', 'Upper octave'],
      ['I 9 O 0 P [ ]', 'Third octave'],
      ['1 / Tab', 'Note off'],
      ['=', 'Off + release'],
      ['`', 'Macro release'],
      ['Num * /', 'Octave up / down'],
      ['Shift+Num * /', 'Instrument next / prev'],
      ['Ctrl+Num * /', 'Edit step up / down'],
    ],
  },
  {
    group: 'Pattern',
    keys: [
      ['Space', 'Edit mode'],
      ['Arrows', 'Move cursor'],
      ['PgUp / PgDn', 'Move 16 rows'],
      ['Home / End', 'Pattern start / end'],
      ['Shift+Arrows', 'Select'],
      ['Ctrl+A', 'Select all'],
      ['0-9 A-F', 'Hex value'],
      ['Del', 'Clear'],
      ['Backspace', 'Pull delete'],
      ['Ins', 'Insert row'],
    ],
  },
  {
    group: 'Edit',
    keys: [
      ['Ctrl+C / X / V', 'Copy / cut / paste'],
      ['Ctrl+Shift+V', 'Paste mix'],
      ['Ctrl+Z / Y', 'Undo / redo'],
      ['Ctrl+F1 / F2', 'Transpose -1 / +1'],
      ['Ctrl+F3 / F4', 'Transpose -12 / +12'],
      ['Ctrl+Shift+F1-F4', 'Values -1 +1 -16 +16'],
      ['Alt+F9 / F10', 'Mute / solo channel'],
      ['Alt+Shift+F9', 'Unmute all'],
      ['Ctrl+O / S', 'Open / save .fur'],
    ],
  },
]

export interface KeyActions {
  open: () => void
  save: () => void
}

function isTextTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  if (target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) return true
  if (target instanceof HTMLInputElement) return !['checkbox', 'radio', 'range', 'button'].includes(target.type)
  return false
}

function isControl(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.closest('button, a, summary, input, [role="tab"]') !== null
}

/** installs Furnace's default keyboard layout. returns the cleanup function. */
export function installKeys(player: FurnacePlayer, actions: KeyActions): () => void {
  const onKeyDown = (ev: KeyboardEvent) => {
    if (isTextTarget(ev.target)) return
    const state = player.getState()
    if (!state.song) {
      if ((ev.ctrlKey || ev.metaKey) && ev.code === 'KeyO') {
        ev.preventDefault()
        actions.open()
      }
      return
    }
    const cmd = ev.ctrlKey || ev.metaKey
    const { shiftKey: shift, altKey: alt, code } = ev
    // keep native behaviour of focused buttons / links / checkboxes
    if (isControl(ev.target) && !cmd && !alt && (code === 'Enter' || code === 'Space' || code === 'Tab')) return

    const done = () => ev.preventDefault()
    const coarse = 16
    const col = player.columns[player.cursorX]

    if (cmd) {
      switch (code) {
        case 'Enter':
        case 'NumpadEnter':
          player.playSelection()
          return done()
        case 'KeyO':
          actions.open()
          return done()
        case 'KeyS':
          actions.save()
          return done()
        case 'KeyZ':
          if (shift) player.redo()
          else player.undo()
          return done()
        case 'KeyY':
          player.redo()
          return done()
        case 'KeyA':
          player.selectAll()
          return done()
        case 'KeyC':
          player.copy()
          return done()
        case 'KeyX':
          if (state.editMode) player.cut()
          else player.copy()
          return done()
        case 'KeyV':
          if (state.editMode) player.paste(shift)
          return done()
        case 'NumpadMultiply':
          player.setEditStep(state.editStep + 1)
          return done()
        case 'NumpadDivide':
          player.setEditStep(state.editStep - 1)
          return done()
        case 'F1':
        case 'F2':
        case 'F3':
        case 'F4': {
          if (!state.editMode) return done()
          const big = code === 'F3' || code === 'F4'
          const sign = code === 'F2' || code === 'F4' ? 1 : -1
          if (shift) player.changeValues(sign * (big ? 16 : 1))
          else player.transpose(sign * (big ? 12 : 1))
          return done()
        }
      }
      return
    }

    if (alt) {
      if (code === 'F9') {
        if (shift) player.muteAll(false)
        else if (col) player.setMute(col.chan, !state.muted[col.chan])
        return done()
      }
      if (code === 'F10' && col) {
        player.solo(col.chan)
        return done()
      }
      if (code === 'ArrowLeft' || code === 'ArrowRight') {
        player.moveChannel(code === 'ArrowLeft' ? -1 : 1)
        return done()
      }
      return
    }

    switch (code) {
      case 'Enter':
      case 'NumpadEnter':
        if (shift) player.playFromCursor()
        else player.toggle()
        return done()
      case 'F5':
        player.playFromStart()
        return done()
      case 'F2':
        toggleRecording()
        return done()
      case 'F12':
        player.panic()
        return done()
      case 'Escape':
        if (shift) player.panic()
        else player.clearSelection()
        return
      case 'Space':
        player.toggleEdit()
        return done()
      case 'NumpadMultiply':
        if (shift) player.stepInstrument(1)
        else player.setOctave(state.octave + 1)
        return done()
      case 'NumpadDivide':
        if (shift) player.stepInstrument(-1)
        else player.setOctave(state.octave - 1)
        return done()
      case 'ArrowUp':
        player.moveCursor(0, -1, shift)
        return done()
      case 'ArrowDown':
        player.moveCursor(0, 1, shift)
        return done()
      case 'ArrowLeft':
        player.moveCursor(-1, 0, shift)
        return done()
      case 'ArrowRight':
        player.moveCursor(1, 0, shift)
        return done()
      case 'PageUp':
        player.moveCursor(0, -coarse, shift)
        return done()
      case 'PageDown':
        player.moveCursor(0, coarse, shift)
        return done()
      case 'Home':
        if (shift) player.moveCursor(0, -1)
        else player.cursorHome(false)
        return done()
      case 'End':
        if (shift) player.moveCursor(0, 1)
        else player.cursorHome(true)
        return done()
      case 'Delete':
        if (state.editMode) player.deleteCells()
        return done()
      case 'Backspace':
        if (state.editMode) player.shiftRows('pull')
        return done()
      case 'Insert':
        if (state.editMode) player.shiftRows('insert')
        return done()
    }

    if (shift) return

    // value entry on instrument / volume / effect columns
    if (state.editMode && col && col.kind !== 'note') {
      const digit = HEX_KEYS[code]
      if (digit !== undefined) {
        if (!ev.repeat) player.inputHex(digit)
        return done()
      }
      return
    }

    const note = NOTE_KEYS[code]
    if (note === undefined) return
    done()
    if (ev.repeat) return
    if (note >= 100) {
      if (state.editMode) player.inputNote(note)
      return
    }
    if (!player.keyNoteOn(code, note)) return
    if (state.editMode && col?.kind === 'note') player.inputNote(note)
  }

  const onKeyUp = (ev: KeyboardEvent) => player.keyNoteOff(ev.code)
  const onBlur = () => player.releaseAllKeys()

  window.addEventListener('keydown', onKeyDown)
  window.addEventListener('keyup', onKeyUp)
  window.addEventListener('blur', onBlur)
  return () => {
    window.removeEventListener('keydown', onKeyDown)
    window.removeEventListener('keyup', onKeyUp)
    window.removeEventListener('blur', onBlur)
  }
}
