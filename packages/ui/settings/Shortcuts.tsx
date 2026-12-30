import {commandCap, macKeys} from '../platformWords'
import {Kbd} from '../ui/controls'

const mod = commandCap()
const shift = macKeys ? '⇧' : 'Shift'

const shortcuts: [string[], string][] = [
  [[mod, 'K'], 'Search your library (or paste a link into the search bar)'],
  [['/'], 'Search, when you are not typing'],
  [[mod, ','], 'Open Settings'],
  [[mod, 'B'], 'Show or hide the sidebar'],
  [['Space'], 'Play or pause the song'],
  [['Esc'], 'Close the full player, the lyrics or a dialog'],
  [[mod, 'L'], 'Focus the link field on Downloads'],
  [[mod, 'V'], 'Paste and inspect a link from anywhere'],
  [[mod, 'A'], 'Select everything in a list'],
  [[mod, '+'], `Make cards bigger (${mod} + − smaller, ${mod} + 0 back to 100%, or ${mod} + the mouse wheel)`],
  macKeys ? [['⌘', '['], 'Go back (⌘ ] goes forward)'] : [['Alt', '←'], 'Go back (Alt + → goes forward)'],
  [[shift, 'Click'], 'Select a range of entries'],
]

/** The list on its own, for About & help (inside Help, folded until opened). */
export function ShortcutList() {
  return (
      <dl className="shortcuts">
        {shortcuts.map(([keys, text]) => (
          <div key={text}>
            <dt>
              {keys.map((key) => (
                <Kbd key={key}>{key}</Kbd>
              ))}
            </dt>
            <dd>{text}</dd>
          </div>
        ))}
      </dl>
  )
}
