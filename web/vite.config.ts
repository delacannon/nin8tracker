import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin } from 'vite'

/** Furnace's own demos, then the songs kept beside the repo's code (`demos-local/`, not in git) */
const DEMO_DIRS = [path.resolve(import.meta.dirname, '../furnace/demos'), path.resolve(import.meta.dirname, '../demos-local')]
const SONG_EXT = /\.(fur|dmf|mod|s3m|xm|it|fc13|fc14|smod|fc|ftm|0cc|dnm|eft|fub|tfe|vgm|vgz|s98)$/i

/**
 * Dev only: serves Furnace's demo songs from the source checkout, and the local ones
 * (register logs of games and the like). None of them are under the GPL (all rights
 * reserved by their authors), so they are never copied into the production build.
 */
function furnaceDemos(): Plugin {
  return {
    name: 'furnace-demos',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/demo-index.json', (_req, res) => {
        const index: Record<string, string[]> = {}
        for (const root of DEMO_DIRS) {
          if (!fs.existsSync(root)) continue
          for (const dir of fs.readdirSync(root, { withFileTypes: true })) {
            if (!dir.isDirectory()) continue
            const files = fs.readdirSync(path.join(root, dir.name)).filter((f) => SONG_EXT.test(f))
            if (files.length > 0) index[dir.name] = [...new Set([...(index[dir.name] ?? []), ...files])].sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
          }
        }
        res.setHeader('Content-Type', 'application/json')
        res.end(JSON.stringify(index))
      })
      server.middlewares.use('/demos', (req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0] ?? '')
        const file = DEMO_DIRS.map((root) => ({ root, at: path.resolve(root, `.${rel}`) })).find(({ root, at }) => at.startsWith(root + path.sep) && fs.existsSync(at))?.at
        if (!file || !SONG_EXT.test(file)) {
          next()
          return
        }
        res.setHeader('Content-Type', 'application/octet-stream')
        fs.createReadStream(file).pipe(res)
      })
    },
  }
}

// https://vite.dev/config/
const pkg = JSON.parse(fs.readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8')) as { version: string }

export default defineConfig({
  // GitHub Pages serves the app under /<repo>/; the workflow sets VITE_BASE
  base: process.env.VITE_BASE ?? '/',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [react(), furnaceDemos()],
  worker: { format: 'es' },
})
