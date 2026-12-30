// "View": how a page lists its items. The same menu on every list: shape, size, order, columns and the top of the page. Sorting always
// works; the rest waits until the page is unlocked, so a finished page never changes by accident.
import {moveColumn, pageChoices, toggleColumn, type HeaderStyle, type SortKey} from '../../shared/core/pages'
import {Button, IconButton, Segmented, Select} from '../ui/controls'
import {Icon} from '../ui/Icon'
import {Popover} from '../ui/Popover'
import {SizeChoice, StyleChoice} from './choices'
import type {PageHandle} from './pageStore'

function Columns({page}: {page: PageHandle}) {
  const {columns} = pageChoices(page.page, page.phone)
  const {list, state} = page
  const shown = list.columns
  const known = new Map(columns.map((column) => [column.id, column.label]))
  // the ones that show come first, in their order
  const ordered = [...shown, ...columns.map((column) => column.id).filter((id) => !shown.includes(id))]
  return (
    <ul className="column-list" aria-label="Columns">
      {ordered.map((id) => {
        const at = shown.indexOf(id)
        const label = known.get(id)!
        return (
          <li key={id}>
            <label>
              <input type="checkbox" checked={at >= 0} disabled={state.locked} onChange={() => page.edit((now) => toggleColumn(now, page.phone, id))} />
              <span>{label}</span>
            </label>
            {at >= 0 && (
              <>
                <IconButton icon="chevronUp" size="sm" label={`Move ${label} left`} disabled={state.locked || at === 0} onClick={() => page.edit((now) => moveColumn(now, page.phone, id, -1))} />
                <IconButton icon="chevronDown" size="sm" label={`Move ${label} right`} disabled={state.locked || at === shown.length - 1} onClick={() => page.edit((now) => moveColumn(now, page.phone, id, 1))} />
              </>
            )}
          </li>
        )
      })}
    </ul>
  )
}

/** Locked or not, in words and a picture, and the button that changes it. */
export function LockRow({page}: {page: PageHandle}) {
  const {locked} = page.state
  return (
    <div className="lock-row">
      <Icon name={locked ? 'lock' : 'lockOpen'} size={16} />
      <span className="lock-words">{locked ? 'Locked, so nothing changes by accident' : 'Unlocked'}</span>
      <Button size="sm" variant={locked ? 'secondary' : 'primary'} onClick={() => page.setLocked(!locked)}>
        {locked ? 'Unlock' : 'Lock'}
      </Button>
    </div>
  )
}

/** Everything the menu holds; the phone layout shows it in a sheet. */
export function ViewOptions({page}: {page: PageHandle}) {
  const {styles, sorts, columns, headers} = pageChoices(page.page, page.phone)
  const {list, state} = page
  const {locked} = state
  return (
    <>
      <LockRow page={page} />
      {sorts.length > 1 && (
        <div className="option-row">
          <span>Sort by</span>
          <Select<SortKey> label="Sort" value={list.sort} onChange={(sort) => page.setSort({sort, reverse: false})} options={sorts.map(({id, label}) => ({value: id, label}))} />
          <IconButton icon="sort" size="sm" label="Reverse the order" aria-pressed={list.reverse} className={list.reverse ? 'on' : ''} onClick={() => page.setSort({reverse: !list.reverse})} />
        </div>
      )}
      <fieldset disabled={locked}>
        {styles.length > 1 && <StyleChoice label="Show as" value={list.style} choices={styles} disabled={locked} onChange={(style) => page.setList({style})} />}
        <div className="option-row">
          <span>Size</span>
          <SizeChoice label="Size" value={list.size} disabled={locked} onChange={(size) => page.setList({size})} />
        </div>
        {headers.length > 1 && (
          <div className="option-row">
            <span>Top of the page</span>
            <Segmented<HeaderStyle> label="Top of the page" size="sm" value={list.header} disabled={locked} onChange={(header) => page.setList({header})} options={headers.map(({id, label}) => ({value: id, label: id === 'side' ? 'Side' : label, title: label}))} />
          </div>
        )}
        {list.style === 'table' && columns.length > 0 && (
          <div className="option-block">
            <span>Columns</span>
            <Columns page={page} />
          </div>
        )}
        <Button size="sm" variant="ghost" disabled={locked || page.isDefault} onClick={page.reset}>
          Reset this page
        </Button>
      </fieldset>
    </>
  )
}

export const ViewMenu = ({page, name}: {page: PageHandle; name: string}) => (
  <Popover
    label={`View of ${name}`}
    width={304}
    triggerClassName="btn btn-secondary btn-sm view-trigger"
    trigger={
      <>
        <Icon name="settings" size={15} />
        <span>View</span>
      </>
    }
  >
    <ViewOptions page={page} />
  </Popover>
)
