import {useLibrarySettings} from '../library/libStore'
import {closeDialog} from '../library/dialogState'
import {Button} from '../ui/controls'
import {Dialog} from '../ui/Dialog'
import {pickAndUpload} from './store'

/** "Add files" on a server: pick files or a folder on this device; they are sent to the server in the background. */
export function UploadDialog({space}: {space: string}) {
  const target = useLibrarySettings()?.spaces.find((entry) => entry.id === space)
  const go = (kind: 'files' | 'folder') => {
    closeDialog()
    pickAndUpload(space, kind)
  }
  return (
    <Dialog
      title={`Add files to ${target?.name || 'this space'}`}
      labelledBy="import-title"
      onClose={closeDialog}
      footer={
        <>
          <Button variant="ghost" onClick={closeDialog}>
            Cancel
          </Button>
          <Button icon="folderPlus" onClick={() => go('folder')}>
            Choose a folder…
          </Button>
          <Button variant="primary" icon="folder" onClick={() => go('files')}>
            Choose files…
          </Button>
        </>
      }
    >
      <p className="muted">The files are sent to the server from this device. You can keep using Keepfin while they upload.</p>
    </Dialog>
  )
}
