// The Mac's menu bar. Windows gets no menu from here. Copy and paste work in fields only because of the Edit menu.
import type {MenuItemConstructorOptions} from 'electron'
import type {MenuCommand} from '../../packages/shared/contracts.js'

export function macMenu(run: (command: MenuCommand) => void): MenuItemConstructorOptions[] {
  const item = (label: string, command: MenuCommand, accelerator?: string): MenuItemConstructorOptions => ({label, accelerator, click: () => run(command)})
  return [
    {
      label: 'Keepfin',
      submenu: [
        {role: 'about'},
        {type: 'separator'},
        item('Settings…', 'settings', 'Cmd+,'),
        {type: 'separator'},
        {role: 'services'},
        {type: 'separator'},
        {role: 'hide'},
        {role: 'hideOthers'},
        {role: 'unhide'},
        {type: 'separator'},
        {role: 'quit'},
      ],
    },
    {role: 'editMenu'},
    {
      label: 'View',
      // the app's own card size, as the shortcuts change it; not the page zoom
      submenu: [item('Bigger Cards', 'cardsBigger', 'Cmd+Plus'), item('Smaller Cards', 'cardsSmaller', 'Cmd+-'), item('Actual Card Size', 'cardsReset', 'Cmd+0'), {type: 'separator'}, {role: 'togglefullscreen'}],
    },
    {role: 'window', label: 'Window', submenu: [{role: 'minimize'}, {role: 'zoom'}, {role: 'close'}, {type: 'separator'}, {role: 'front'}]},
    {role: 'help', label: 'Help', submenu: [item('Keepfin Help', 'help')]},
  ]
}
