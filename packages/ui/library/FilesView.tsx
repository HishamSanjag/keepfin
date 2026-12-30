// The files of a video or mixed space: folder tiles first, then the items through the one list; Continue watching on top at the root.
import {useEffect, useMemo, useState} from 'react'
import type {LibraryItem, Space} from '../../shared/library'
import {ItemSection} from '../media/ItemSection'
import type {PageHandle} from '../media/pageStore'
import {useCardSizes} from '../media/useCardSizes'
import {Button} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {folderSub, OpenCard, sectionCell} from './cells'
import {useTileSelection} from './controller'
import {NoMatches} from './Empty'
import {ItemList} from './ItemList'
import {continueWatching, folderLevel} from './model'
import {SelectionBar} from './Toolbar'

/** A folder can hold thousands of others; the rest waits for a click. */
const FOLDERS_FIRST = 60

export type KindFilter = 'all' | 'video' | 'audio' | 'image'

export function FilesView({
  space,
  items,
  path,
  onPath,
  page,
  kind,
  query,
  onClearQuery,
  selecting,
  onSelectingChange,
}: {
  space: Space
  /** Search-filtered items of this space. */
  items: LibraryItem[]
  path: string
  onPath: (path: string) => void
  page: PageHandle
  kind: KindFilter
  query: string
  onClearQuery: () => void
  selecting: boolean
  onSelectingChange: (on: boolean) => void
}) {
  const cardSizes = useCardSizes()
  const [allFolders, setAllFolders] = useState(false)
  useEffect(() => setAllFolders(false), [path])
  const flat = !!query.trim() || kind !== 'all'
  const filtered = useMemo(() => (kind === 'all' ? items : items.filter((item) => item.kind === kind)), [items, kind])
  const level = useMemo(() => (flat ? {folders: [], loose: filtered} : folderLevel(filtered, path)), [filtered, flat, path])
  const resume = useMemo(() => (flat || path ? [] : continueWatching(items).slice(0, 12)), [items, flat, path])
  // a folder tile stands for everything inside it, however deep
  const picked = useTileSelection(
    useMemo(() => level.folders.map((folder) => ({key: folder.path, items: filtered.filter((item) => item.folder === folder.path || item.folder.startsWith(`${folder.path}/`))})), [level.folders, filtered]),
    {selecting, onSelectingChange},
  )
  const crumbs = path ? path.split('/') : []
  const header = (
    <div ref={cardSizes} className="files-top">
      {crumbs.length > 0 && (
        <nav className="crumbs" aria-label="Folder path">
          <button type="button" className="link-btn" onClick={() => onPath('')}>
            {space.name}
          </button>
          {crumbs.map((name, index) => (
            <span key={index} className="crumb">
              <Icon name="chevron" size={13} />
              {index === crumbs.length - 1 ? (
                <strong aria-current="page">{name}</strong>
              ) : (
                <button type="button" className="link-btn" onClick={() => onPath(crumbs.slice(0, index + 1).join('/'))}>
                  {name}
                </button>
              )}
            </span>
          ))}
        </nav>
      )}
      {resume.length > 0 && <ItemSection id="continue" title="Continue watching" kind="video" items={resume} resume />}
      {level.folders.length > 0 && (
        <section className="media-section" aria-label="Folders">
          <h3 className="shelf-title">Folders</h3>
          <div className="section-body section-tiles folder-tiles" role="list" aria-label="Folders">
            {level.folders.slice(0, allFolders ? undefined : FOLDERS_FIRST).map((folder, index) => (
              <div key={folder.path} role="listitem" className="section-item">
                <OpenCard state={sectionCell(index)} kind="tile" title={folder.name} sub={folderSub(folder)} art={folder.art} icon="folder" onOpen={() => onPath(folder.path)} label={`Folder ${folder.name}, ${folderSub(folder)}`} select={picked.forTile(folder.path)} />
              </div>
            ))}
          </div>
          {!allFolders && level.folders.length > FOLDERS_FIRST && (
            <Button size="sm" variant="ghost" onClick={() => setAllFolders(true)}>
              Show all {level.folders.length.toLocaleString()} folders
            </Button>
          )}
        </section>
      )}
    </div>
  )
  if (!level.loose.length)
    return (
      <div className="lib-scroll-pane">
        {header}
        <SelectionBar
          selection={{selecting, selected: new Set(picked.ids), setSelecting: onSelectingChange, clear: picked.clear, selectAll: picked.selectAll, toggle: () => {}}}
          total={picked.total}
          tiles={{noun: 'folder', count: picked.count, total: picked.total, ids: picked.ids, selectAll: picked.selectAll, clear: picked.clear}}
        />
        {query ? <NoMatches query={query} onClear={onClearQuery} /> : !level.folders.length && <p className="muted pane-note">This folder is empty.</p>}
      </div>
    )
  return <ItemList page={page} items={level.loose} label={`${space.name} items`} header={header} selecting={selecting} onSelectingChange={onSelectingChange} also={level.folders.length ? picked : undefined} />
}
