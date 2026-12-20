import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Songs published with the app: `demos/<folder>/` of this repo, free to share */
const PUBLIC_DEMOS = path.resolve(import.meta.dirname, '../demos')
/** Dev only: Furnace's own demos and the songs kept beside the repo's code (`demos-local/`, not in git) */
const DEV_DEMOS = [path.resolve(import.meta.dirname, '../furnace/demos'), path.resolve(import.meta.dirname, '../demos-local')]
const SONG_EXT = /\.(fur|dmf|mod|s3m|xm|it|fc13|fc14|smod|fc|ftm|0cc|dnm|eft|fub|tfe|vgm|vgz|s98)$/i

/** folder name → song files, over the given roots */
function demoIndex(roots: string[]): Record<string, string[]> {
  const index: Record<string, string[]> = {}
  for (const root of roots) {
    if (!fs.existsSync(root)) continue
    for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
      if (!dir.isDirectory()) continue
      const files = fs.readdirSync(path.join(root, dir.name)).filter((f) => SONG_EXT.test(f))
      if (files.length > 0) index[dir.name] = [...new Set([...(index[dir.name] ?? []), ...files])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    }
  }
  return index
}

/**
 * The Demos menu: `demo-index.json` and the songs under `demos/`.
 * The build ships only the repo's `demos/` folder. The dev server also serves Furnace's demo
 * songs from the source checkout and the local ones (register logs of games and the like):
 * those are not under the GPL (all rights reserved by their authors), so they are never
 * copied into the production build.
 */
function demoSongs(): Plugin {
  return {
    name: 'demo-songs',
    configureServer(server) {
      const roots = [PUBLIC_DEMOS, ...DEV_DEMOS]
      server.middlewares.use('/demo-index.json', (_req, res) => {
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(demoIndex(roots)))
      })
      server.middlewares.use('/demos', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0] ?? '')
        const file = roots.map((root) => ({ root, at: path.resolve(root, `.${rel}`) })).find(({ root, at }) => at.startsWith(root + path.sep) && fs.existsSync(at))?.at
        if (!file || !SONG_EXT.test(file)) {
          next()
          return
        }
        res.setHeader('Content-Type', 'application/octet-stream')
        fs.createReadStream(file).pipe(res)
      })
    },
    generateBundle() {
      const index = demoIndex([PUBLIC_DEMOS])
      this.emitFile({ type: 'asset', fileName: 'demo-index.json', source: JSON.stringify(index) })
      for (const [folder, files] of Object.entries(index)) {
        for (const file of files) this.emitFile({ type: 'asset', fileName: `demos/${folder}/${file}`, source: fs.readFileSync(path.join(PUBLIC_DEMOS, folder, file)) })
      }
    },
  }
}

// https://vite.dev/config/
const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }

export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the workflow sets VITE_BASE
  base: process.env.VITE_BASE ?? '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), demoSongs()],
  worker: { format: 'es' },
})
