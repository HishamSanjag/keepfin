import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readThemePrefs, shownTheme, themeAccents, themeMeasures, themePresets, washOf} from './theme.js'

const system = {dark: true, moreContrast: false, accent: '#cc3366'}

test('theme adapter: nothing saved follows the system, in Ink and Porcelain', () => {
  const prefs = readThemePrefs(undefined)
  assert.equal(shownTheme(prefs, system).id, 'ink')
  assert.equal(shownTheme(prefs, {...system, dark: false}).id, 'porcelain')
})

test('theme adapter: more contrast keeps the theme and the accent, with stronger words', () => {
  const prefs = readThemePrefs({mode: 'dark', dark: 'pine', accent: 'rose'})
  const usual = shownTheme(prefs, system)
  const more = shownTheme(prefs, {...system, moreContrast: true})
  assert.deepEqual([usual.contrast, more.contrast, more.id], [false, true, 'pine'])
  assert.deepEqual([more.tokens.canvas, more.tokens.accent], [usual.tokens.canvas, usual.tokens.accent])
  assert.notEqual(more.tokens['text-3'], usual.tokens['text-3'])
})

test('theme adapter: sets, accents and the system’s accent', () => {
  assert.equal(themePresets().length, 12)
  assert.equal(themeAccents('pine').length, 8)
  const prefs = readThemePrefs({mode: 'dark', dark: 'dusk', accent: 'system'})
  const own = shownTheme({...prefs, accent: ''}, system).tokens.accent
  assert.notEqual(shownTheme(prefs, system).tokens.accent, own)
  // no accent from the system: the set's own
  assert.equal(shownTheme(prefs, {...system, accent: ''}).tokens.accent, own)
})

test('theme adapter: unknown choices fall back, measures and washes are there', () => {
  assert.deepEqual(readThemePrefs({mode: 'purple', dark: 'cream', corners: 7}), readThemePrefs(undefined))
  assert.equal(themeMeasures.density.standard.row, 44)
  assert.match(washOf('ink', [200, 30, 30]), /^#[0-9a-f]{6}$/)
})
