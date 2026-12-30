import {setLook, useAppearance} from '../../appearance'
import {words} from '../../platformWords'
import {systemAccent} from '../../systemAccent'
import {SYSTEM_ACCENT, themeAccents, themePresets} from '../../../shared/core/theme'
import {Icon} from '../../ui/Icon'
import {RadioSet} from './RadioSet'

const presets = themePresets()

export function AccentPicker() {
  const {look, shown} = useAppearance()
  const preset = presets.find((item) => item.id === (shown.dark ? look.dark : look.light))!
  const system = systemAccent()
  const custom = look.accent.startsWith('#')
  const choices = [
    {id: '', name: 'Theme’s own', color: preset.tokens.accent},
    ...themeAccents(shown.id),
    ...(system ? [{id: SYSTEM_ACCENT, name: words.mac ? 'Same as your Mac' : `Same as ${words.system}`, color: system}] : []),
  ]
  const name = custom ? 'Your colour' : (choices.find((choice) => choice.id === look.accent) ?? choices[0]).name
  return (
    <section className="settings-group" aria-label="Accent" id="setting-accent">
      <header>
        <h3>Accent</h3>
        <p>The colour of buttons, links and what is selected.</p>
      </header>
      <div className="accent-row">
        <RadioSet
          label="Accent"
          className="accent-swatches"
          value={look.accent}
          onChoose={(accent) => setLook({accent})}
          items={choices.map((choice) => ({
            id: choice.id,
            name: choice.name,
            title: choice.name,
            className: `swatch${choice.id === '' ? ' swatch-own' : ''}${choice.id === SYSTEM_ACCENT ? ' swatch-system' : ''}`,
            style: {background: choice.color},
            content: choice.id === look.accent ? <Icon name="check" size={14} /> : choice.id === SYSTEM_ACCENT ? <Icon name="computer" size={14} /> : null,
          }))}
        />
        <label className={`swatch swatch-custom${custom ? ' checked' : ''}`} title="Your colour" style={custom ? {background: look.accent} : undefined}>
          <input type="color" aria-label={custom ? 'Your colour, chosen' : 'Your colour'} value={custom ? look.accent : preset.tokens.accent} onChange={(event) => setLook({accent: event.target.value})} />
          <Icon name={custom ? 'check' : 'plus'} size={14} />
        </label>
        <span className="accent-name">{name}</span>
      </div>
    </section>
  )
}
