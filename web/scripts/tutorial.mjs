// Records the video tutorial: a scripted session that writes a 4-order YM2608 song in the real app,
// with captions, a drawn mouse pointer and the pressed keys on screen.
//
// It runs in real time: Chrome on a virtual screen (Xvfb), its sound on a PulseAudio sink of its
// own, both captured by ffmpeg. Nothing shows on (or sounds from) the desktop.
//
//   pnpm tutorial [--out file.mp4] [--cover image] [--music -20 | --no-music] [--fast --shots dir]
//
//   --cover  picture used for the "cover image" part (default: ~/Downloads/yuno_ss_06.png)
//   --music  loudness in dB of the background music: the finished song, looped under the video and
//            silent whenever the app makes a sound (default -20; --no-music leaves it out)
//   --bgm    an audio file to use as that music instead of the song (scripts/render.mjs makes one)
//   --fast   rehearsal: headless, no waiting, no video; one screenshot per caption goes to --shots
//
// Needs: Xvfb, pactl (PulseAudio), ffmpeg, google-chrome (CHROME to point elsewhere).
import { execFileSync, spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { addMusic } from './bgmusic.mjs'

const { values: opt } = parseArgs({
  options: {
    out: { type: 'string' },
    cover: { type: 'string' },
    fast: { type: 'boolean', default: false },
    shots: { type: 'string' },
    music: { type: 'string', default: '-20' },
    bgm: { type: 'string' },
    'no-music': { type: 'boolean', default: false },
  },
})
const cwd = process.env.INIT_CWD ?? '.'
const FAST = opt.fast
const OUT = path.resolve(cwd, opt.out ?? path.join(os.homedir(), 'Downloads', 'nin8tracker-tutorial.mp4'))
const COVER = path.resolve(cwd, opt.cover ?? path.join(os.homedir(), 'Downloads', 'yuno_ss_06.png'))
const SHOTS = opt.shots ? path.resolve(cwd, opt.shots) : null
const DONOR = path.resolve(import.meta.dirname, '../../demos/songs/DEMO-OPNA.fur')
const CHROME = process.env.CHROME ?? '/usr/bin/google-chrome'
const DISPLAY = ':97'
const SINK = 'nin8tutorial'
// the page is laid out at 1440x810 (the top bar needs that much) and drawn at 4/3: a 1080p video with text big enough to read
const CSS_W = 1440
const CSS_H = 810
const SCALE = 4 / 3
const FPS = 30
const VIDEO_W = Math.round(CSS_W * SCALE)
const VIDEO_H = Math.round(CSS_H * SCALE)

for (const file of [COVER, DONOR]) {
  if (!fs.existsSync(file)) {
    console.error(`missing ${file}`)
    process.exit(1)
  }
}
if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true })

// ---- what is added to the page: captions, pressed keys, pointer ----

function overlay() {
  const css = `
    #tut-cap { position: fixed; z-index: 99999; left: 50%; transform: translateX(-50%); width: max-content; max-width: 880px;
      pointer-events: none; display: flex; flex-direction: column; align-items: center; gap: 6px; transition: opacity .18s; }
    #tut-cap.is-off { opacity: 0; }
    #tut-cap.pos-b { bottom: 40px; }
    #tut-cap.pos-u { top: 132px; }
    #tut-cap.pos-t { top: 60px; }
    #tut-cap.pos-m { top: 300px; }
    #tut-cap.pos-bl { bottom: 40px; left: 24px; transform: none; align-items: flex-start; max-width: 620px; }
    #tut-cap.pos-br { bottom: 40px; left: auto; right: 24px; transform: none; align-items: flex-end; max-width: 620px; }
    #tut-cap.pos-ul { top: 132px; left: 24px; transform: none; align-items: flex-start; max-width: 620px; }
    #tut-cap.pos-ur { top: 132px; left: auto; right: 24px; transform: none; align-items: flex-end; max-width: 620px; }
    #tut-text { font: 20px/27px 'DotGothic16', monospace; letter-spacing: 0; color: #fff; background: rgba(0, 0, 8, .9);
      border: 2px solid #f5a623; padding: 8px 14px 9px; text-align: center; box-shadow: 5px 5px 0 rgba(0, 0, 0, .7); white-space: pre-line; }
    #tut-keys { display: flex; gap: 6px; min-height: 30px; }
    #tut-keys b { font: 18px/26px 'DotGothic16', monospace; color: #03031a; background: #f5a623; padding: 1px 9px 2px;
      border: 2px solid #03031a; box-shadow: 3px 3px 0 rgba(0, 0, 0, .7); }
    #tut-cursor { position: fixed; z-index: 100000; left: 0; top: 0; width: 22px; height: 22px; pointer-events: none;
      will-change: transform; filter: drop-shadow(2px 2px 0 rgba(0, 0, 0, .6)); }
    #tut-cursor.is-down { filter: drop-shadow(0 0 0 #f5a623) drop-shadow(0 0 5px #f5a623); }
    .tut-ring { position: fixed; z-index: 99998; width: 34px; height: 34px; margin: -17px 0 0 -17px; border: 3px solid #f5a623;
      border-radius: 50%; pointer-events: none; animation: tut-ring .45s ease-out forwards; }
    @keyframes tut-ring { from { transform: scale(.3); opacity: 1; } to { transform: scale(1.2); opacity: 0; } }
    /* the Demos menu only exists on the dev server */
    .nav[aria-label='Main'] > .menu:nth-child(2) { display: none; }
  `
  const boot = () => {
    const style = document.createElement('style')
    style.textContent = css
    document.head.append(style)
    const cap = document.createElement('div')
    cap.id = 'tut-cap'
    cap.className = 'pos-b is-off'
    cap.innerHTML = '<div id="tut-keys"></div><div id="tut-text"></div>'
    const cursor = document.createElement('div')
    cursor.id = 'tut-cursor'
    cursor.innerHTML =
      '<svg viewBox="0 0 11 11" width="22" height="22" shape-rendering="crispEdges"><path d="M0 0v9l2-2 2 4 2-1-2-4h3z" fill="#fff" stroke="#03031a" stroke-width="1"/></svg>'
    document.body.append(cap, cursor)
    const keys = cap.querySelector('#tut-keys')
    const text = cap.querySelector('#tut-text')

    window.addEventListener('mousemove', (ev) => (cursor.style.transform = `translate(${ev.clientX}px, ${ev.clientY}px)`), true)
    window.addEventListener(
      'mousedown',
      (ev) => {
        cursor.classList.add('is-down')
        const ring = document.createElement('div')
        ring.className = 'tut-ring'
        ring.style.left = `${ev.clientX}px`
        ring.style.top = `${ev.clientY}px`
        document.body.append(ring)
        setTimeout(() => ring.remove(), 500)
      },
      true,
    )
    window.addEventListener('mouseup', () => cursor.classList.remove('is-down'), true)

    // pressed keys: the last few, repeats counted
    const NAMES = {
      Space: 'Space', Enter: 'Enter', Escape: 'Esc', Delete: 'Del', Backspace: 'Backspace', Tab: 'Tab', Home: 'Home', End: 'End',
      PageUp: 'PgUp', PageDown: 'PgDn', Insert: 'Ins', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
      NumpadMultiply: 'Num *', NumpadDivide: 'Num /', Equal: '=', Backquote: '`', BracketLeft: '[', BracketRight: ']',
    }
    let shown = []
    let timer = 0
    const draw = () => (keys.innerHTML = shown.map((k) => `<b>${k.label}${k.count > 1 ? ` ×${k.count}` : ''}</b>`).join(''))
    window.addEventListener(
      'keydown',
      (ev) => {
        if (!window.__tut.keys || ['Control', 'Shift', 'Alt', 'Meta'].includes(ev.key)) return
        const el = ev.target
        const typing = el instanceof HTMLInputElement && !['checkbox', 'radio', 'range', 'button'].includes(el.type)
        if (typing) return
        const code = ev.code
        const name = NAMES[code] ?? (code.startsWith('Key') ? code.slice(3) : code.startsWith('Digit') ? code.slice(5) : code)
        const label = `${ev.ctrlKey ? 'Ctrl+' : ''}${ev.altKey ? 'Alt+' : ''}${ev.shiftKey ? 'Shift+' : ''}${name}`
        const last = shown[shown.length - 1]
        if (last && last.label === label) last.count++
        else shown.push({ label, count: 1 })
        if (shown.length > 6) shown = shown.slice(-6)
        draw()
        clearTimeout(timer)
        timer = setTimeout(() => {
          shown = []
          draw()
        }, 1500)
      },
      true,
    )

    // native tooltips pop up under the scripted pointer and cover things
    const strip = (node) => {
      if (node.nodeType !== 1) return
      if (node.hasAttribute('title')) node.removeAttribute('title')
      for (const el of node.querySelectorAll('[title]')) el.removeAttribute('title')
    }
    new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'attributes') strip(m.target)
        else for (const n of m.addedNodes) strip(n)
      }
    }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['title'] })
    strip(document.body)

    window.__tut = {
      keys: true,
      say(message, pos) {
        text.textContent = message
        cap.className = `pos-${pos}`
      },
      hush() {
        cap.classList.add('is-off')
      },
    }
  }
  if (document.body) boot()
  else document.addEventListener('DOMContentLoaded', boot)
}

