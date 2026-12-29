// What differs on a Mac in the screens: the device words and the command key. The desktop's preload says which platform it is;
// the web page of Keepfin Server and the browser preview keep the usual words and keys.
import {wordsFor} from '../shared/deviceWords'

const bridge = typeof window === 'undefined' ? undefined : window.keepfin

export const words = wordsFor(bridge?.server ? undefined : bridge?.platform)

/** Where the Storage and Library pages say the files are: on Keepfin Server's page, the server. */
export const filesPlace = bridge?.server ? 'the server' : words.thisPc

/** Whose keys these are: on Keepfin Server's page the browser's own computer, in the app the app's. */
export const keysFor = (server: boolean, browserPlatform: string, mac: boolean) => (server ? /Mac/.test(browserPlatform) : mac)

export const macKeys = keysFor(!!bridge?.server, typeof navigator === 'undefined' ? '' : navigator.platform, words.mac)

type Modifiers = {ctrlKey: boolean; metaKey: boolean}

/** Whether the command key is held: ⌘ on a Mac, Ctrl elsewhere (where the Windows key has always counted too). */
export const isCommandKey = (event: Modifiers, mac = macKeys) => (mac ? event.metaKey : event.ctrlKey || event.metaKey)

/** The command key's name on a key cap. */
export const commandCap = (mac = macKeys) => (mac ? '⌘' : 'Ctrl')

/** A shortcut as a label: "Ctrl+Shift+K", or on a Mac "⇧⌘K" (the Mac order is ⌥, ⇧, ⌘). */
export function shortcut(key: string, {shift = false, alt = false, mac = macKeys} = {}) {
  if (mac) return `${alt ? '⌥' : ''}${shift ? '⇧' : ''}⌘${key}`
  return ['Ctrl', alt && 'Alt', shift && 'Shift', key].filter(Boolean).join('+')
}

/** -1 back, 1 forward, or undefined: Alt + arrows, and on a Mac ⌘[ and ⌘]. */
export function historyStep(event: Modifiers & {altKey: boolean; shiftKey: boolean; key: string}, mac = macKeys): -1 | 1 | undefined {
  const held = mac ? event.metaKey && !event.altKey : event.altKey && !event.metaKey
  if (!held || event.ctrlKey || event.shiftKey) return
  const [back, forward] = mac ? ['[', ']'] : ['ArrowLeft', 'ArrowRight']
  return event.key === back ? -1 : event.key === forward ? 1 : undefined
}

/** The guide is written for Windows and touch; this says the same for a Mac. Order matters: phrases before single words. */
const macKeyNames: [RegExp, string][] = [
  [/Ctrl \+ and Ctrl − \(Ctrl 0 resets\) or Ctrl and the mouse wheel/g, '⌘+ and ⌘− (⌘0 resets) or ⌘ and the mouse wheel'],
  [/Ctrl-click/g, '⌘-click'],
  [/Ctrl\+/g, '⌘'],
  [/Alt\+Left/g, '⌘['],
  [/Alt\+Right/g, '⌘]'],
]
const macWords: [RegExp, string][] = [
  [/\bTap\b/g, 'Click'],
  [/\btap\b/g, 'click'],
  [/Windows looks in/g, 'Keepfin looks in'],
  [/the Windows media flyout/g, 'Now Playing in Control Center'],
  [/\b([Oo])n Windows\b/g, '$1n a Mac'],
  [/\b([Tt])his PC\b/g, '$1his Mac'],
  [/\b([Yy])our PC\b/g, '$1our Mac'],
  [/\bphone (and|or) PC\b/g, 'phone $1 Mac'],
  [/Recycle Bin/g, 'Mac’s Trash'],
]

/** [mac] changes the words, [keys] the names of the keys: the server's page in a Mac browser changes only those. */
export function guideText(text: string, mac = words.mac, keys = mac || macKeys) {
  const rules = [...(keys ? macKeyNames : []), ...(mac ? macWords : [])]
  return rules.reduce((out, [from, to]) => out.replace(from, to), text)
}
