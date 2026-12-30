import assert from 'node:assert/strict'
import test from 'node:test'
import {macMenu} from './macMenu.js'

test('the Mac menu has the standard menus, and its own items ask the screens', () => {
  const asked: string[] = []
  const menus = macMenu((command) => asked.push(command))
  assert.deepEqual(menus.map((menu) => menu.label ?? menu.role), ['Keepfin', 'editMenu', 'View', 'Window', 'Help'])
  for (const menu of menus) for (const item of (menu.submenu ?? []) as {click?: () => void}[]) item.click?.()
  assert.deepEqual(asked, ['settings', 'cardsBigger', 'cardsSmaller', 'cardsReset', 'help'])
})
