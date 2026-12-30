import type {CSSProperties} from 'react'
import {choosePreset, setLook, useAppearance} from '../../appearance'
import {serverMode} from '../../bridge'
import {words} from '../../platformWords'
import {themePresets, type ThemeMode, type ThemePreset} from '../../../shared/core/theme'
import {Segmented} from '../../ui/controls'
import {Icon} from '../../ui/Icon'
import {SettingCard} from '../../ui/SettingCard'
import {RadioSet} from './RadioSet'

const presets = themePresets()
const PREVIEW = ['floor', 'rail', 'canvas', 'surface', 'line', 'text', 'text-3', 'accent'] as const
/** The set's own colours, for its little picture. */
const colours = (preset: ThemePreset) => Object.fromEntries(PREVIEW.map((name) => [`--p-${name}`, preset.tokens[name]])) as CSSProperties

export function ThemePicker() {
  const {look, shown} = useAppearance()
  // With more contrast on, the shown set has its own id, so the chosen one of that side counts as showing.
  const showing = shown.dark ? look.dark : look.light
  return (
    <section className="settings-group" aria-label="Theme">
      <header>
        <h3>Theme</h3>
      </header>
      <div className="settings-cards">
        <SettingCard
          anchor="theme"
          icon="sun"
          title="Light or dark"
          description={`System follows ${serverMode ? 'this device' : words.system}.`}
          control={
            <Segmented<ThemeMode>
              label="Theme"
              value={look.mode}
              onChange={(mode) => setLook({mode})}
              options={[
                {value: 'system', label: 'System'},
                {value: 'light', label: 'Light'},
                {value: 'dark', label: 'Dark'},
              ]}
            />
          }
        />
      </div>
      {[true, false].map((dark) => {
        const chosen = dark ? look.dark : look.light
        return (
          <div className="theme-set" key={String(dark)}>
            <h4>{dark ? 'Dark' : 'Light'}</h4>
            <RadioSet
              label={dark ? 'Dark themes' : 'Light themes'}
              className="theme-tiles"
              value={chosen}
              onChoose={(id) => choosePreset(id, dark)}
              items={presets
                .filter((preset) => preset.dark === dark)
                .map((preset) => ({
                  id: preset.id,
                  name: preset.id === showing ? `${preset.name}, showing now` : preset.name,
                  className: `theme-tile${preset.id === showing ? ' showing' : ''}`,
                  content: (
                    <>
                      <span className="theme-art" style={colours(preset)} aria-hidden="true">
                        <span className="theme-art-rail" />
                        <span className="theme-art-page">
                          <span className="theme-art-card">
                            <i />
                            <i />
                            <b />
                          </span>
                        </span>
                      </span>
                      <span className="theme-name">
                        <span>{preset.name}</span>
                        {preset.id === chosen && <Icon name="check" size={14} />}
                      </span>
                    </>
                  ),
                }))}
            />
          </div>
        )
      })}
    </section>
  )
}
