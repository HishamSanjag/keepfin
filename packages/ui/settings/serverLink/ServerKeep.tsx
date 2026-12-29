import {words} from '../../platformWords'
import {useEffect, useState} from 'react'
import type {AlwaysKind, KeptName, ServerKeepState} from '../../../shared/serverMode'
import {messageOf} from '../../bridge'
import {formatBytes} from '../../format'
import {setAlwaysOnThisPc, setServerKeep} from '../../serverLink'
import {updateSettings, useMeta} from '../../store'
import {Button, InlineAlert, SwitchRow} from '../../ui/controls'
import {Group} from '../../ui/SettingCard'
import {keepWords} from './serverWords'

const GB = 1024 ** 3
/** Whole numbers stay whole: 20 GB, but 8.4 GB. */
const size = (bytes: number) => (bytes >= GB ? `${(bytes / GB).toFixed(1).replace(/\.0$/, '')} GB` : formatBytes(bytes) || '0 GB')

/** Settings › Server › On this PC (option C): what this PC keeps of the server's files, the choices that never make room, and where downloads run. */
export function ServerKeep({keep}: {keep: ServerKeepState | undefined}) {
  const {settings} = useMeta()
  const [error, setError] = useState('')
  const [gb, setGb] = useState('')
  useEffect(() => setGb(keep && keep.capBytes ? String(Math.max(1, Math.round(keep.capBytes / GB))) : ''), [keep?.capBytes])

  async function run(work: () => Promise<unknown>) {
    setError('')
    try {
      await work()
    } catch (caught) {
      setError(messageOf(caught))
    }
  }
  const commitSize = () => {
    const value = Number(gb)
    if (Number.isFinite(value) && value >= 1 && keep && Math.round(keep.capBytes / GB) !== value) void run(() => setServerKeep({mode: 'auto', capBytes: Math.round(value * GB)}))
  }
  const always: [AlwaysKind, string, KeptName[]][] = keep
    ? [
        ['space', 'Space', keep.always.spaces],
        ['playlist', 'Playlist', keep.always.playlists],
        ['item', 'Item', keep.always.items],
      ]
    : []
  const rows = always.flatMap(([kind, label, list]) => list.map((entry) => ({kind, label, ...entry})))

  return (
    <Group id="server-keep" title={`On ${words.thisPc}`} description={`Choose how much of your library's files ${words.thisPc} keeps. The list always comes down in full.`}>
      {error && <InlineAlert>{error}</InlineAlert>}
      {keep && (
        <>
          <div className="server-keep-modes" role="radiogroup" aria-label={`Files kept on ${words.thisPc}`}>
            <label>
              <input type="radio" name="server-keep" checked={keep.mode === 'everything'} onChange={() => void run(() => setServerKeep({mode: 'everything'}))} /> Keep everything
            </label>
            <label>
              <input type="radio" name="server-keep" checked={keep.mode === 'auto'} onChange={() => void run(() => setServerKeep({mode: 'auto', capBytes: keep.capBytes || undefined}))} /> Automatic
            </label>
          </div>
          <p className="muted small">{keepWords(keep)}</p>
          {keep.mode === 'auto' && (
            <>
              <div className="server-keep-size">
                <label htmlFor="srv-keep-gb">Use up to</label>
                <input id="srv-keep-gb" className="input" type="number" min={1} step={1} inputMode="numeric" value={gb} onChange={(event) => setGb(event.target.value)} onBlur={commitSize} onKeyDown={(event) => event.key === 'Enter' && commitSize()} />
                <span>GB</span>
              </div>
              <div className="server-keep-bar" role="progressbar" aria-label={`Space used on ${words.thisPc}`} aria-valuemin={0} aria-valuemax={keep.capBytes} aria-valuenow={Math.min(keep.usedBytes, keep.capBytes)}>
                <span style={{width: `${keep.capBytes ? Math.min(100, (keep.usedBytes / keep.capBytes) * 100) : 0}%`}} />
              </div>
              <p className="small">
                {size(keep.usedBytes)} of {size(keep.capBytes)}
              </p>
            </>
          )}
          <h4 className="server-keep-head">Keep on {words.thisPc}</h4>
          {rows.length === 0 ? (
            <p className="muted small">Nothing yet. Mark a space or a playlist to keep it here whatever the size.</p>
          ) : (
            <ul className="server-addresses" aria-label={`Keep on ${words.thisPc}`}>
              {rows.map((row) => (
                <li key={`${row.kind}:${row.id}`}>
                  <span>
                    <strong>{row.name || row.label}</strong> <span className="muted small">{row.label}</span>
                  </span>
                  <Button variant="ghost" aria-label={`Remove ${row.name || row.label} from Keep on ${words.thisPc}`} onClick={() => void run(() => setAlwaysOnThisPc(row.kind, row.id, false))}>
                    Remove
                  </Button>
                </li>
              ))}
            </ul>
          )}
          {keep.alwaysBytes > 0 && <p className="muted small">Kept on {words.thisPc}: {size(keep.alwaysBytes)}. These never make room.</p>}
        </>
      )}
      <SwitchRow
        title={`Download on ${words.thisPc} even when the server is reachable`}
        description={`Off: downloads run on the server and come here. On: ${words.thisPc} downloads itself.`}
        checked={settings.downloadHereWithServer === true}
        onChange={(downloadHereWithServer) => void updateSettings({downloadHereWithServer})}
      />
    </Group>
  )
}
