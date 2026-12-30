import {serverMode} from '../bridge'
import {useKeepfinMode} from '../mode'
import {usePhone} from '../shell/phone'
import {updateSettings, useMeta} from '../store'
import {Segmented} from '../ui/controls'
import {Group, SettingCard} from '../ui/SettingCard'
import {AccentPicker} from './appearance/AccentPicker'
import {LookCode} from './appearance/LookCode'
import {LookPicker} from './appearance/LookPicker'
import {PageLocks} from './appearance/PageLocks'
import {ShapeSettings} from './appearance/ShapeSettings'
import {ThemePicker} from './appearance/ThemePicker'

type StartPage = 'downloads' | 'library' | 'last'

export function AppearanceSettings() {
  const {settings} = useMeta()
  const full = useKeepfinMode() === 'full'
  const phone = usePhone()
  return (
    <>
      {full && <LookPicker phone={phone} />}
      <ThemePicker />
      <AccentPicker />
      <ShapeSettings full={full} phone={phone} />
      {full && <PageLocks phone={phone} />}
      <LookCode phone={phone} />
      <Group cards title="When Keepfin opens">
        <SettingCard
          anchor="start-page"
          icon="home"
          title="Open Keepfin on"
          description={`Where I left off brings back the page you were on when you ${serverMode ? 'left' : 'closed Keepfin'}.`}
          control={
            <Segmented<StartPage>
              label="Open Keepfin on"
              value={settings.startPage}
              onChange={(startPage) => void updateSettings({startPage})}
              options={[
                {value: 'last', label: 'Where I left off'},
                {value: 'downloads', label: 'Downloads'},
                ...(full ? [{value: 'library' as const, label: 'Home'}] : []),
              ]}
            />
          }
        />
      </Group>
    </>
  )
}
