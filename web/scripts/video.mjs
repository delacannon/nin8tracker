// Renders a video of a song offline: headless Chrome is stepped one video frame at a time
// (the song only moves when asked to), each frame is captured once it has been drawn, and the
// audio of those same steps is joined to the pictures by ffmpeg. Nothing runs in real time,
// so the result is smooth however slow a frame is to draw.
//
//   pnpm video <song> [--passes 2] [--size 1920x1080] [--fps 60] [--out file.mp4|.webm]
//              [--cover image] [--dim 0.6] [--chip 0.36] [--no-editor] [--no-tour] [--jobs n]
//
// The tour (default): tracker, Chip 3D in its three views, instruments and an editor, full tracker.
//   --cover      image behind the pattern (small pixel art is shown crisp), darkened by --dim (0–1)
//   --chip       share of the video (0–0.8) the Chip 3D view stays open
//   --no-editor  the instruments list is shown, the instrument editor is not
//   --jobs       browsers rendering at once, each its own stretch of the video (default: by CPU count)
import { spawn } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { parseArgs } from 'node:util'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    passes: { type: 'string', default: '2' },
    size: { type: 'string', default: '1920x1080' },
    fps: { type: 'string', default: '60' },
    out: { type: 'string' },
    'no-tour': { type: 'boolean', default: false },
    'no-editor': { type: 'boolean', default: false },
    cover: { type: 'string' },
    dim: { type: 'string', default: '0.6' },
    chip: { type: 'string', default: '0.36' },
    jobs: { type: 'string' },
  },
})
const songFile = positionals[0] && path.resolve(process.env.INIT_CWD ?? '.', positionals[0])
if (!songFile || !fs.existsSync(songFile)) {
  console.error('usage: pnpm video <song file> [--passes 2] [--size 1920x1080] [--fps 60] [--out file.mp4] [--no-tour]')
  process.exit(1)
}
const PASSES = Math.max(1, Number(opt.passes) || 2)
const FPS = Number(opt.fps) || 60
const [W, H] = opt.size.split('x').map(Number)
const LEAD = Math.round(FPS * 1) // still frames before the first note
const FADE = 1.5 // seconds, picture and sound, at the end
const base = path.basename(songFile).replace(/\.[^.]+$/, '')
const outFile = path.resolve(process.env.INIT_CWD ?? '.', opt.out ?? path.join(os.homedir(), 'Downloads', `${base}.mp4`))

// ---- the scenes: [where in the video (0–1), what happens] ----

const press = (selector, text) => (page) =>
  page.evaluate(
    ([sel, label]) => {
      const el = [...document.querySelectorAll(sel)].find((node) => !label || node.textContent.trim() === label)
      el?.click()
    },
    [selector, text],
  )
/** a top-bar toggle, to the state asked for */
const panel = (label, on) => (page) =>
  page.evaluate(
    ([text, want]) => {
      const el = [...document.querySelectorAll('.nav-button')].find((node) => node.textContent.trim() === text)
      if (el && (el.getAttribute('aria-pressed') === 'true') !== want) el.click()
    },
    [label, on],
  )
const chipFrom = 0.1
const chipShare = Math.max(0.09, Math.min(0.8, Number(opt.chip) || 0.36))
const chipTo = chipFrom + chipShare
// what is left after the chip: instruments for most of it, then the tracker alone
const insFrom = chipTo + 0.02
const insTo = insFrom + (1 - insFrom) * 0.6
const within = (share) => insFrom + (insTo - insFrom) * share
const TOUR = [
  [0.0, panel('Orders', true)],
  [chipFrom, panel('Chip 3D', true)],
  [chipFrom + 0.01, press('.chip-bar .tabs button', 'Package')],
  [chipFrom + chipShare / 3, press('.chip-bar .tabs button', 'Die')],
  [chipFrom + (chipShare * 2) / 3, press('.chip-bar .tabs button', 'Registers')],
  [chipTo, panel('Chip 3D', false)],
  [insFrom, panel('Instruments', true)],
  ...(opt['no-editor']
    ? [[within(0.4), press('.ins-list li:nth-child(2) .ins-pick')]]
    : [
        [within(0.3), press('.ins-list li:nth-child(2) .ins-edit')],
        [within(0.55), press('.ins-list li:nth-child(1) .ins-pick')],
        [within(0.8), press('.ins-editor button[aria-label="Close instrument editor"]')],
      ]),
  [insTo, panel('Instruments', false)],
  [insTo + 0.01, panel('Orders', false)],
].sort((a, b) => a[0] - b[0])

