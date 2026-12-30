import {getLook, setLook, useAppearance} from '../../appearance'
import {serverMode} from '../../bridge'
import {CardSizeSlider, CardTextChoice} from '../../media/CardControls'
import {layoutById, layouts, usePlayerLayout} from '../../player/full/layouts'
import {commandCap, words} from '../../platformWords'
import {setSidebarStyle, useSidebarPrefs, type SidebarStyle} from '../../shell/sidebarPrefs'
import {readThemePrefs, themeMeasures, type Corners, type Density, type Typeface} from '../../../shared/core/theme'
import {toast} from '../../toasts'
import {Button, Segmented, Switch} from '../../ui/controls'
import {Group, SettingCard} from '../../ui/SettingCard'
import {ScaleControl} from './ScaleControl'

const measureOptions = <T extends string>(measures: Record<T, {label: string}>) => (Object.keys(measures) as T[]).map((value) => ({value, label: measures[value].label}))

/** The same choice as the button in the full player's header (player/full/layouts.ts). */
function PlayerStyleSetting() {
  const [current, choose] = usePlayerLayout()
  return (
    <SettingCard
      anchor="player-style"
      icon="video"
      title="Player style"
      description={layoutById(current).summary}
      control={<Segmented label="Player style" value={current} onChange={choose} options={layouts.map((layout) => ({value: layout.id, label: layout.name}))} />}
    />
  )
}

function resetLook() {
  const before = getLook()
  setLook(readThemePrefs(undefined))
  toast({key: 'look-reset', tone: 'success', message: 'Theme choices are back to their defaults', action: {label: 'Undo', run: () => setLook(before)}})
}

export function ShapeSettings({full, phone}: {full: boolean; phone: boolean}) {
  const {look, scale} = useAppearance()
  const sidebar = useSidebarPrefs()
  return (
    <Group cards title="Shape and size">
      <SettingCard
        anchor="corners"
        icon="crop"
        title="Corners"
        control={<Segmented<Corners> label="Corners" value={look.corners} onChange={(corners) => setLook({corners})} options={measureOptions(themeMeasures.corners)} />}
      />
      <SettingCard
        anchor="density"
        icon="rows"
        title="Density"
        description="The height of rows and buttons, and the space between cards."
        control={<Segmented<Density> label="Density" value={look.density} onChange={(density) => setLook({density})} options={measureOptions(themeMeasures.density)} />}
      />
      <SettingCard
        anchor="typeface"
        icon="edit"
        title="Typeface"
        description={`Keepfin’s own letters, or the ones ${serverMode ? 'this device' : words.system} uses.`}
        control={
          <Segmented<Typeface>
            label="Typeface"
            value={look.typeface}
            onChange={(typeface) => setLook({typeface})}
            options={[
              {value: 'keepfin', label: 'Keepfin'},
              {value: 'system', label: 'System'},
            ]}
          />
        }
      />
      <SettingCard anchor="size" icon="zoomIn" title="Interface size" description="Scales text and controls from 80% to 140%." control={<ScaleControl scale={scale} />} />
      {!phone && (
        <SettingCard
          anchor="sidebar-style"
          icon="sidebar"
          title="Panels"
          description="Floating leaves a gap around the panels; edge to edge closes it. Drag the sidebar’s edge to change its width."
          control={
            <Segmented<SidebarStyle>
              label="Panels"
              value={sidebar.style}
              onChange={setSidebarStyle}
              options={[
                {value: 'floating', label: 'Floating'},
                {value: 'docked', label: 'Edge to edge'},
              ]}
            />
          }
        />
      )}
      {full && <PlayerStyleSetting />}
      {full && (
        <SettingCard anchor="cards" icon="grid" title="Cards" description={`The size of covers and thumbnails, and the words under them. ${commandCap()} + and ${commandCap()} − change the size anywhere.`}>
          <div className="card-settings">
            <CardSizeSlider />
            <CardTextChoice />
          </div>
        </SettingCard>
      )}
      {full && (
        <SettingCard
          anchor="artwork"
          icon="image"
          title="Colour from artwork"
          description="The top of a page takes the colour of its picture."
          control={<Switch label="Colour from artwork" checked={look.artwork} onChange={(artwork) => setLook({artwork})} />}
        />
      )}
      <SettingCard
        anchor="contrast"
        icon="appearance"
        title="More contrast"
        description={`Stronger text and lines. Also on when ${serverMode ? 'this device' : words.system} asks for it.`}
        control={<Switch label="More contrast" checked={look.contrast} onChange={(contrast) => setLook({contrast})} />}
      />
      <div className="look-reset">
        <Button size="sm" variant="ghost" icon="undo" onClick={resetLook}>
          Reset look
        </Button>
      </div>
    </Group>
  )
}
