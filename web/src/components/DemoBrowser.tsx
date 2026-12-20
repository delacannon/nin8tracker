import { useEffect, useMemo, useState } from 'react'
import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { useSettings } from '../engine/settings'

type DemoIndex = Record<string, string[]>

/** demo folders with OPN / OPNA (PC-88 / PC-98) songs, and the local register logs; the rest show with "All chip types" */
const OPN_DEMO_FOLDERS = ['songs', 'pc98', 'pc88', 'vgz', 'vgm', 's98']

/** Lists the demo songs: the ones published with the app and, on the dev server, those of the Furnace source checkout. */
export function DemoBrowser() {
  const player = getPlayer()
  const { fileName } = usePlayerState()
  const [index, setIndex] = useState<DemoIndex>({})
  const [query, setQuery] = useState('')
  const { allChips } = useSettings()

  useEffect(() => {
    let cancelled = false
    fetch(`${import.meta.env.BASE_URL}demo-index.json`)
      .then((res) => (res.ok ? (res.json() as Promise<DemoIndex>) : {}))
      .then((data) => {
        if (!cancelled) setIndex(data)
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return Object.entries(index)
      .filter(([category]) => allChips || OPN_DEMO_FOLDERS.includes(category))
      .map(([category, files]) => ({
        category,
        files: q ? files.filter((f) => f.toLowerCase().includes(q) || category.includes(q)) : files,
      }))
      .filter((group) => group.files.length > 0)
  }, [index, query, allChips])

  if (Object.keys(index).length === 0) return null

  return (
    <section className="demos" aria-label="Demo songs">
      <h3>{allChips ? 'Demo songs' : 'PC-98 demo songs'}</h3>
      <input
        type="search"
        placeholder="Filter demos…"
        aria-label="Filter demos"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      <div className="demo-list">
        {filtered.map(({ category, files }) => (
          <details key={category} open={query.trim() !== '' || filtered.length === 1}>
            <summary>
              {category} <span>{files.length}</span>
            </summary>
            <ul>
              {files.map((file) => (
                <li key={file}>
                  <button
                    type="button"
                    className={file === fileName ? 'is-current' : undefined}
                    data-menu-close
                    onClick={() =>
                      void player.loadUrl(`${import.meta.env.BASE_URL}demos/${encodeURIComponent(category)}/${encodeURIComponent(file)}`, file)
                    }
                  >
                    {file.replace(/\.[^.]+$/, '').replace(/_/g, ' ')}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        ))}
      </div>
      {import.meta.env.DEV && <p className="demo-note">Dev server: Furnace's demo songs are © their authors (not GPL) and are not bundled.</p>}
    </section>
  )
}
