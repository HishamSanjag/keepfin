import {useRef} from 'react'
import {chooseLook, setAllPages, useAllPages, useLookNow} from '../../media/pageStore'
import {looks, type LookId, type PageState} from '../../../shared/core/pages'
import {toast} from '../../toasts'
import {Icon} from '../../ui/Icon'
import {RadioSet} from './RadioSet'

/** How many blocks each miniature draws; appearance.css gives them the shape of that look. */
const blocks: Record<LookId, number> = {standard: 7, music: 6, video: 4, compact: 11}

const Miniature = ({look}: {look: LookId}) => (
  <span className="mini" aria-hidden="true">
    <span className="mini-side">
      <i />
      <i />
      <i />
    </span>
    <span className={`mini-page mini-${look}`}>
      {Array.from({length: blocks[look]}, (_, index) => (
        <i key={index} />
      ))}
    </span>
    <span className="mini-player" />
  </span>
)

export function LookPicker({phone}: {phone: boolean}) {
  const pages = useAllPages(phone)
  const current = useLookNow(phone)
  // The pages from before the first of several choices, so Undo goes all the way back.
  const before = useRef<PageState[] | null>(null)

  function choose(look: LookId) {
    if (look === current) return
    const kept = before.current ?? pages
    chooseLook(look, phone)
    toast({
      key: 'look',
      tone: 'success',
      message: `Look: ${looks.find((item) => item.id === look)!.label}`,
      action: {
        label: 'Undo',
        run: () => {
          before.current = null
          setAllPages(kept, phone)
        },
      },
      onGone: () => {
        before.current = null
      },
    })
    before.current = kept
  }

  return (
    <section className="settings-group" aria-label="Look" id="setting-look">
      <header>
        <h3>Look</h3>
        <p>
          Arranges the pages of the whole app. Your theme stays. <span className="look-own">{current ? '' : 'Your own arrangement'}</span>
        </p>
      </header>
      <RadioSet<LookId>
        label="Look"
        className="look-tiles"
        value={current ?? ''}
        onChoose={choose}
        items={looks.map((look) => ({
          id: look.id,
          name: `${look.label}: ${look.summary}`,
          className: 'look-tile',
          content: (
            <>
              <Miniature look={look.id} />
              <span className="look-name">
                <strong>{look.label}</strong>
                {look.id === current && <Icon name="check" size={15} />}
              </span>
              <span className="look-summary">{look.summary}</span>
            </>
          ),
        }))}
      />
    </section>
  )
}
