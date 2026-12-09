// The signed-in person at the end of the header on the server's web page: their picture, and a menu with Account, Switch person and Sign out.
import {navigate} from '../nav'
import {roleLabel, signOut, switchPerson, useMe} from '../server'
import {Menu, type MenuItem} from '../ui/Menu'
import {openWelcome} from '../welcome/welcomeState'
import {PersonAvatar} from './PersonAvatar'

export function PersonMenu() {
  const me = useMe()
  if (!me) return null
  const items: MenuItem[] = [
    {heading: `${me.name} · ${roleLabel(me.role)}`},
    {label: 'Account', icon: 'user', onSelect: () => navigate('Settings', 'account')},
    ...(me.role === 'owner' ? [{label: 'People', icon: 'people', onSelect: () => navigate('Settings', 'people')}, {label: 'Setup guide', icon: 'help', onSelect: openWelcome}] : []),
    'separator',
    {label: 'Switch person', icon: 'refresh', onSelect: () => void switchPerson()},
    {label: 'Sign out', icon: 'close', tone: 'danger', onSelect: () => void signOut()},
  ]
  return <Menu label={`${me.name}: account menu`} items={items} trigger={<PersonAvatar person={me} size={30} />} triggerClassName="person-trigger" width={240} />
}
