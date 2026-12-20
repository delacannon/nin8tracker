import { useSyncExternalStore } from 'react'
import { getPlayer } from './player'

/** times the song plays through before the recording stops by itself */
const PASSES = 2
/** the position runs a little ahead of what is heard: let the last notes through */
const TAIL_MS = 400
/** VP8 first: it encodes several times faster than VP9 live, so frames are not dropped */
const MIME = ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']

export interface RecordState {
  recording: boolean
  /** the video is being encoded and written */
  saving: boolean
  /** where the last one went, when a local recorder wrote it */
  saved: string
  /** pass being played, from 1 */
  pass: number
  error: string
}

let state: RecordState = { recording: false, saving: false, saved: '', pass: 0, error: '' }
const listeners = new Set<() => void>()
const set = (patch: Partial<RecordState>) => {
  state = { ...state, ...patch }
  for (const l of listeners) l()
}

export function useRecording(): RecordState {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l)
      return () => listeners.delete(l)
    },
    () => state,
  )
}

let finish: (() => void) | null = null
let starting = false

/** ends the recording now and saves what was captured */
export function stopRecording() {
  finish?.()
}

export function toggleRecording() {
  if (state.saving) return
  if (state.recording) stopRecording()
  else void startRecording()
}

/** something that takes the pictures and the sound while the song plays */
interface Capture {
  /** ends it and saves the video */
  stop: () => Promise<void>
  /** called when the capture ends from outside (sharing stopped, full screen left) */
  onLost: (cb: () => void) => void
}

/**
 * `pnpm rec` runs ffmpeg beside the browser and opens the app with `?rec=<port>.<token>`:
 * the screen is then captured outside the page, which costs it no frames.
 */
const local = (() => {
  const match = /^(\d+)\.(\w+)$/.exec(new URLSearchParams(location.search).get('rec') ?? '')
  return match ? { port: match[1], token: match[2] } : null
})()

export const localRecorder = local !== null

async function ask(path: 'start' | 'stop', body: unknown): Promise<Record<string, string>> {
  if (!local) throw new Error('no local recorder')
  const res = await fetch(`http://127.0.0.1:${local.port}/${path}?token=${local.token}`, { method: 'POST', body: JSON.stringify(body) }).catch(() => null)
  if (!res) throw new Error('the local recorder is not running (pnpm rec)')
  const data = (await res.json().catch(() => ({}))) as Record<string, string>
  if (!res.ok) throw new Error(data.error ?? `recorder error ${res.status}`)
  return data
}

/** full screen, then ffmpeg grabs that part of the display */
async function localCapture(name: string): Promise<Capture> {
  if (!document.fullscreenElement) {
    await document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => undefined)
    // the layout settles, and the browser's "press Esc" note goes away
    await new Promise((resolve) => setTimeout(resolve, document.fullscreenElement ? 2500 : 300))
  }
  const dpr = window.devicePixelRatio
  // full screen: the page is the monitor. In a window: below its title bar, inside its borders
  const full = document.fullscreenElement !== null
  const x = full ? window.screenX : window.screenX + (window.outerWidth - window.innerWidth) / 2
  const y = full ? window.screenY : window.screenY + (window.outerHeight - window.innerHeight) - (window.outerWidth - window.innerWidth) / 2
  await ask('start', { x: x * dpr, y: y * dpr, w: window.innerWidth * dpr, h: window.innerHeight * dpr, name })
  let lost: (() => void) | null = null
  const onFull = () => {
    if (!document.fullscreenElement) lost?.()
  }
  if (full) document.addEventListener('fullscreenchange', onFull)
  return {
    onLost: (cb) => {
      lost = cb
    },
    stop: async () => {
      document.removeEventListener('fullscreenchange', onFull)
      set({ saving: true })
      try {
        const [result] = await Promise.all([ask('stop', {}), full && document.fullscreenElement ? document.exitFullscreen().catch(() => undefined) : undefined])
        set({ saved: result.file ?? '' })
      } finally {
        set({ saving: false })
      }
    },
  }
}

