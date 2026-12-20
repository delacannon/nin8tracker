import { getPlayer } from '../engine/player'
import { usePlayerState } from '../engine/hooks'
import { NEW_SONGS } from '../engine/opn'
import type { ProjectMeta } from '../engine/projects'
import { Logo } from './Logo'

/** "5 min ago", "yesterday", or the date for older ones */
function ago(time: number): string {
  const min = Math.floor((Date.now() - time) / 60000)
  if (min < 1) return 'just now'
  if (min < 60) return `${min} min ago`
  const hours = Math.floor(min / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'yesterday'
  if (days < 7) return `${days} days ago`
  return new Date(time).toLocaleDateString()
}

/** short chip label of a project: "YM2608", "YM2203 ext", or what the engine calls it */
function chipLabel(chips: string): string {
  const model = /YM\d{4}/.exec(chips)?.[0]
  if (!model) return chips || 'song'
  return /Extended/.test(chips) ? `${model} ext` : model
}

function ProjectCard({ project }: { project: ProjectMeta }) {
  const player = getPlayer()
  const title = project.title || project.name.replace(/\.[^.]+$/, '')
  return (
    <li
      className={`home-card${project.look?.cover ? ' has-cover' : ''}${project.look?.coverPixel ? ' is-pixel' : ''}`}
      style={project.look?.cover ? { backgroundImage: `url(${project.look.cover.url})` } : undefined}
    >
      <button type="button" className="home-card-open" onClick={() => void player.openProject(project.id)} title={`Open ${project.name}`}>
        <span className="home-card-top">
          <b>{chipLabel(project.chips)}</b>
          {project.unsaved && <i>not saved to file</i>}
        </span>
        <strong>{title}</strong>
        <span className="home-card-sub">{project.author || (project.title ? project.name : '\u00a0')}</span>
        <span className="home-card-meta">
          {project.instruments > 0 && (
            <>
              {project.instruments} ins · {project.orders} ord ·{' '}
            </>
          )}
          {ago(project.time)}
        </span>
      </button>
      <button
        type="button"
        className="home-card-del"
        aria-label={`Remove ${title} from recent projects`}
        title="Remove from this list"
        onClick={() => {
          if (!project.unsaved || window.confirm(`Remove "${title}"? It was never saved to a file: its edits will be lost.`)) void player.removeProject(project.id)
        }}
      >
        ×
      </button>
    </li>
  )
}

/** what shows while no song is open: new song, open a file, and the songs opened or made before */
export function StartScreen({ onOpen }: { onOpen: () => void }) {
  const player = getPlayer()
  const { status, loading, recent, version } = usePlayerState()
  const ready = status === 'ready'
  return (
    <main className="home">
      <header className="home-head">
        <Logo height={56} />
        <p>OPN / OPNA tracker · PC-88 / PC-98 sound</p>
        <span className="home-status">{status === 'starting' ? 'Starting engine…' : loading ? 'Loading…' : ready ? `Furnace engine ${version}` : 'Engine error'}</span>
      </header>

      <div className="home-body">
        <section className="home-start" aria-label="Start">
          <h2>New song</h2>
          <div className="home-new">
            {NEW_SONGS.map((item) => (
              <button key={item.chip} type="button" className="home-chip" disabled={!ready} onClick={() => player.newSong(item.chip)}>
                <span className="home-chip-name">
                  {item.name}
                  <i>{item.ext ? `${item.family} · ext. CH3` : item.family}</i>
                </span>
                <span className="home-chip-voices">
                  {item.voices.map((voice) => (
                    <b key={voice}>{voice}</b>
                  ))}
                </span>
              </button>
            ))}
          </div>

          <h2>Open</h2>
          <button type="button" className="home-drop" disabled={!ready} onClick={onOpen}>
            <strong>Drop a song anywhere</strong>
            <span>or click to choose a file</span>
            <small>.fur · .dmf · .vgm · .vgz · .s98 · tracker modules</small>
          </button>

          <p className="home-keys">
            <kbd>Enter</kbd> play · <kbd>Space</kbd> edit · <kbd>Z X C V…</kbd> notes
            <br />
            All shortcuts: Keys menu
          </p>
        </section>

        <section className="home-recent" aria-label="Recent projects">
          <h2>
            Recent projects <span>{recent.length}</span>
          </h2>
          {recent.length === 0 ? (
            <p className="home-none">Nothing here yet. Songs you open or make are kept in this browser and listed here; edits are stored as you make them.</p>
          ) : (
            <ul className="home-grid">
              {recent.map((project) => (
                <ProjectCard key={project.id} project={project} />
              ))}
            </ul>
          )}
        </section>
      </div>
    </main>
  )
}
