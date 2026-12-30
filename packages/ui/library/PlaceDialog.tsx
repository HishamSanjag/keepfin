import {words} from '../platformWords'
import {useEffect, useState} from 'react'
import type {WhereItemView} from '../../shared/where'
import {messageOf, native} from '../bridge'
import {Button, InlineAlert, Spinner} from '../ui/controls'
import {Dialog} from '../ui/Dialog'
import {getWhereItem} from '../settings/where/whereApi'
import {closeDialog} from './dialogState'
import {getLibItem} from './libStore'

/** Where is it?: every place that holds this item, this PC and your server included, each marked when it cannot be reached now. */
export function WhereItemDialog({id}: {id: string}) {
  const item = getLibItem(id)
  const [view, setView] = useState<WhereItemView>()
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (!native) return
    let live = true
    getWhereItem(id)
      .then((next) => live && setView(next))
      .catch((caught) => live && setProblem(messageOf(caught)))
    return () => {
      live = false
    }
  }, [id])
  const places = view?.places ?? []
  return (
    <Dialog title="Where is it?" labelledBy="where-item-title" onClose={closeDialog} footer={<Button onClick={closeDialog}>Close</Button>}>
      {item && <p className="muted">{item.title}</p>}
      {problem && <InlineAlert>{problem}</InlineAlert>}
      {!view && !problem && <Spinner />}
      {view && places.length === 0 && <p>No place holds this file yet.</p>}
      {places.length > 0 && (
        <ul className="where-item-places" aria-label="Places that hold this file">
          {places.map((place) => (
            <li key={`${place.server ? 'server' : place.deviceId ?? place.name}`}>
              <strong>{place.thisDevice ? words.ThisPc : place.name}</strong>
              {place.offline && <span className="muted small"> · not reachable now</span>}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}