// ---- the page's clock: it moves only when a frame is asked for ----

function installClock() {
  const realRaf = window.requestAnimationFrame.bind(window)
  const realNow = performance.now.bind(performance)
  const epoch = Date.now()
  let now = realNow()
  let auto = true
  let lastReal = realNow()
  let queue = []
  let nextId = 1
  performance.now = () => now
  Date.now = () => Math.round(epoch + now)
  window.requestAnimationFrame = (cb) => {
    queue.push({ id: nextId, cb })
    return nextId++
  }
  window.cancelAnimationFrame = (id) => {
    queue = queue.filter((entry) => entry.id !== id)
  }
  const tick = (ms) => {
    now += ms
    const run = queue
    queue = []
    for (const { cb } of run) {
      try {
        cb(now)
      } catch (err) {
        console.error(err)
      }
    }
  }
  // until the recording starts the clock follows the real one
  const pump = () => {
    const t = realNow()
    if (auto) tick(t - lastReal)
    lastReal = t
    realRaf(pump)
  }
  realRaf(pump)

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
  // React commits on a task of its own: two turns of the task queue and the page is as it will be drawn
  const settled = async () => {
    for (let i = 0; i < 2; i++) await new Promise((resolve) => setTimeout(resolve, 0))
  }
  let pcm = []
  let carry = 0
  /** the song moves on by one video frame; its audio is kept when asked */
  const advance = async (fps, keep) => {
    const player = window.kiln
    carry += player.sampleRate / fps
    const frames = Math.floor(carry)
    carry -= frames
    let audio = null
    if (player.getState().playing) {
      for (let tries = 0; tries < 600 && !audio && player.getState().playing; tries++) {
        audio = await player.step(frames)
        if (!audio) await sleep(3)
      }
    }
    if (!keep) return
    const out = new Int16Array(frames * 2)
    if (audio) {
      for (let i = 0; i < frames; i++) {
        out[i * 2] = Math.max(-32768, Math.min(32767, Math.round(audio.l[i] * 32767)))
        out[i * 2 + 1] = Math.max(-32768, Math.min(32767, Math.round(audio.r[i] * 32767)))
      }
    }
    pcm.push(out)
  }
  const where = () => {
    const { order, row } = window.kiln.position
    return { at: order * 1000 + row, playing: window.kiln.getState().playing }
  }
  window.__video = {
    hold: () => {
      auto = false
    },
    /** a new run of the song: frames are counted from here */
    reset: () => {
      carry = 0
    },
    /** one video frame, drawn: the song moves on, the clock too, and the page settles */
    async frame(fps, play) {
      if (play) await advance(fps, false)
      tick(1000 / fps)
      await settled()
      return where()
    },
    /** frames nobody sees: the song moves on and nothing is drawn. Stops where the song goes back or ends */
    async skip(count, fps, keep, through) {
      let last = where().at
      for (let n = 0; n < count; n++) {
        await advance(fps, keep)
        const now = where()
        if (!through && (now.at < last || !now.playing)) return { done: n + 1, wrapped: now.at < last, playing: now.playing }
        last = now.at
      }
      return { done: count, wrapped: false, playing: true }
    },
    /** the audio gathered so far, as base64 s16le stereo */
    drain() {
      const total = pcm.reduce((sum, part) => sum + part.length, 0)
      const all = new Int16Array(total)
      let at = 0
      for (const part of pcm) {
        all.set(part, at)
        at += part.length
      }
      pcm = []
      const bytes = new Uint8Array(all.buffer)
      let text = ''
      for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
      return btoa(text)
    },
  }
}