// ---- the stage ----

const realSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
/** a pause the viewer sits through; a rehearsal does not */
const sleep = (ms) => realSleep(FAST ? Math.min(ms, 30) : ms)

const up = (url) => fetch(url).then(() => true, () => false)
let appUrl = 'http://localhost:5173/'
let server = null
if (!(await up(appUrl))) {
  server = await createServer({ root: path.resolve(import.meta.dirname, '..'), logLevel: 'warn' })
  await server.listen()
  appUrl = server.resolvedUrls?.local[0] ?? appUrl
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nin8tracker-tutorial-'))
const cleanup = []
const CHROME_ARGS = ['--autoplay-policy=no-user-gesture-required', '--no-default-browser-check', '--no-first-run', '--hide-scrollbars', '--force-color-profile=srgb']
let context
let page
let capture = null
let t0 = 0

async function openStage() {
  if (FAST) {
    const browser = await chromium.launch({ executablePath: CHROME, args: CHROME_ARGS })
    cleanup.push(() => browser.close())
    context = await browser.newContext({ viewport: { width: CSS_W, height: CSS_H }, deviceScaleFactor: 1 })
    await context.addInitScript(overlay)
    page = await context.newPage()
    await page.goto(appUrl)
    return
  }
  const xvfb = spawn('Xvfb', [DISPLAY, '-screen', '0', `${VIDEO_W}x${VIDEO_H}x24`, '-nolisten', 'tcp'], { stdio: 'ignore' })
  cleanup.push(() => xvfb.kill())
  await realSleep(900)
  const sinkModule = execFileSync('pactl', ['load-module', 'module-null-sink', `sink_name=${SINK}`, `sink_properties=device.description=${SINK}`]).toString().trim()
  cleanup.push(() => execFileSync('pactl', ['unload-module', sinkModule]))
  context = await chromium.launchPersistentContext(path.join(temp, 'profile'), {
    headless: false,
    executablePath: CHROME,
    chromiumSandbox: true,
    viewport: null,
    env: { ...process.env, DISPLAY, PULSE_SINK: SINK },
    ignoreDefaultArgs: ['--enable-automation'],
    args: [`--app=${appUrl}`, '--window-position=0,0', `--window-size=${CSS_W},${CSS_H}`, `--force-device-scale-factor=${SCALE.toFixed(6)}`, ...CHROME_ARGS],
  })
  cleanup.push(() => context.close())
  await context.addInitScript(overlay)
  await realSleep(1500)
  page = context.pages().find((p) => p.url().startsWith(appUrl)) ?? context.pages()[0]
  // the window opened before the overlay could be added
  await page.reload()
}

function startCapture() {
  t0 = Date.now()
  if (FAST) return
  const file = path.join(temp, 'take.mkv')
  const proc = spawn(
    'ffmpeg',
    ['-hide_banner', '-loglevel', 'error', '-y',
      '-thread_queue_size', '1024', '-f', 'x11grab', '-framerate', String(FPS), '-video_size', `${VIDEO_W}x${VIDEO_H}`, '-draw_mouse', '0', '-i', DISPLAY,
      '-thread_queue_size', '1024', '-f', 'pulse', '-i', `${SINK}.monitor`,
      '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '12', '-pix_fmt', 'yuv444p', '-c:a', 'pcm_s16le', file],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  )
  capture = { proc, file, done: new Promise((resolve) => proc.on('exit', resolve)) }
  t0 = Date.now() + 400
}

// ---- the actor's moves ----

const captions = []
/** when the last, clean playthrough of the song starts: the background music is cut from it */
let songAt = 0
let shotNo = 0
let lastCaption = null
const now = () => (Date.now() - t0) / 1000

/** rehearsal only: a named screenshot, to check a step that leaves no caption behind */
async function snap(name) {
  if (!SHOTS) return
  await realSleep(150)
  await page.screenshot({ path: path.join(SHOTS, `snap-${name}.jpg`), type: 'jpeg', quality: 80 })
}
async function shot() {
  if (!SHOTS || !lastCaption) return
  await realSleep(120)
  await page.screenshot({ path: path.join(SHOTS, `${String(shotNo++).padStart(3, '0')}.jpg`), type: 'jpeg', quality: 70 })
}

/**
 * a caption. It stays up until the next one (or `hush`). `pos`: b bottom, u upper (under the channel
 * names), t top, m middle, and bl br ul ur for the corners. Returns once it has been up long enough to read,
 * unless `go` is set: then what follows happens while it is being read.
 */
async function say(text, pos = 'b', { go = false } = {}) {
  await shot()
  if (lastCaption) lastCaption.end = now()
  lastCaption = { start: now(), end: 0, text }
  captions.push(lastCaption)
  await page.evaluate(([t, p]) => window.__tut.say(t, p), [text, pos])
  if (!go) await sleep(readTime(text))
}
const readTime = (text) => Math.max(2600, 1100 + text.length * 58)
/** the rest of the reading time of a caption started with `go`, when the action was shorter than that */
async function rest(extra = 0) {
  if (!lastCaption) return
  const left = readTime(lastCaption.text) / 1000 - (now() - lastCaption.start)
  await sleep(Math.max(0, left * 1000) + extra)
}
async function hush() {
  await shot()
  if (lastCaption) lastCaption.end = now()
  lastCaption = null
  await page.evaluate(() => window.__tut.hush())
}

let mouse = { x: CSS_W / 2, y: CSS_H / 2 }
async function point(target, { dx = 0, dy = 0 } = {}) {
  if (typeof target === 'string') target = page.locator(target).first()
  if ('x' in target) return target
  target = target.first()
  await target.waitFor({ state: 'visible', timeout: 15_000 })
  const box = await target.boundingBox()
  return { x: box.x + box.width / 2 + dx, y: box.y + box.height / 2 + dy }
}
/** the pointer travels, eased, at a speed a viewer can follow */
async function glide(target, opts) {
  const to = await point(target, opts)
  const distance = Math.hypot(to.x - mouse.x, to.y - mouse.y)
  const steps = FAST ? 1 : Math.max(6, Math.min(40, Math.round(distance / 14)))
  for (let i = 1; i <= steps; i++) {
    const k = i / steps
    const e = k < 0.5 ? 2 * k * k : 1 - (-2 * k + 2) ** 2 / 2
    await page.mouse.move(mouse.x + (to.x - mouse.x) * e, mouse.y + (to.y - mouse.y) * e)
    if (!FAST) await realSleep(14)
  }
  mouse = to
  return to
}
async function click(target, { button = 'left', double = false, shift = false, keepFocus = false, pause = 350, ...at } = {}) {
  await glide(target, at)
  await sleep(140)
  if (shift) await page.keyboard.down('Shift')
  await page.mouse.down({ button })
  await realSleep(FAST ? 5 : 70)
  await page.mouse.up({ button })
  if (double) {
    await realSleep(FAST ? 5 : 60)
    await page.mouse.down({ button, clickCount: 2 })
    await realSleep(FAST ? 5 : 60)
    await page.mouse.up({ button, clickCount: 2 })
  }
  if (shift) await page.keyboard.up('Shift')
  // a context menu finds its place a moment after it opens
  if (button === 'right') await realSleep(250)
  // a focused button would take the next Space or Enter for itself
  if (!keepFocus) await page.evaluate(() => (document.activeElement instanceof HTMLElement && !document.activeElement.matches('input:not([type=checkbox]):not([type=range]), select') ? document.activeElement.blur() : undefined))
  await sleep(pause)
}
async function drag(from, to, { hold = 500 } = {}) {
  await glide(from)
  await sleep(200)
  await page.mouse.down()
  await sleep(150)
  for (const stop of Array.isArray(to) ? to : [to]) {
    await glide(stop)
    await sleep(120)
  }
  await sleep(hold)
  await page.mouse.up()
  await sleep(250)
}
/** a key, held long enough for a note to sound */
async function key(combo, { hold = 90, gap = 160, times = 1 } = {}) {
  for (let i = 0; i < times; i++) {
    await page.keyboard.press(combo, { delay: FAST ? 0 : hold })
    await sleep(gap)
  }
}
const note = (code, opts = {}) => key(code, { hold: 170, gap: 130, ...opts })
async function type(text) {
  await page.keyboard.type(text, { delay: FAST ? 0 : 70 })
  await sleep(250)
}
/** sits and listens; a rehearsal only checks that it plays */
const listen = (ms) => realSleep(FAST ? 250 : ms)
const app = (fn, arg) => page.evaluate(fn, arg)
const waitApp = (fn, arg) => page.waitForFunction(fn, arg, { timeout: 20_000 })
const button = (name, exact = true) => page.getByRole('button', { name, exact })
const navButton = (label) => page.locator('.topbar .nav-button', { hasText: new RegExp(`^${label}$`) })

/** the pattern scrolls sideways until a channel is in view, as a wheel or trackpad would do it */
async function reveal(chan, always = false) {
  const moved = await app(
    ([ch, force]) => {
      const scroll = document.querySelector('.pattern')
      const view = scroll.getBoundingClientRect()
      const head = document.querySelectorAll('.chan-header')[ch].getBoundingClientRect()
      if (!force && head.left >= view.left + 40 && head.right <= view.right) return false
      const left = Math.max(0, Math.round(scroll.scrollLeft + head.left - view.left - (ch > 0 ? 170 : 40)))
      if (Math.abs(left - scroll.scrollLeft) < 4) return false
      scroll.scrollTo({ left, behavior: 'smooth' })
      return true
    },
    [chan, always],
  )
  if (moved) await realSleep(FAST ? 500 : 800)
}
/** PgUp / PgDn until a row is on screen, so it can be clicked */
async function toRow(row) {
  for (let i = 0; i < 6; i++) {
    const cur = await app(() => window.kiln.position.row)
    if (Math.abs(row - cur) <= 16) return
    await key(row > cur ? 'PageDown' : 'PageUp', { gap: 220 })
  }
}

/** where a row is drawn: its number in the gutter, or a spot in a channel (`dx` from the channel's left edge) */
async function rowPoint(row, chan = -1, dx = 20) {
  if (chan >= 0) await reveal(chan)
  const at = await app(
    ([r, ch]) => {
      const canvas = document.querySelector('.pattern canvas')
      const box = canvas.getBoundingClientRect()
      const rowH = (JSON.parse(localStorage.getItem('furnace-web:settings:v2') ?? '{}').fontSize ?? 16) + 2
      const centerY = Math.floor(canvas.clientHeight / 2 / rowH) * rowH
      const head = ch >= 0 ? document.querySelectorAll('.chan-header')[ch].getBoundingClientRect() : null
      return { y: box.top + centerY + (r - window.kiln.position.row) * rowH + rowH / 2, x: head ? head.left : box.left, }
    },
    [row, chan],
  )
  return { x: at.x + (chan >= 0 ? dx : 18), y: at.y }
}
const header = (chan) => page.locator('.chan-header').nth(chan)
const insItem = (name) => page.locator('.ins-list li', { hasText: name }).first()
const selectIns = async (name) => {
  const selected = await app((n) => window.kiln.getState().song.instrumentList[window.kiln.currentIns]?.name === n && window.kiln.getState().selectedIns >= 0, name)
  if (!selected) await click(insItem(name).locator('.ins-pick'))
}

const NOTE_NAMES = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 }
/** 'A-4' / 'C#5' as the two cells of a note (Furnace keeps C as note 12 of the octave below) */
function cellsOf(name) {
  const num = NOTE_NAMES[name.slice(0, 2).replace('-', '')] + Number(name.slice(2)) * 12
  let n = num % 12
  let o = Math.floor(num / 12)
  if (n === 0) {
    n = 12
    o--
  }
  return [n, o & 0xff]
}
/** fast-forward: notes land in the current order without being typed, a few at a time so they can be seen arriving */
async function pour(chan, insName, notes, { every = 4, vol } = {}) {
  const ins = await app((n) => window.kiln.getState().song.instrumentList.findIndex((i) => i.name === n), insName)
  const list = Object.entries(notes).map(([row, name]) => [Number(row), name])
  for (let i = 0; i < list.length; i += every) {
    const changes = list.slice(i, i + every).flatMap(([row, name], j) => {
      const [n, o] = cellsOf(name)
      const cells = [
        { chan, row, col: 0, value: n },
        { chan, row, col: 1, value: o },
        { chan, row, col: 2, value: ins },
      ]
      if (vol !== undefined && i + j === 0) cells.push({ chan, row, col: 3, value: vol })
      return cells
    })
    await app((c) => window.kiln.apply(c), changes)
    await sleep(110)
  }
}

// ---- the song ----

const CH = { fm1: 0, fm2: 1, fm3: 2, fm4: 3, fm5: 4, sq1: 6, kick: 9, snare: 10, hat: 12 }
const LEAD_A = { 0: 'A-4', 2: 'C-5', 4: 'E-5', 8: 'D-5', 10: 'C-5', 12: 'A-4', 16: 'A-4', 18: 'C-5', 20: 'F-5', 24: 'E-5', 26: 'C-5', 28: 'A-4', 32: 'G-4', 34: 'C-5', 36: 'E-5', 40: 'G-5', 44: 'E-5', 46: 'C-5', 48: 'D-5', 50: 'B-4', 52: 'G-4', 56: 'B-4', 58: 'D-5', 60: 'G-5' }
const LEAD_B = { 0: 'E-5', 3: 'D-5', 6: 'C-5', 8: 'E-5', 12: 'A-5', 16: 'F-5', 19: 'E-5', 22: 'C-5', 24: 'F-5', 28: 'A-5', 32: 'G-5', 35: 'E-5', 38: 'C-5', 40: 'E-5', 44: 'G-5', 48: 'D-5', 51: 'G-5', 54: 'B-5', 56: 'A-5', 58: 'G-5', 60: 'D-5' }
const LEAD_C = { 0: 'A-5', 2: 'E-5', 4: 'C-5', 6: 'E-5', 8: 'A-5', 12: 'C-6', 16: 'A-5', 18: 'F-5', 20: 'C-5', 22: 'F-5', 24: 'A-5', 28: 'C-6', 32: 'G-5', 34: 'E-5', 36: 'C-5', 38: 'E-5', 40: 'G-5', 44: 'C-6', 48: 'B-5', 50: 'G-5', 52: 'D-5', 54: 'G-5', 56: 'A-5' }
const arp = (bars) => Object.fromEntries(bars.flatMap((tones, bar) => Array.from({ length: 16 }, (_, i) => [bar * 16 + i, tones[i % tones.length]])))
const ARP = arp([['A-4', 'C-5', 'E-5', 'C-5'], ['F-4', 'A-4', 'C-5', 'A-4'], ['G-4', 'C-5', 'E-5', 'C-5'], ['G-4', 'B-4', 'D-5', 'B-4']])

// ---- the tutorial ----

async function tutorial() {
  page.on('dialog', (dialog) => void dialog.accept())
  page.on('pageerror', (err) => console.error('page error:', err.message))
  await waitApp(() => window.kiln?.getState().status === 'ready' && window.__tut)
  await page.evaluate(() => document.fonts.ready)
  await page.mouse.move(mouse.x, mouse.y)
  await realSleep(600)
  startCapture()
  await realSleep(FAST ? 50 : 1800)

  // -- hello --
  await say("Hi! This is NIN8TRACKER, a music tracker that runs in the browser.\nLet's write a short song from zero.", 'b')
  await glide('.home-status')
  await say("Under the hood it's the real Furnace engine, compiled to WebAssembly. What you hear is Furnace, and the .fur files you save open in desktop Furnace too.", 'b')
  await glide(page.locator('.home-chip').nth(2))
  await say('It sticks to two Yamaha chips from the PC-88 / PC-98 days:\nthe YM2203 and its bigger brother, the YM2608.', 'br')
  await glide(page.locator('.home-chip').first())
  await say("We'll use the YM2608: 6 FM voices, 3 square waves (SSG), 6 drum sounds and a sample channel.", 'br')
  await click(page.locator('.home-chip').first())
  await waitApp(() => window.kiln.getState().song !== null)
  await sleep(600)

  // -- the screen --
  await say('This grid is the pattern. Every column is a channel, every line is a row. The song plays from top to bottom.', 'u', { go: true })
  await glide(header(0))
  await glide(header(5))
  await rest()
  await say('Top bar: menus and panels on the left, play controls in the middle, Keys and Settings on the right.', 'm', { go: true })
  await glide(navButton('File'))
  await glide('.play-button')
  await glide(navButton('Settings'))
  await rest()
  await say('A channel has four small columns: note, instrument, volume, and an effect with its value.', 'u', { go: true })
  await sleep(700)
  await key('ArrowRight', { times: 4, gap: 800 })
  await rest()
  await glide('.statusbar .cell-info, .statusbar', { dy: 0 })
  await say("The bar at the bottom explains whatever is under the cursor. When you're lost, look down there.", 'm')
  await key('ArrowLeft', { times: 4, gap: 120 })

  // -- song menu --
  await say('Song menu first. Give it a name...', 'br', { go: true })
  await click(navButton('Song'))
  await click(page.locator('.song-field', { hasText: 'Name' }).locator('input'), { keepFocus: true })
  await type('First Steps')
  await key('Tab', { gap: 200 })
  await type('me')
  await key('Enter', { gap: 300 })
  await rest()
  await glide(page.locator('.song-field', { hasText: 'Speed' }))
  await say('Rows is how long a pattern is (64). Speed is ticks per row: bigger number, slower song. The line under it does the BPM maths for you.', 'br')
  await key('Escape')
  await sleep(300)

  // -- instruments --
  await click(navButton('Instruments'))
  await say('Now, sounds. The Instruments panel lists what you can play. A new song only has one plain FM patch.', 'bl')
  await say('Your keyboard is a piano: Z X C V B N M are the white keys, S D G H J the black ones. Q W E R... is the next octave up.', 'bl', { go: true })
  for (const k of ['KeyZ', 'KeyX', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'KeyQ']) await note(k, { hold: 200 })
  await rest(300)
  await glide(button('Import instruments from a file'))
  await say("That patch is a bit dull. This + button copies instruments out of another song, or even out of a VGM / S98 rip of a game you like.", 'bl')
  const chooser = page.waitForEvent('filechooser')
  chooser.catch(() => undefined)
  await click(button('Import instruments from a file'))
  await (await chooser).setFiles(DONOR)
  await page.waitForSelector('.ins-picker')
  await say("It lists what's inside the file. Untick what you don't want, then Add.", 'bl')
  await click('.ins-picker .primary')
  await waitApp(() => window.kiln.getState().song.instrumentList.length >= 7)
  await say('Click one to select it, then play. Whatever is selected is what the keys write.', 'bl', { go: true })
  await click(insItem('Bass').locator('.ins-pick'))
  await app(() => window.kiln.setOctave(2))
  for (const k of ['KeyN', 'KeyN', 'KeyY', 'KeyE']) await note(k, { hold: 220 })
  await click(insItem('Lead').locator('.ins-pick'))
  await app(() => window.kiln.setOctave(4))
  for (const k of ['KeyN', 'KeyQ', 'KeyE', 'KeyW']) await note(k, { hold: 220 })
  await click(insItem('Pad').locator('.ins-pick'))
  await page.keyboard.down('KeyN')
  await sleep(80)
  await page.keyboard.down('KeyQ')
  await sleep(80)
  await page.keyboard.down('KeyE')
  await sleep(1300)
  for (const k of ['KeyN', 'KeyQ', 'KeyE']) await page.keyboard.up(k)
  await rest(500)
  await app(() => window.kiln.setOctave(3))

  // -- resizing --
  await say('Side panels can be resized: grab the edge and drag. Double-click the edge to snap it back.', 'bl', { go: true })
  const edge = await point('.ins-list .resizer')
  await drag(edge, [{ x: edge.x - 170, y: edge.y + 10 }, { x: edge.x + 60, y: edge.y + 20 }, { x: edge.x - 90, y: edge.y }])
  await snap('resized')
  await sleep(500)
  await click('.ins-list .resizer', { double: true })
  await rest()

  // -- the editor --
  await click(insItem('Lead').locator('.ins-edit'))
  await page.waitForSelector('.ins-editor .fm')
  await say('The pencil opens the editor. An FM sound is 4 operators: simple sine waves that bend each other into richer tones.', 'u')
  await say('Every operator has an envelope: AR attack, DR decay, SL sustain, RR release. TL is its level. Drag something and listen.', 'u', { go: true })
  const slider = page.locator('.ins-editor .fm-op').first().locator('.param', { hasText: /^TL/ }).locator('input')
  const pianoKey = (n) => page.locator('.ins-editor .piano .keys button').nth(n)
  const tap = async (n) => {
    await glide(pianoKey(n))
    await page.mouse.down()
    await sleep(380)
    await page.mouse.up()
    await sleep(120)
  }
  await tap(9)
  await tap(12)
  // TL of the first operator: lower = louder modulator = brighter, higher = duller
  const knobAt = async (value) => {
    const box = await slider.boundingBox()
    const max = Number(await slider.getAttribute('max'))
    return { x: box.x + 6 + (box.width - 12) * (value / max), y: box.y + box.height / 2 }
  }
  const tl = Number(await slider.inputValue())
  await drag(await knobAt(tl), await knobAt(18), { hold: 200 })
  await snap('slider')
  await tap(9)
  await tap(12)
  await drag(await knobAt(18), await knobAt(80), { hold: 200 })
  await tap(9)
  await tap(12)
  await drag(await knobAt(80), await knobAt(tl - 8), { hold: 200 })
  await tap(9)
  await tap(16)
  await rest()
  await say("You don't need the theory. Move a slider, hit a key, keep what you like. Ctrl+Z won't bring a slider back though, so copy the instrument first if unsure.", 'u')

  await say('SSG is the square-wave half of the chip. An SSG instrument is only macros: tiny sequences that run every time a note starts.', 'u', { go: true })
  await click(button('+ SSG'))
  await waitApp(() => window.kiln.getState().song.instrumentList.length >= 8)
  await sleep(400)
  await click('.ins-name-input', { keepFocus: true })
  await page.keyboard.press('Control+A')
  await type('Blip')
  await rest()
  await glide('.add-macro select')
  await sleep(500)
  await page.locator('.add-macro select').selectOption({ label: 'Volume' })
  await page.waitForSelector('.macro canvas')
  await sleep(500)
  await say("From \"Add macro\" I picked Volume. You draw it with the mouse: loud at the start, fading out. That's your classic chiptune pluck.", 'u', { go: true })
  const macro = await page.locator('.macro canvas').first().boundingBox()
  const mx = (k) => macro.x + macro.width * k
  const my = (k) => macro.y + macro.height * (1 - k)
  await drag({ x: mx(0.04), y: my(0.97) }, [0.2, 0.33, 0.46, 0.58, 0.7, 0.82, 0.96].map((k, i) => ({ x: mx(k), y: my(0.9 - i * 0.11) })), { hold: 150 })
  await app(() => window.kiln.setOctave(4))
  await page.evaluate(() => document.activeElement?.blur())
  for (const k of ['KeyN', 'KeyQ', 'KeyE', 'KeyQ', 'KeyN']) await note(k, { hold: 140 })
  await rest()
  await glide('.add-macro select')
  await say('The same list has the rest: pitch, arpeggio, noise, tone / noise mix... all drawn the same way.', 'u')
  await snap('macro')
  await click(button('Close instrument editor'))
  await app(() => window.kiln.setOctave(3))

  // -- writing notes --
  await say('Time to write. Space switches to edit mode: VIEW becomes EDIT, the cursor row turns red, and the piano keys now write notes.', 'u', { go: true })
  await sleep(1500)
  await key('Space')
  await glide('.edit-toggle')
  await rest()
  await selectIns('Bass')
  await say('Bass first. Octave down to 2 with Numpad / (Numpad * goes up), or type it in the Oct box.', 'u', { go: true })
  await sleep(900)
  await key('NumpadDivide')
  await glide(page.locator('.mini-field', { hasText: 'Oct' }))
  await rest()
  await say('Step is how many rows the cursor jumps after each note. Ctrl+Numpad * makes it 2, so I get a note every other row.', 'u', { go: true })
  await sleep(900)
  await key('Control+NumpadMultiply')
  await glide(page.locator('.mini-field', { hasText: 'Step' }))
  await rest()
  await say('Here we go: A A A(high) A, A A A(high) E.', 'u', { go: true })
  for (const k of ['KeyN', 'KeyN', 'KeyY', 'KeyN', 'KeyN', 'KeyN', 'KeyY', 'KeyE']) await note(k, { hold: 200, gap: 260 })
  await rest()
  await say('See the 02 next to each note? That is the instrument number: Bass. It gets written for you.', 'b')
  await key('Home')
  await say('Enter plays, Enter again stops.', 'b', { go: true })
  await key('Enter')
  await listen(3300)
  await key('Enter')
  await key('Home')
  await rest()
  await say('Wrong note? Del clears the cell, Ctrl+Z takes it back. And the 1 key writes OFF: it cuts the note that is still ringing.', 'b', { go: true })
  await key('ArrowDown', { times: 3, gap: 110 })
  await sleep(300)
  await key('Delete', { gap: 700 })
  await key('Control+KeyZ', { gap: 700 })
  await key('ArrowDown', { gap: 300 })
  await key('Digit1', { gap: 900 })
  await key('Control+KeyZ', { gap: 500 })
  await rest()

  // -- copy, paste, transpose --
  await key('Home')
  await say("The bass does the same thing for 4 bars, so no retyping. Click a row number to select that row, Shift+click another one to take everything in between.", 'b', { go: true })
  await click(await rowPoint(0))
  await click(await rowPoint(15), { shift: true })
  await rest()
  await say('Ctrl+C. Then click row 16 and Ctrl+V. Same at 32 and 48.', 'u', { go: true })
  await key('Control+KeyC', { gap: 500 })
  for (const row of [16, 32, 48]) {
    await toRow(row)
    await click(await rowPoint(row))
    await key('Control+KeyV', { gap: 450 })
  }
  await rest()
  await say('Each bar wants its own chord, so select a bar and transpose it: Ctrl+F1 / F2 is a semitone down / up, Ctrl+F3 / F4 a whole octave.', 'u', { go: true })
  for (const [from, combo, times] of [[16, 'Control+F1', 4], [32, 'Control+F2', 3], [48, 'Control+F1', 2]]) {
    await toRow(from)
    await click(await rowPoint(from))
    await click(await rowPoint(from + 15), { shift: true })
    await key(combo, { times, gap: 260 })
  }
  await rest()
  await key('Escape')
  await key('Home')
  await snap('bass')
  await say("Can't remember the keys? Right-click the pattern: cut, copy, paste, transpose, loop, undo... it's all in there.", 'ul', { go: true })
  await click(await rowPoint(6, CH.fm3, 40), { button: 'right' })
  await rest(600)
  await key('Escape')
  await click(await rowPoint(0, CH.fm1, 20))
  await say('F5 plays from the very top.', 'b', { go: true })
  await key('F5')
  await listen(6700)
  await key('Enter')
  await key('Home')

  // -- drums --
  await selectIns('Rhythm')
  await say('Drums. The YM2608 has six of them built in, each on its own channel: kick, snare, cymbal, hi-hat, tom and rim shot.', 'b')
  await say('Alt + left / right jumps channel by channel. Or just click where you want to be.', 'b', { go: true })
  await key('Alt+ArrowRight', { times: CH.kick, gap: 170 })
  await reveal(CH.kick, true)
  await rest()
  await say('Step 4, then hit any key 16 times: a kick on every beat. Any note works, drums have no pitch.', 'u', { go: true })
  await key('Control+NumpadMultiply', { times: 2, gap: 350 })
  await sleep(500)
  await note('KeyZ', { times: 16, hold: 60, gap: 110 })
  await rest()
  await say('Snare on beats 2 and 4: start at row 4, Step 8.', 'u', { go: true })
  await key('Alt+ArrowRight')
  await key('Home')
  await key('ArrowDown', { times: 4, gap: 110 })
  await key('Control+NumpadMultiply', { times: 4, gap: 170 })
  await note('KeyZ', { times: 8, hold: 60, gap: 140 })
  await rest()
  await say('Hi-hat every 2 rows. Step 2 and go.', 'u', { go: true })
  await key('Alt+ArrowRight', { times: 2 })
  await key('Home')
  await key('Control+NumpadDivide', { times: 6, gap: 130 })
  await note('KeyZ', { times: 32, hold: 40, gap: 60 })
  await rest()
  await key('Home')

  // -- loop, mute, solo --
  await say('Loop keeps this pattern going round while you work on it.', 'b', { go: true })
  await click('.loop-button:not(.rec-button)')
  await key('Enter')
  await listen(5200)
  await say('Click a channel name to mute it.', 'b', { go: true })
  await click(header(CH.hat).locator('.chan-name'))
  await listen(2600)
  await say('S plays that channel alone (solo).', 'b', { go: true })
  await click(header(CH.kick).locator('.chan-solo'))
  await listen(2600)
  await say('Right-click a channel name: "Unmute all" brings everybody back.', 'b', { go: true })
  await click(header(CH.snare).locator('.chan-name'), { button: 'right' })
  await sleep(1100)
  await click(page.locator('.ctx-menu button', { hasText: 'Unmute all' }))
  await listen(3200)
  await key('Enter')
  await key('Home')

  // -- chords --
  await selectIns('Pad')
  await say('Chords are simply notes on several channels at the same row. Back to FM 3, octave 3.', 'b', { go: true })
  await key('Alt+ArrowLeft', { times: CH.hat - CH.fm3, gap: 110 })
  await key('NumpadMultiply')
  await rest()
  await say('One chord per bar, so Step 16. This time I type it in the Step box.', 'u', { go: true })
  await click(page.locator('.mini-field', { hasText: 'Step' }).locator('input'), { keepFocus: true })
  await page.keyboard.press('Control+A')
  await type('16')
  await click(await rowPoint(0, CH.fm3, 20))
  await rest()
  await say('Three channels, three notes each bar: A minor, F, C and G.', 'u', { go: true })
  for (const [chan, keys] of [[CH.fm3, ['KeyN', 'KeyN', 'KeyB', 'KeyB']], [CH.fm4, ['KeyQ', 'KeyQ', 'KeyQ', 'KeyM']], [CH.fm5, ['KeyE', 'KeyR', 'KeyE', 'KeyW']]]) {
    if (chan !== CH.fm3) await click(await rowPoint(0, chan, 20), { pause: 200 })
    for (const k of keys) await note(k, { hold: 260, gap: 200 })
    await key('Home', { gap: 200 })
  }
  await rest()
  await say('The pad is a bit loud. Third column is volume, in hex: 00 to 7F for FM. It stays until the next volume you write.', 'u', { go: true })
  for (const chan of [CH.fm3, CH.fm4, CH.fm5]) {
    await click(await rowPoint(0, chan, 68), { pause: 250 })
    await key('Digit6', { gap: 260 })
    await key('Digit4', { gap: 260 })
    await key('Home', { gap: 150 })
  }
  await rest()
  await click(await rowPoint(0, CH.fm1, 20))
  await say("One pattern done. Let's hear it.", 'b', { go: true })
  await key('Enter')
  await listen(6800)
  await key('Enter')
  await key('Home')
  await click('.loop-button:not(.rec-button)')

  // -- orders --
  await click(navButton('Instruments'))
  await click(navButton('Orders'))
  await say('A song is a list of orders. Each order says which pattern every channel plays. This table is the whole arrangement.', 'b')
  await glide(page.locator('.order-ops button', { hasText: 'Copy' }))
  await say('"Copy" clones the current order into brand new patterns. Perfect for "the same, but with something added".', 'b', { go: true })
  await sleep(1200)
  await click(page.locator('.order-ops button', { hasText: 'Copy' }))
  await rest()
  await say("We're on order 01 now, everything in patterns 01. The melody goes on FM 2.", 'b')
  await click(navButton('Instruments'))
  await selectIns('Lead')
  await click(await rowPoint(0, CH.fm2, 20))
  await app(() => {
    window.kiln.setOctave(4)
    window.kiln.setEditStep(2)
  })
  await say('Lead, octave 4, Step 2. First bar by hand...', 'u', { go: true })
  for (const k of ['KeyN', 'KeyQ', 'KeyE']) await note(k, { hold: 220, gap: 230 })
  await key('ArrowDown', { times: 2, gap: 120 })
  for (const k of ['KeyW', 'KeyQ', 'KeyN']) await note(k, { hold: 220, gap: 230 })
  await rest()
  await say("...and I'll fast-forward the rest, you get the idea.", 'u', { go: true })
  await pour(CH.fm2, 'Lead', Object.fromEntries(Object.entries(LEAD_A).filter(([row]) => Number(row) >= 16)), { every: 2 })
  await rest()
  await key('Home')
  await click(navButton('Instruments'))

  await say("Order 01 also got a copy of the bass, as pattern 01. But it's the same bass, so point it back to 00: click the number, type the new one.", 'b', { go: true })
  const orderCell = (order, chan) => page.locator('.orders-panel tbody tr').nth(order).locator('td').nth(chan)
  await click(orderCell(1, CH.fm1).locator('button'), { keepFocus: true })
  await page.waitForSelector('.order-field')
  await type('00')
  await key('Enter')
  await rest()
  await say('Now both orders share one bass pattern: fix a note once and it is fixed everywhere. Type a number nobody uses and you get a fresh, empty pattern.', 'b')
  await glide(page.locator('.order-ops button', { hasText: 'Rep' }))
  await say('"Rep" repeats the order as it is, sharing all its patterns.', 'b', { go: true })
  await sleep(900)
  await click(page.locator('.order-ops button', { hasText: 'Rep' }))
  await rest()
  await say('Order 02: same backing, but I give FM 2 and Square 1 new patterns (02) for a second melody and an arpeggio with our Blip.', 'b', { go: true })
  for (const chan of [CH.fm2, CH.sq1]) {
    await click(orderCell(2, chan).locator('button'), { keepFocus: true })
    await page.waitForSelector('.order-field')
    await type('02')
    await key('Enter')
  }
  await rest()
  await say('Fast-forward again...', 'b', { go: true })
  await pour(CH.fm2, 'Lead', LEAD_B, { every: 3 })
  await pour(CH.sq1, 'Blip', ARP, { every: 8, vol: 11 })
  await rest()
  await say('Last one. Rep again, and a new pattern 03 for the lead.', 'b', { go: true })
  await click(page.locator('.order-ops button', { hasText: 'Rep' }))
  await click(orderCell(3, CH.fm2).locator('button'), { keepFocus: true })
  await page.waitForSelector('.order-field')
  await type('03')
  await key('Enter')
  await pour(CH.fm2, 'Lead', LEAD_C, { every: 3 })
  await rest()
  await glide(page.locator('.order-ops button').first())
  await say('The other buttons: + adds an empty order, the arrows move it up or down, × removes it.', 'b', { go: true })
  await glide(page.locator('.order-ops button').last())
  await rest()
  await glide(page.locator('.orders button').nth(2))
  await say('The strip above the pattern is the same list, flat. Click a number to jump there.', 'm', { go: true })
  await click(page.locator('.orders button').nth(1))
  await click(page.locator('.orders button').nth(3))
  await rest()
  await click(navButton('Orders'))

  // -- effects --
  await click(await rowPoint(0, CH.fm2, 20))
  await key('PageDown', { times: 3, gap: 200 })
  await key('ArrowDown', { times: 8, gap: 60 })
  await say("Effects live in the last column. Don't learn the codes: right-click, Effects…, and you get every effect this channel knows.", 'br', { go: true })
  await sleep(1800)
  const cell = await rowPoint(56, CH.fm2, 20)
  await click(cell, { button: 'right' })
  await click(page.locator('.ctx-menu button', { hasText: 'Effects…' }))
  await page.waitForSelector('.ctx-menu.is-wide')
  await rest(500)
  await say('04 is vibrato. Click it and it gets written; then type its two digits: speed and depth.', 'ur', { go: true })
  await click(page.locator('.ctx-menu.is-wide button', { hasText: /^04/ }).first())
  await sleep(600)
  await key('Digit5', { gap: 500 })
  await key('Digit8', { gap: 500 })
  await rest()
  await glide('.statusbar .cell-info, .statusbar')
  await say('And the status bar tells you what you just wrote.', 'u')
  await say('Need two effects on the same row? The little ‹ › on each channel name remove or add effect columns.', 'b', { go: true })
  const more = header(CH.fm2).locator('.chan-fx button').last()
  await click(more)
  await sleep(900)
  await snap('fxcol')
  await click(header(CH.fm2).locator('.chan-fx button').first())
  await rest()
  await key('Space')
  await say('Space again: back to VIEW, so a stray key cannot break anything.', 'b')

  // -- the whole song, chip 3D --
  await say('F5. Four orders, around 25 seconds. Watch the Ord / Row counters and the level meters.', 'b', { go: true })
  await key('F5')
  await listen(7000)
  await say("Chip 3D is there for fun (and for nerds): the YM2608, lit by what the song is writing to it right now.", 'bl', { go: true })
  await click(navButton('Chip 3D'))
  await listen(5200)
  await click(page.locator('.chip-bar .tabs button', { hasText: 'Die' }))
  await say("'Die' looks inside the chip, 'Registers' shows the raw values.", 'bl', { go: true })
  await listen(4200)
  await click(page.locator('.chip-bar .tabs button', { hasText: 'Registers' }))
  await listen(4200)
  await click(page.locator('.chip-bar .tabs button', { hasText: 'Package' }))
  await listen(1500)
  await click(navButton('Chip 3D'))
  await key('Enter')
  await key('Home')

  // -- chips menu --
  await click(navButton('Chips'))
  await say('Chips menu: the mix at chip level. FM too loud next to the SSG? Balance them here.', 'br', { go: true })
  await glide(page.locator('.menu-panel .field', { hasText: 'SSG volume' }))
  await rest()
  await key('Escape')

  // -- settings: cover, tone --
  await click(navButton('Settings'))
  await say('Settings. Want a picture behind the pattern? Choose image.', 'bl', { go: true })
  const coverChooser = page.waitForEvent('filechooser')
  coverChooser.catch(() => undefined)
  await click('.cover-pick')
  await (await coverChooser).setFiles(COVER)
  await page.waitForSelector('.cover-thumb')
  await rest()
  await say("Small pixel art gets 'Crisp pixels' ticked on its own, so it stays sharp. Darken decides how much the picture stays out of the way of your notes.", 'bl', { go: true })
  await glide(page.locator('.settings .check', { hasText: 'Crisp pixels' }))
  await sleep(1200)
  const dark = await point(page.locator('.settings .field', { hasText: 'Darken' }).locator('input'))
  await drag({ x: dark.x + 10, y: dark.y }, [{ x: dark.x - 26, y: dark.y }, { x: dark.x + 27, y: dark.y }], { hold: 300 })
  await rest()
  await snap('cover')
  await say('Tone recolours the whole app. Ten palettes, or any colour you fancy with Custom.', 'bl', { go: true })
  for (const name of ['Hot pink', 'Emerald', 'Amber', 'Violet']) {
    await click(page.getByRole('radio', { name }), { pause: 1100 })
    if (name === 'Hot pink') await snap('tone')
  }
  await click(page.getByRole('radio', { name: 'Indigo' }), { pause: 600 })
  await rest()
  await glide(page.locator('.settings .field', { hasText: 'Font size' }))
  await say('Font size, hex row numbers, level meters, volume... all of it is remembered by your browser.', 'bl')
  await key('Escape')
  await sleep(1200)

  // -- keys --
  await click(navButton('Keys'))
  await say('Forgot a shortcut? Keys has the full cheat sheet. Same defaults as desktop Furnace.', 'bl')
  await sleep(1500)
  await key('Escape')

  // -- saving --
  await click(navButton('File'))
  await glide(page.locator('.file-menu .menu-item', { hasText: 'Save .fur' }))
  await say('Your song is kept in the browser as you edit. Still, save a real file now and then: Ctrl+S gives you a .fur.', 'br')
  await glide(page.locator('.file-menu .menu-item', { hasText: 'VGM' }))
  await say('And the exports: WAV audio, VGM / S98 logs for chip players and real hardware, even PMD MML.', 'br')
  const download = page.waitForEvent('download').catch(() => null)
  await click(page.locator('.file-menu .menu-item', { hasText: 'Save .fur' }))
  await download
  await key('Escape')
  await say('The logo takes you home. Everything you open or make waits there, under Recent projects.', 'b', { go: true })
  await click('.home-link')
  await page.waitForSelector('.home-card')
  await glide('.home-card')
  await rest()
  await click('.home-card .home-card-open')
  await waitApp(() => window.kiln.getState().song !== null)
  await sleep(800)

  // -- goodbye --
  await say("That's the whole loop: pick sounds, write notes, arrange orders, save. Here is our little song one last time.", 'b', { go: true })
  await sleep(2500)
  songAt = now() - 0.5
  await key('F5')
  await rest()
  await hush()
  await listen(11_000)
  await say('Now go write something better than mine. Have fun!', 'b', { go: true })
  await waitApp(() => window.kiln.position.order === 3 && window.kiln.position.row >= 60).catch(() => undefined)
  if (FAST) await key('Enter')
  else await waitApp(() => window.kiln.position.order === 0).catch(() => undefined)
  await key('Enter')
  await listen(2500)
  await hush()
  await realSleep(FAST ? 50 : 600)
}

// ---- run ----

const srtTime = (s) => {
  const ms = Math.max(0, Math.round(s * 1000))
  const p = (n, w = 2) => String(n).padStart(w, '0')
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`
}
const run = (cmd, args) => new Promise((resolve, reject) => spawn(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] }).on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`${cmd} exited with ${code}`)))))

let failed = null
try {
  await openStage()
  await tutorial()
} catch (err) {
  failed = err
  console.error(err)
  if (SHOTS && page) await page.screenshot({ path: path.join(SHOTS, 'failed.png') }).catch(() => undefined)
}
const length = now()
if (capture) {
  capture.proc.stdin.write('q')
  await capture.done
}
for (const undo of cleanup.reverse()) {
  try {
    await undo()
  } catch {
    // already gone
  }
}
await server?.close()

if (capture && !failed) {
  // the sound is brought up to 1.5 dB under full scale, and the last second and a half fades out
  const detect = spawn('ffmpeg', ['-hide_banner', '-i', capture.file, '-vn', '-af', 'volumedetect', '-f', 'null', '-'], { stdio: ['ignore', 'ignore', 'pipe'] })
  let log = ''
  detect.stderr.on('data', (chunk) => (log += chunk))
  await new Promise((resolve) => detect.on('exit', resolve))
  const peak = Number(/max_volume: (-?[\d.]+) dB/.exec(log)?.[1] ?? 0)
  const gain = Math.max(0, Math.min(30, -1.5 - peak))
  const fadeAt = Math.max(0, length - 1.5).toFixed(2)
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  console.log(`encoding ${OUT} (${(length / 60).toFixed(1)} min, sound +${gain.toFixed(1)} dB)…`)
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-i', capture.file, '-t', length.toFixed(2),
    '-vf', `fade=t=out:st=${fadeAt}:d=1.5`, '-af', `volume=${gain.toFixed(1)}dB,afade=t=out:st=${fadeAt}:d=1.5`,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-r', String(FPS), '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', OUT])
  fs.writeFileSync(OUT.replace(/\.[^.]+$/, '.srt'), captions.map((c, i) => `${i + 1}\n${srtTime(c.start)} --> ${srtTime(c.end || length)}\n${c.text}\n`).join('\n'))
  if (!opt['no-music']) await addMusic(OUT, OUT, { songAfter: songAt, music: opt.bgm ? path.resolve(cwd, opt.bgm) : undefined, level: Number(opt.music) })
  console.log(`saved ${OUT}`)
}
console.log(`${captions.length} captions, ${(length / 60).toFixed(1)} min${FAST ? ' (rehearsal)' : ''}`)
fs.rmSync(temp, { recursive: true, force: true })
process.exit(failed ? 1 : 0)
