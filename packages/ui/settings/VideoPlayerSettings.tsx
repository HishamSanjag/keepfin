// Settings group for the video player: list style, see-through, what the list shows, frame controls and Autoplay.
// The same values the player reads (player/videoPrefs.ts), so a change here shows in the open player at once.
import {useState} from 'react'
import {VideoShortcuts} from '../player/VideoShortcuts'
import {clampOpacity, OPACITY_MAX, OPACITY_MIN, setVideoPref, useVideoPrefs, type ListSections, type ListStyle} from '../player/videoPrefs'
import {Segmented, Switch} from '../ui/controls'
import {Group, SettingCard} from '../ui/SettingCard'

const sectionRows: {key: keyof ListSections; label: string}[] = [
  {key: 'thisList', label: 'This list'},
  {key: 'continue', label: 'Continue watching'},
  {key: 'sameChannel', label: 'Same channel'},
  {key: 'recent', label: 'Recently added'},
]

export function VideoPlayerSettings() {
  const prefs = useVideoPrefs()
  const [sheet, setSheet] = useState(false)
  return (
    <Group cards id="video-player" title="Video player">
      <SettingCard
        anchor="video-list-style"
        icon="queue"
        title="List style"
        description="The video list opens from the list button in the player (or the V key)."
        control={
          <Segmented<ListStyle>
            label="List style"
            value={prefs.listStyle}
            onChange={(value) => setVideoPref('listStyle', value)}
            options={[
              {value: 'panel', label: 'Side panel'},
              {value: 'shelf', label: 'Bottom shelf'},
            ]}
          />
        }
      />
      <SettingCard
        anchor="video-list-opacity"
        icon="eye"
        title="Panel see-through"
        description="How much of the video shows through the list. Further left is more see-through."
        control={
          <input
            type="range"
            className="range"
            aria-label="Panel see-through"
            min={OPACITY_MIN}
            max={OPACITY_MAX}
            step={0.05}
            value={prefs.panelOpacity}
            style={{['--fill' as string]: `${((prefs.panelOpacity - OPACITY_MIN) / (OPACITY_MAX - OPACITY_MIN)) * 100}%`}}
            aria-valuetext={`${Math.round((1 - prefs.panelOpacity) * 100)} % see-through`}
            onChange={(event) => setVideoPref('panelOpacity', clampOpacity(Number(event.target.value)))}
          />
        }
      />
      <SettingCard anchor="video-list-shows" icon="list" title="The list shows" description="Parts of the video list. A part with nothing to show is hidden anyway.">
        <div className="settings-rows">
          {sectionRows.map((row) => (
            <div key={row.key} className="setting-sub-row">
              <span>{row.label}</span>
              <Switch label={row.label} checked={prefs.listSections[row.key]} onChange={(value) => setVideoPref('listSections', {...prefs.listSections, [row.key]: value})} />
            </div>
          ))}
        </div>
      </SettingCard>
      <SettingCard
        anchor="video-frame-controls"
        icon="video"
        title="Always show frame controls when paused"
        description="Off: the comma and full stop keys step frames, and Advanced › Frame by frame shows the buttons until you play again."
        control={<Switch label="Always show frame controls when paused"checked={prefs.showFrameControls} onChange={(value) => setVideoPref('showFrameControls', value)} />}
      />
      <SettingCard
        anchor="video-frame-keys"
        icon="video"
        title="Frame keys work while playing"
        description="The comma and full stop keys pause the video first, then step one frame."
        control={<Switch label="Frame keys work while playing" checked={prefs.frameStepKeysWhilePlaying} onChange={(value) => setVideoPref('frameStepKeysWhilePlaying', value)} />}
      />
      <SettingCard
        anchor="video-autoplay"
        icon="skipNext"
        title="Autoplay"
        description="Play the next video of the list when one ends."
        control={<Switch label="Autoplay" checked={prefs.autoplay} onChange={(value) => setVideoPref('autoplay', value)} />}
      />
      <SettingCard anchor="video-shortcuts" icon="help" title="Keyboard shortcuts" description="Every key the video player understands." control={<button type="button" className="btn btn-secondary btn-md" onClick={() => setSheet(true)}>Show shortcuts</button>} />
      {sheet && <VideoShortcuts onClose={() => setSheet(false)} />}
    </Group>
  )
}
