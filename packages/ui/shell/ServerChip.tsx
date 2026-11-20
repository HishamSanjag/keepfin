import {navigate} from '../nav'
import {serverLinkAvailable, useServerLink} from '../serverLink'
import {chipFor} from '../settings/serverLink/serverWords'
import {Icon} from '../ui/Icon'

/** A quiet note in the header while the server connection needs saying something (offline, syncing, removed, signed out). Hidden when all is well; opens Settings › Server. */
export function ServerChip() {
  const {state} = useServerLink()
  const chip = serverLinkAvailable ? chipFor(state) : null
  return (
    <span className="server-chip-slot" role="status">
      {chip && (
        <button type="button" className={`server-chip server-chip-${chip.tone}`} aria-label={`${chip.label}. Open Server settings`} title={chip.label} onClick={() => navigate('Settings', 'server')}>
          <Icon name={chip.icon} size={14} />
          <span>{chip.label}</span>
        </button>
      )}
    </span>
  )
}
