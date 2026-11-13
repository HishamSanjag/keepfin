// Settings › About on Keepfin Server: the server's version and how to update it (the server updates by a new container image, never from the page).
import {useEffect, useState} from 'react'
import '../../styles/server.css'
import {Logo} from '../../ui/Icon'
import {api} from '../../server'
import {toast} from '../../toasts'
import {Button} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'

export const updateCommand = 'docker compose pull && docker compose up -d'

export function ServerAbout() {
  const [version, setVersion] = useState('')
  useEffect(() => {
    void api.hello().then((hello) => setVersion(hello.version ?? '')).catch(() => {})
  }, [])
  async function copy() {
    try {
      await navigator.clipboard.writeText(updateCommand)
      toast({tone: 'success', message: 'Copied.'})
    } catch {
      toast({tone: 'info', message: 'Select the command and copy it.'})
    }
  }
  return (
    <>
      <div className="about-card" id="setting-about">
        <Logo size={96} />
        <div>
          <h3>Keepfin Server</h3>
          <p className="muted tabular">{version ? `Version ${version}` : 'Reading version…'}</p>
          <p className="muted small">Save the media you choose, on your own server, and open it from any browser.</p>
        </div>
      </div>
      <Group id="updates" title="Updates" description="Keepfin Server updates by pulling a new container image.">
        <p className="muted">Keepfin Server {version}. To update, pull the new image and restart the container:</p>
        <div className="copy-line">
          <code>{updateCommand}</code>
          <Button size="sm" icon="copy" onClick={() => void copy()}>
            Copy
          </Button>
        </div>
      </Group>
    </>
  )
}
