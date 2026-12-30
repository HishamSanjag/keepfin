import {useState, type FormEvent} from 'react'
import {getLook, setLook} from '../../appearance'
import {getCardPrefs, setCardPrefs} from '../../media/cardStore'
import {setAllPages, useAllPages} from '../../media/pageStore'
import type {CardPrefs} from '../../../shared/core/layout'
import {readLookCode, writeLookCode} from '../../../shared/core/pages'
import type {ThemePrefs} from '../../../shared/core/theme'
import {toast} from '../../toasts'
import {Button} from '../../ui/controls'

export function LookCode({phone}: {phone: boolean}) {
  const pages = useAllPages(phone)
  const [code, setCode] = useState('')
  const [unreadable, setUnreadable] = useState(false)

  async function copy() {
    try {
      await navigator.clipboard.writeText(writeLookCode(phone, getLook(), getCardPrefs(), pages))
      toast({key: 'look-code', tone: 'success', message: 'Look code copied'})
    } catch {
      toast({key: 'look-code', tone: 'error', message: 'The look code could not be copied'})
    }
  }

  function use(event: FormEvent) {
    event.preventDefault()
    const read = readLookCode(code.trim(), phone)
    if (!read) return setUnreadable(true)
    const before = {look: getLook(), cards: getCardPrefs(), pages}
    setLook((read.theme ?? {}) as Partial<ThemePrefs>)
    setCardPrefs((read.cards ?? {}) as Partial<CardPrefs>)
    setAllPages(read.pages, phone)
    setCode('')
    toast({
      key: 'look-code',
      tone: 'success',
      message: 'Look applied',
      action: {
        label: 'Undo',
        run: () => {
          setLook(before.look)
          setCardPrefs(before.cards)
          setAllPages(before.pages, phone)
        },
      },
    })
  }

  return (
    <section className="settings-group" aria-label="Share your look" id="setting-look-code">
      <header>
        <h3>Share your look</h3>
        <p>One line of text holds your theme, cards and pages. Your own playlists and spaces are not part of it.</p>
      </header>
      <div className="look-code">
        <Button icon="copy" onClick={() => void copy()}>
          Copy look code
        </Button>
        <form onSubmit={use}>
          <input
            type="text"
            aria-label="Paste a look code"
            placeholder="Paste a look code"
            autoComplete="off"
            spellCheck={false}
            aria-invalid={unreadable || undefined}
            value={code}
            onChange={(event) => {
              setCode(event.target.value)
              setUnreadable(false)
            }}
          />
          <Button type="submit" disabled={!code.trim()}>
            Use it
          </Button>
        </form>
        {unreadable && (
          <p className="look-code-note" role="status">
            This is not a look code Keepfin can read. Check that all of it was copied.
          </p>
        )}
      </div>
    </section>
  )
}