// ---- run ----

const ffmpeg = (args, stdio) => {
  const proc = spawn('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', ...args], { stdio })
  return { proc, done: new Promise((resolve, reject) => proc.on('exit', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}`)))).on('error', reject)) }
}

const up = (url) => fetch(url).then(() => true, () => false)
let appUrl = 'http://localhost:5173/'
let server = null
if (!(await up(appUrl))) {
  server = await createServer({ root: path.resolve(import.meta.dirname, '..'), logLevel: 'warn' })
  await server.listen()
  appUrl = server.resolvedUrls?.local[0] ?? appUrl
}

// drawing and reading back each frame is most of the work: on the graphics card when it can be
// used from a headless browser, in software otherwise. VIDEO_GL=gpu|vulkan|software forces one.
const GL_ARGS = {
  gpu: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=gl'],
  vulkan: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=vulkan', '--enable-features=Vulkan'],
  software: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
}
const launch = (gl) =>
  chromium.launch({
    executablePath: process.env.CHROME ?? '/usr/bin/google-chrome',
    args: ['--autoplay-policy=no-user-gesture-required', ...GL_ARGS[gl], '--force-color-profile=srgb', '--hide-scrollbars'],
  })
/** true when WebGL runs on real hardware with these flags */
async function hardware(gl) {
  const browser = await launch(gl).catch(() => null)
  if (!browser) return false
  try {
    const page = await browser.newPage()
    const renderer = await page.evaluate(() => {
      const ctx = document.createElement('canvas').getContext('webgl')
      const info = ctx?.getExtension('WEBGL_debug_renderer_info')
      return ctx ? String(ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER)) : ''
    })
    return renderer !== '' && !/swiftshader|llvmpipe|software/i.test(renderer)
  } catch {
    return false
  } finally {
    await browser.close()
  }
}
const GL = process.env.VIDEO_GL in GL_ARGS ? process.env.VIDEO_GL : (await hardware('gpu')) ? 'gpu' : 'software'
const browsers = []
/** a browser with the song open, the cover set and the song waiting to be stepped */
async function openSong() {
  const browser = await launch(GL)
  browsers.push(browser)
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 })
  page.on('pageerror', (err) => console.error('page error:', err.message))
  await page.addInitScript(installClock)
  await page.goto(appUrl)
  await page.waitForSelector('input[type=file]', { state: 'attached' })
  await page.waitForFunction(() => window.kiln?.getState().status === 'ready')
  await page.setInputFiles('input[type=file]', songFile)
  await page.waitForFunction(() => window.kiln.getState().song !== null && !window.kiln.getState().loading, null, { timeout: 60_000 })
  await page.evaluate(() => document.fonts.ready)
  if (opt.cover) {
    // after the song: opening one puts back the cover stored with it (none, for a new one)
    const file = path.resolve(process.env.INIT_CWD ?? '.', opt.cover)
    const type = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif' }[path.extname(file).toLowerCase()] ?? 'image/png'
    const error = await page.evaluate(
      async ([name, mime, b64, dim]) => {
        const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
        const failed = await window.kilnCover.setCoverFile(new File([bytes], name, { type: mime }))
        window.kilnCover.updateSettings({ coverDim: dim, coverFit: 'cover' })
        return failed
      },
      [path.basename(file), type, fs.readFileSync(file).toString('base64'), Math.max(0, Math.min(1, Number(opt.dim)))],
    )
    if (error) console.warn(`cover: ${error}`)
  }
  await page.evaluate(() => {
    const player = window.kiln
    if (player.getState().loop) player.setLoop('off')
    player.setOffline(true)
    document.activeElement?.blur()
  })
  await page.waitForTimeout(500)
  return { browser, page }
}

const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'nin8tracker-video-'))
const started = Date.now()
try {
  // ---- the sound, and how long it is: the song runs through with nothing drawn ----
  const first = await openSong()
  const rawAudio = path.join(temp, 'audio.pcm')
  const audioOut = fs.openSync(rawAudio, 'w')
  const rate = await first.page.evaluate(() => window.kiln.sampleRate)
  let peak = 1
  let carry = 0
  for (let n = 0; n < LEAD; n++) {
    carry += rate / FPS
    fs.writeSync(audioOut, Buffer.alloc(Math.floor(carry) * 4))
    carry -= Math.floor(carry)
  }
  await first.page.evaluate(() => {
    window.__video.reset()
    window.kiln.playFromStart()
  })
  let songFrames = 0
  for (let wraps = 0; ; ) {
    const res = await first.page.evaluate(([fps]) => window.__video.skip(600, fps, true), [FPS])
    songFrames += res.done
    if (res.wrapped) wraps++
    const over = wraps >= PASSES || !res.playing
    // the frame that went back belongs to the pass after the last
    if (over && res.wrapped) songFrames--
    const data = Buffer.from(await first.page.evaluate(() => window.__video.drain()), 'base64')
    const keep = over && res.wrapped ? data.subarray(0, Math.max(0, data.length - Math.floor(rate / FPS) * 4)) : data
    for (let i = 0; i + 1 < keep.length; i += 2) peak = Math.max(peak, Math.abs(keep.readInt16LE(i)))
    fs.writeSync(audioOut, keep)
    if (over) break
  }
  fs.closeSync(audioOut)
  await first.browser.close()
  const total = LEAD + songFrames
  const jobs = Math.max(1, Math.min(Number(opt.jobs) || Math.floor(os.cpus().length / 3), Math.floor(total / 300) || 1, 12))
  console.log(`${base}: ${(total / FPS).toFixed(1)} s, ${total} frames at ${W}x${H}, ${jobs} browser${jobs > 1 ? 's' : ''}, ${GL === 'software' ? 'software drawing' : 'graphics card'}`)

  // ---- the pictures: each browser draws its own stretch ----
  const sceneList = opt['no-tour'] ? [] : TOUR.map(([at, run]) => ({ frame: Math.round(at * total), run }))
  const SHOT = process.env.VIDEO_SHOT === 'jpeg' ? { format: 'jpeg', quality: 100 } : { format: 'png', optimizeForSpeed: true }
  /** frames drawn (and thrown away) before a stretch, so what moves on its own is where it would be */
  const WARM = FPS * 3
  let shot = 0
  const spent = { draw: 0, shoot: 0, pipe: 0 }
  const report = setInterval(() => {
    const elapsed = (Date.now() - renderFrom) / 1000
    process.stdout.write(`\r${Math.round((shot / total) * 100)}%  frame ${shot}/${total}  ${(shot / Math.max(1, elapsed)).toFixed(1)} fps   `)
  }, 2000)
  const renderFrom = Date.now()

  async function renderStretch(index, from, to) {
    const { browser, page } = await openSong()
    const cdp = await page.context().newCDPSession(page)
    const file = path.join(temp, `part${String(index).padStart(3, '0')}.mkv`)
    const video = ffmpeg(['-f', 'image2pipe', '-framerate', String(FPS), '-c:v', SHOT.format === 'jpeg' ? 'mjpeg' : 'png', '-i', '-', '-c:v', 'libx264rgb', '-preset', 'ultrafast', '-crf', '0', file], ['pipe', 'ignore', 'inherit'])
    const scenes = [...sceneList]
    const warmFrom = Math.max(0, from - WARM)
    await page.evaluate(() => {
      window.__video.hold()
      window.__video.reset()
    })
    let frame = 0
    const direct = async () => {
      while (scenes.length > 0 && scenes[0].frame <= frame) await scenes.shift().run(page)
    }
    const startSong = () => page.evaluate(() => window.kiln.playFromStart())
    while (frame < to) {
      await direct()
      if (frame === LEAD) await startSong()
      if (frame < warmFrom) {
        // unseen: straight to the next scene, the first note or the warm-up
        const stops = [warmFrom, scenes[0]?.frame ?? to, frame < LEAD ? LEAD : to].filter((stop) => stop > frame)
        const count = Math.min(...stops) - frame
        if (frame >= LEAD) await page.evaluate(([n, fps]) => window.__video.skip(n, fps, false, true), [count, FPS])
        frame += count
        continue
      }
      const t0 = performance.now()
      await page.evaluate(([fps, play]) => window.__video.frame(fps, play), [FPS, frame >= LEAD])
      const t1 = performance.now()
      spent.draw += t1 - t0
      if (frame >= from) {
        const { data } = await cdp.send('Page.captureScreenshot', SHOT)
        const t2 = performance.now()
        spent.shoot += t2 - t1
        if (!video.proc.stdin.write(Buffer.from(data, 'base64'))) await new Promise((resolve) => video.proc.stdin.once('drain', resolve))
        spent.pipe += performance.now() - t2
        shot++
      }
      frame++
    }
    video.proc.stdin.end()
    await video.done
    await browser.close()
    return file
  }

  const bounds = Array.from({ length: jobs + 1 }, (_, i) => Math.round((total * i) / jobs))
  const parts = await Promise.all(bounds.slice(0, -1).map((from, i) => renderStretch(i, from, bounds[i + 1])))
  clearInterval(report)
  if (process.env.VIDEO_PROFILE) console.log(`\nper frame: draw ${(spent.draw / total).toFixed(1)} ms, screenshot ${(spent.shoot / total).toFixed(1)} ms, to ffmpeg ${(spent.pipe / total).toFixed(1)} ms`)

  const seconds = total / FPS
  const drawn = Date.now()
  console.log(`\rencoding ${path.basename(outFile)}…                          `)
  const list = path.join(temp, 'parts.txt')
  fs.writeFileSync(list, parts.map((file) => `file '${file}'\n`).join(''))
  const fadeAt = Math.max(0, seconds - FADE).toFixed(3)
  const codecs = outFile.endsWith('.webm')
    ? ['-c:v', 'libvpx-vp9', '-crf', '24', '-b:v', '0', '-row-mt', '1', '-cpu-used', '3', '-c:a', 'libopus', '-b:a', '192k']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '14', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '320k', '-movflags', '+faststart']
  fs.mkdirSync(path.dirname(outFile), { recursive: true })
  await ffmpeg(
    ['-f', 'concat', '-safe', '0', '-i', list, '-f', 's16le', '-ar', String(rate), '-ac', '2', '-i', rawAudio,
      '-filter:v', `fade=t=out:st=${fadeAt}:d=${FADE}`,
      // quiet songs are brought up to 1 dB under full scale; none is turned down
      '-filter:a', `volume=${Math.max(1, (32767 * 0.89) / peak).toFixed(3)},afade=t=out:st=${fadeAt}:d=${FADE}`,
      ...codecs, '-shortest', outFile],
    ['ignore', 'ignore', 'inherit'],
  ).done
  if (process.env.VIDEO_PROFILE) console.log(`sound ${((renderFrom - started) / 1000).toFixed(0)} s, pictures ${((drawn - renderFrom) / 1000).toFixed(0)} s, encoding ${((Date.now() - drawn) / 1000).toFixed(0)} s`)
  console.log(`saved ${outFile}  (${seconds.toFixed(1)} s, rendered in ${((Date.now() - started) / 1000).toFixed(0)} s)`)
} finally {
  await Promise.all(browsers.map((browser) => browser.close().catch(() => undefined)))
  fs.rmSync(temp, { recursive: true, force: true })
  await server?.close()
}
process.exit(0)
