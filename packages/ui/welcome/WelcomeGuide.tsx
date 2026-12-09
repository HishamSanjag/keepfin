// The owner's first start on the server's web page: two start pages (what the server does, where files go) in the look of
// the Windows start pages. What there is to do next is the Get started card on Home (GetStarted.tsx).
import {useEffect, useState} from 'react'
import '../styles/welcome.css'
import {formatBytes} from '../format'
import {navigate} from '../nav'
import {api, useMe, type ServerStorage} from '../server'
import {StepHeading} from '../setup/FolderStep'
import {Button, InlineAlert} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {showGetStarted} from './GetStarted'
import {closeWelcome, SERVER_GUIDE, useWelcome} from './welcomeState'

/** The server in the middle, the places people use it from around it. Decorative. */
function HubArt() {
  const around = [
    {x: 14, y: 8, icon: 'computer', name: 'PC'},
    {x: 206, y: 8, icon: 'devices', name: 'Phone'},
    {x: 14, y: 128, icon: 'globe', name: 'Browser'},
    {x: 206, y: 128, icon: 'people', name: 'Family'},
  ]
  return (
    <div className="hub-art" aria-hidden="true">
      <svg viewBox="0 0 280 180" className="hub-wires">
        <path d="M58 40 L112 78M222 40 L168 78M58 140 L112 104M222 140 L168 104" />
      </svg>
      <span className="hub-server" style={{left: 104, top: 62}}>
        <Icon name="server" size={22} />
        Keepfin Server
      </span>
      {around.map((place) => (
        <span key={place.name} className="hub-node" style={{left: place.x, top: place.y}}>
          <Icon name={place.icon} size={18} />
          {place.name}
        </span>
      ))}
    </div>
  )
}

/** The media folder as it is on the server, with where each kind of download goes. Decorative. */
function FilesArt({where}: {where?: string}) {
  const kinds = [
    {name: 'Music', icon: 'music'},
    {name: 'Videos', icon: 'video'},
    {name: 'Photos', icon: 'image'},
    {name: 'Downloads', icon: 'download'},
  ]
  return (
    <div className="files-art" aria-hidden="true">
      <span className="files-root">
        <Icon name="folder" size={18} />
        <span className="files-path">{where?.split(/[\\/]/).filter(Boolean).pop() || 'media'}</span>
      </span>
      {kinds.map((kind) => (
        <span key={kind.name} className="files-row">
          <Icon name={kind.icon} size={16} />
          {kind.name}
        </span>
      ))}
    </div>
  )
}

function useStorage(active: boolean) {
  const [storage, setStorage] = useState<ServerStorage>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!active) return
    api
      .serverStorage()
      .then(setStorage)
      .catch((failure) => setError(failure instanceof Error ? failure.message : String(failure)))
  }, [active])
  return {storage, error}
}

const space = (storage: ServerStorage) =>
  storage.freeBytes === undefined ? '' : ` · ${formatBytes(storage.freeBytes)} free${storage.totalBytes ? ` of ${formatBytes(storage.totalBytes)}` : ''}`

export function WelcomeGuide() {
  const open = useWelcome()
  const me = useMe()
  const [page, setPage] = useState(0)
  const shown = open && me?.role === 'owner'
  const {storage, error} = useStorage(shown)
  if (!shown) return null
  const finish = () => {
    closeWelcome()
    setPage(0)
    showGetStarted()
    navigate('Home')
  }
  const dots = (
    <span className="start-dots" role="img" aria-label={`Page ${page + 1} of 2`}>
      <i className={page === 0 ? 'on' : undefined} />
      <i className={page === 1 ? 'on' : undefined} />
    </span>
  )
  return (
    <div className="server-welcome" role="dialog" aria-modal="true" aria-label="Welcome to Keepfin Server">
      <main className="start">
        <section className="start-art">{page === 0 ? <HubArt /> : <FilesArt where={storage?.media.where} />}</section>
        <div className="start-main" key={page}>
          {page === 0 ? <WelcomePage /> : <FilesPage storage={storage} error={error} />}
          {dots}
          <div className="setup-actions">
            {page === 0 ? (
              <Button variant="ghost" className="start-skip" onClick={finish}>
                Skip
              </Button>
            ) : (
              <Button onClick={() => setPage(0)}>Back</Button>
            )}
            <Button variant="primary" autoFocus onClick={() => (page === 0 ? setPage(1) : finish())}>
              {page === 0 ? 'Next' : 'Start using Keepfin'}
            </Button>
          </div>
        </div>
      </main>
    </div>
  )
}

function WelcomePage() {
  const features = [
    {icon: 'download', title: 'Paste a link.', body: 'The server downloads it, even while your PC is off.'},
    {icon: 'play', title: 'Play it anywhere.', body: 'In this browser, or in the Keepfin app on a phone or PC.'},
    {icon: 'people', title: 'Everyone gets their own library.', body: 'People you add sign in as themselves and share what they choose.'},
  ]
  return (
    <section className="setup-step">
      <p className="start-eyebrow">Welcome</p>
      <StepHeading hint="It is the Keepfin you know, running on a computer that is always on, for everyone at home.">Your Keepfin Server is ready</StepHeading>
      <ul className="start-features">
        {features.map((feature) => (
          <li key={feature.title}>
            <span className="start-icon">
              <Icon name={feature.icon} size={18} />
            </span>
            <span>
              <strong>{feature.title}</strong> {feature.body}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}

function FilesPage({storage, error}: {storage?: ServerStorage; error: string}) {
  const unsaved = storage ? [storage.media, storage.config].filter((folder) => !folder.saved) : []
  return (
    <section className="setup-step">
      <p className="start-eyebrow">Where things are kept</p>
      <StepHeading hint="Songs go to Music, videos to Videos and pictures to Photos, all inside one folder on the server. Open it there like any other folder, and back it up the same way.">
        Everything goes into one folder
      </StepHeading>
      {error && <InlineAlert>{error}</InlineAlert>}
      {!storage && !error && <p className="muted">Looking at the server…</p>}
      {storage && (
        <div className="welcome-place">
          <span className="welcome-place-path">{storage.media.where}</span>
          {unsaved.length === 0 ? (
            <span className="welcome-chip good">
              <Icon name="check" size={14} />
              Saved on the server{space(storage)}
            </span>
          ) : (
            <InlineAlert tone="warning" title="Not saved on the server yet">
              Your files would be lost when Keepfin is updated. Ask whoever installed it to give Keepfin a folder on the server, or{' '}
              <a href={SERVER_GUIDE} target="_blank" rel="noopener noreferrer">
                read how
              </a>
              .
            </InlineAlert>
          )}
        </div>
      )}
    </section>
  )
}