/** the browser's own screen sharing and encoder: no setup, but it takes frames from the page */
async function browserCapture(name: string): Promise<Capture | null> {
  const player = getPlayer()
  if (!navigator.mediaDevices?.getDisplayMedia || typeof MediaRecorder === 'undefined') throw new Error('This browser cannot record the screen.')
  let screen: MediaStream
  try {
    // not in the DOM types yet: offer this tab first, and let it be picked.
    // a 2560-wide tab at 60 fps is more than a live encoder keeps up with: the browser scales it down to fit 1080p
    const options = { video: { frameRate: { ideal: 60, max: 60 }, width: { max: 1920 }, height: { max: 1080 } }, audio: false, preferCurrentTab: true, selfBrowserSurface: 'include' }
    screen = await navigator.mediaDevices.getDisplayMedia(options as DisplayMediaStreamOptions)
  } catch (err) {
    // NotAllowedError: the picker was dismissed, nothing to say
    if (err instanceof DOMException && err.name === 'NotAllowedError') return null
    throw err
  }
  // smooth motion over per-frame sharpness: without the hint a screen capture drops frames to stay crisp
  for (const track of screen.getVideoTracks()) track.contentHint = 'motion'
  const audio = player.captureAudio()
  const stream = new MediaStream([...screen.getVideoTracks(), ...audio.stream.getAudioTracks()])
  const mimeType = MIME.find((type) => MediaRecorder.isTypeSupported(type)) ?? ''
  const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 12_000_000, audioBitsPerSecond: 192_000 })
  const chunks: Blob[] = []
  recorder.ondataavailable = (ev) => {
    if (ev.data.size > 0) chunks.push(ev.data)
  }
  const stopped = new Promise<void>((resolve) => {
    recorder.onstop = () => resolve()
  })
  recorder.start(1000)
  return {
    // sharing stopped from the browser's own bar
    onLost: (cb) => screen.getVideoTracks()[0]?.addEventListener('ended', cb),
    stop: async () => {
      if (recorder.state !== 'inactive') recorder.stop()
      await stopped
      for (const track of screen.getTracks()) track.stop()
      audio.release()
      if (chunks.length === 0) return
      const url = URL.createObjectURL(new Blob(chunks, { type: 'video/webm' }))
      const link = document.createElement('a')
      link.href = url
      link.download = `${name}.webm`
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 10_000)
    },
  }
}

/**
 * Records the screen with the song into a WebM file. The song starts from the top and the
 * recording stops by itself once it has played through twice. With `pnpm rec` ffmpeg does
 * the capture; otherwise the browser asks which window to share and encodes it itself.
 */
export async function startRecording() {
  const player = getPlayer()
  if (state.recording || state.saving || starting || !player.getState().song) return
  starting = true
  set({ error: '', saved: '' })
  const name = player.getState().fileName.replace(/\.[^.]+$/, '') || 'song'
  let capture: Capture | null
  try {
    capture = await (local ? localCapture(name) : browserCapture(name))
  } catch (err) {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined)
    set({ error: `Could not record the screen: ${err instanceof Error ? err.message : String(err)}` })
    capture = null
  }
  starting = false
  if (!capture) return
  const taking = capture

  let done = false
  let started = false
  let wraps = 0
  let last = -1
  let tail = 0
  const end = () => {
    if (done) return
    done = true
    finish = null
    window.clearTimeout(tail)
    offPosition()
    offState()
    set({ recording: false, pass: 0 })
    taking.stop().catch((err: unknown) => set({ error: `Could not save the recording: ${err instanceof Error ? err.message : String(err)}` }))
  }
  finish = () => {
    if (player.getState().playing) player.stop()
    end()
  }
  taking.onLost(() => finish?.())

  // a looped pattern would never reach the end of the song
  if (player.getState().loop) player.setLoop('off')
  const offPosition = player.onPosition(() => {
    if (!started || done) return
    const { order, row } = player.position
    const at = order * 1000 + row
    // the song went back: its end, or its loop point
    if (at < last && ++wraps < PASSES) set({ pass: wraps + 1 })
    last = at
    if (wraps >= PASSES && !tail) {
      tail = window.setTimeout(() => {
        player.stop()
        end()
      }, TAIL_MS)
    }
  })
  // stopped by hand, or a song that ends by itself
  const offState = player.subscribe(() => {
    if (started && !done && !tail && !player.getState().playing) end()
  })

  set({ recording: true, pass: 1 })
  // a moment of the still screen first, so the first note is not cut
  await new Promise((resolve) => setTimeout(resolve, 300))
  if (done) return
  player.playFromStart()
  last = -1
  started = true
}
