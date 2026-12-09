// "Shared with you" in the sidebar: the spaces other people share, with the owner's name. Only in the Windows app while connected to a server
// (or while a copy of the lists exists); the web page the server serves has its own shared view.
import {setLibView, useLibView} from '../library/libNav'
import {navigate, useNav} from '../nav'
import {serverLinkAvailable, useServerLink} from '../serverLink'
import {Icon} from '../ui/Icon'

export function SharedGroup({collapsed = false}: {collapsed?: boolean}) {
  const {state} = useServerLink()
  const view = useLibView()
  const {tab} = useNav()
  const spaces = state?.shared?.spaces ?? []
  if (!serverLinkAvailable || !spaces.length) return null
  return (
    <>
      <div className="side-label">Shared with you</div>
      <ul className="your-list" aria-label="Shared with you">
        {spaces.map((space) => {
          const selected = tab === 'Library' && view.type === 'shared' && view.id === space.id
          return (
            <li key={space.id}>
              <button
                type="button"
                className={`side-item side-entry${selected ? ' selected' : ''}`}
                aria-current={selected ? 'page' : undefined}
                title={collapsed ? `${space.name}, from ${space.ownerName}` : undefined}
                onClick={() => {
                  setLibView({type: 'shared', id: space.id})
                  navigate('Library')
                }}
              >
                <span className="side-cover" aria-hidden="true">
                  <Icon name={space.kept ? 'download' : 'folder'} size={15} />
                </span>
                <span className="side-name">{space.name}</span>
                <span className="side-from">from {space.ownerName}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </>
  )
}
