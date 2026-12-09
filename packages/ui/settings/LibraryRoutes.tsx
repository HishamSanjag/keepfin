import type {LibrarySettings} from '../../shared/library'
import {defaultSpaceFolder, folderSpaces, type Space} from '../../shared/library'
import {libraryAct} from '../library/libStore'
import {useKeepfinRoot} from '../setup/storageApi'
import {updateSettings} from '../store'
import {Button, Select} from '../ui/controls'
import {Group, SettingCard} from '../ui/SettingCard'

type Props = {library: LibrarySettings; disabled: boolean; save: (change: Partial<LibrarySettings>) => void}

/** Where a download goes when nobody picks a space: by what it is (music, video, photos), else everything else. */
export function LibraryRoutes({library, disabled, save}: Props) {
  const root = useKeepfinRoot()
  const targets = folderSpaces(library.spaces)
  const options = targets.map((space) => ({value: space.id, label: space.name}))
  // Automatic: no explicit space, so videos go to the Videos space and photos to everything else
  const optional = [{value: '', label: 'Automatic'}, ...options]
  const hasPhotos = targets.some((space) => space.name.trim().toLowerCase() === 'photos')
  const makePhotos = async () => {
    const def: Space = {id: 'photos', name: 'Photos', kind: 'mixed', folder: root ? defaultSpaceFolder(root, {id: 'photos', name: 'Photos'}) : '', layout: 'collection', naming: 'title', skipExisting: false, type: 'folder', color: 'teal', icon: 'folder', pinned: true}
    const result = await libraryAct<{settings?: {library?: LibrarySettings}}>('spaceSave', undefined, {spaceDef: def})
    const made = result.ok ? result.value?.settings?.library?.spaces.find((space) => space.name === 'Photos' && space.type === 'folder') : undefined
    if (made) await updateSettings({library: {routes: {...library.routes, photo: made.id}}})
  }
  return (
    <Group id="routes" cards title="Where downloads go" description="Used when you don’t pick a space. The Save to button next to Download can always change it for one download.">
      <SettingCard
        icon="music"
        title="Music goes to"
        description="Songs and audio, and anything from YouTube Music, Spotify, Apple Music or Deezer, whatever format you choose."
        control={<Select label="Space for music" value={library.routes.music} disabled={disabled} onChange={(music) => save({routes: {...library.routes, music}})} options={options} />}
      />
      <SettingCard
        icon="video"
        title="Videos go to"
        description="Videos from any site. Automatic uses your Videos space."
        control={<Select label="Space for videos" value={library.routes.video ?? ''} disabled={disabled} onChange={(video) => save({routes: {...library.routes, video}})} options={optional} />}
      />
      <SettingCard
        icon="image"
        title="Photos go to"
        description="Photo posts and galleries. Automatic uses the space for everything else."
        control={
          <>
            {!library.routes.photo && !hasPhotos && (
              <Button disabled={disabled} onClick={() => void makePhotos()}>
                Make a Photos space
              </Button>
            )}
            <Select label="Space for photos" value={library.routes.photo ?? ''} disabled={disabled} onChange={(photo) => save({routes: {...library.routes, photo}})} options={optional} />
          </>
        }
      />
      <SettingCard
        icon="folder"
        title="Everything else goes to"
        description="Anything that is not music, a video or a photo."
        control={<Select label="Space for everything else" value={library.routes.other} disabled={disabled} onChange={(other) => save({routes: {...library.routes, other}})} options={options} />}
      />
    </Group>
  )
}
