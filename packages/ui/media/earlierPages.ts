// What people chose before every page had one saved text of its own: the sections of Home and Library, and the view and order of each
// list. Read once per page, until the page is changed and saves its own text.
import type {PageId} from '../../shared/core/pages'
import {readPreference} from '../prefs'

const LAYOUTS: Partial<Record<PageId, string>> = {home: 'keepfin-layout-home', library: 'keepfin-layout-library'}
/** The list each page used to share its choices with, when it is not named like the page. */
const LISTS: Partial<Record<PageId, string>> = {songs: 'music', albums: 'albums', artists: 'artists', playlists: 'playlists'}

const word = (key: string) => readPreference<unknown>(key, undefined, (value) => typeof value === 'string') as string | undefined

export function earlierChoices(page: PageId, scope?: string): unknown {
  const layout = LAYOUTS[page]
  if (layout) return readPreference<unknown>(layout, undefined)
  if (page === 'downloads') {
    const sort = word('keepfin-library-sort')
    const view = word('keepfin-library-view')
    if (!sort && !view) return undefined
    const order = {newest: 'added', oldest: 'added', largest: 'size', title: 'title'}[sort ?? 'newest']
    return {page, locked: true, list: {style: view ?? 'list', sort: order, reverse: sort === 'oldest'}}
  }
  const list = scope ?? LISTS[page]
  if (!list) return undefined
  // a space of songs showed its songs as a list whatever its view was
  const view = page === 'songs' ? undefined : (word(`keepfin-lib-view:${list}`) ?? (list === 'playlists' ? word('keepfin-lib-view:collections') : undefined))
  const sort = word(`keepfin-lib-sort:${list}`)
  // rows were compact unless a list was set to Comfortable; albums, artists and playlists shared one choice
  const roomy = word(`keepfin-lib-density:${scope ?? (page === 'songs' ? 'music' : 'playlists')}`) === 'comfortable'
  if (!view && !sort && !roomy) return undefined
  return {page, locked: true, list: {...(view && {style: view}), ...(sort && {sort}), ...(roomy && {size: 'l'})}}
}
