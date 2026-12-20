import { KEY_HELP } from '../engine/keys'

export function KeysPanel() {
  return (
    <div className="keys-help">
      <div className="keys-groups">
        {KEY_HELP.map((group) => (
          <section key={group.group}>
            <h3>{group.group}</h3>
            <dl>
              {group.keys.map(([key, action]) => (
                <div key={key}>
                  <dt>{key}</dt>
                  <dd>{action}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="hint">Furnace defaults. Note keys go by key position. Browser keeps Ctrl+N, Ctrl+W, F11.</p>
    </div>
  )
}
