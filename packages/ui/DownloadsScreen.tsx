import {useEffect, useRef, useState} from 'react'
import {native} from './bridge'
import {useCan} from './server'
import {CaptureBar} from './capture/CaptureBar'
import {useCapture} from './capture/useCapture'
import {QueueList, type DownloadFilter} from './queue/QueueList'
import {History, historyCount, type HistoryDevices} from './queue/History'
import {usePreference} from './prefs'
import {useServerRecords} from './queue/ServerHistory'
import type {HistoryRow} from '../shared/devices'
import {useAggregate, useIndex} from './store'
import {useStoredChoice} from './library/controller'
import {PageHeader} from './shell/PageHeader'
import {PageToolbar} from './shell/PageToolbar'
import {EngineNotice} from './shell/EngineNotice'
import {UpdateBanner} from './shell/UpdateBanner'
import {Preview} from './preview/Preview'
import {InlineAlert, Segmented} from './ui/controls'

const filters = ['all', 'active', 'finished', 'failed'] as const
const NO_RECORDS: HistoryRow[] = []

/** The Downloads toolbar: what to show. Only once there is something to filter; Finished and Failed count what their lists show. */
function Filters({value, onChange, records, any}: {value: DownloadFilter; onChange: (value: DownloadFilter) => void; records: HistoryRow[]; any: boolean}) {
  const {active} = useAggregate()
  const index = useIndex()
  const failed = historyCount(index, records, 'failed')
  const finished = historyCount(index, records, 'finished')
  if (!index.length && !any) return null
  return (
    <PageToolbar
      label="Downloads toolbar"
      left={
        <Segmented<DownloadFilter>
          chips
          label="Show downloads"
          value={value}
          onChange={onChange}
          options={[
            {value: 'all', label: 'All'},
            {value: 'active', label: <>Active{active > 0 && <span className="chip-count tabular">{active}</span>}</>},
            {value: 'finished', label: <>Finished{finished > 0 && <span className="chip-count tabular">{finished}</span>}</>},
            {value: 'failed', label: <>Failed{failed > 0 && <span className="chip-count tabular">{failed}</span>}</>},
          ]}
        />
      }
    />
  )
}

export function DownloadsScreen({hidden}: {hidden: boolean}) {
  const [filter, setFilter] = useStoredChoice<DownloadFilter>('keepfin-downloads-filter', 'all', filters)
  useEffect(() => {
    const show = (event: Event) => setFilter((event as CustomEvent<DownloadFilter>).detail)
    window.addEventListener('keepfin-downloads-filter', show)
    return () => window.removeEventListener('keepfin-downloads-filter', show)
  }, [setFilter])
  const all = useServerRecords()
  // All devices, or this PC only: the counts and the list follow the same choice
  const [devices, setDevices] = usePreference<HistoryDevices>('keepfin-history-devices', 'all', (v) => v === 'all' || v === 'here')
  const server = devices === 'all' ? all : {...all, records: NO_RECORDS}
  const c = useCapture()
  const mayDownload = useCan('download')
  // The preview opens when a link is added. Close and Esc only put it away (the link stays in the field and the review is kept);
  // Clear in the field discards it.
  const [shown, setShown] = useState(false)
  const had = useRef(false)
  useEffect(() => {
    if (c.entries.length && !had.current) setShown(true)
    if (!c.entries.length) setShown(false)
    had.current = c.entries.length > 0
  }, [c.entries.length])
  return (
    <div className="screen downloads" hidden={hidden}>
      <PageHeader title="Downloads" />
      <UpdateBanner />
      {mayDownload ? (
        <CaptureBar capture={c} review={{open: () => setShown(true)}} />
      ) : (
        <InlineAlert tone="info">You can watch and listen here, but you don’t have permission to download. Ask the owner if you need it.</InlineAlert>
      )}
      {!native && (
        <InlineAlert tone="info" title="Browser preview">
          The download engine runs only in the Keepfin desktop app, so links are not inspected or saved here.
        </InlineAlert>
      )}
      <EngineNotice />
      <Filters value={filter} onChange={setFilter} records={server.records} any={all.records.length > 0} />
      <div className="downloads-list">
        {filter === 'finished' || filter === 'failed' ? <History only={filter} server={server} devices={all.records.length ? {value: devices, onChange: setDevices} : undefined} /> : <QueueList filter={filter} onFilter={setFilter} />}
      </div>
      <Preview capture={c} open={shown && !hidden} onClose={() => setShown(false)} />
    </div>
  )
}
