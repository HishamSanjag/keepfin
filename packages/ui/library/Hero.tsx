// The top of an album, artist, playlist or collection: cover, kind, name, facts and the actions. The page's View picks its shape; the wash
// behind it takes only the hue of the cover, so every word on it stays readable (the shared core's rule).
import {createContext, useContext, useLayoutEffect, type ReactNode} from 'react'
import type {HeaderStyle} from '../../shared/core/pages'
import {useAppearance, washFor} from '../appearance'
import {PageHeader, type Crumb} from '../shell/PageHeader'
import {Icon} from '../ui/Icon'
import {Mosaic} from './Art'
import {useArtColor} from './artColor'

/** The list below a hero provides its Play / Shuffle / more actions here, so they sit under the title instead of in a row of their own. */
export const HeroActions = createContext<ReactNode>(null)
export const HeroShape = createContext<HeaderStyle>('banner')
/** The page that shows a detail (a space, the Library) provides the way back: "Music › Albums". */
export const HeroTrail = createContext<Crumb[] | undefined>(undefined)

/** Colours the top of the page panel (page.css), so the wash reaches every edge and goes away as the page scrolls. */
function useWash(color: string | undefined) {
  useLayoutEffect(() => {
    const main = document.getElementById('main')
    if (!main || !color) return
    main.style.setProperty('--wash', color)
    main.dataset.wash = ''
    return () => {
      delete main.dataset.wash
    }
  }, [color])
}

export function Hero({
  art,
  title,
  kicker,
  meta,
  children,
  round,
}: {
  art: string[]
  title: string
  kicker: string
  meta: string
  children?: ReactNode
  round?: boolean
}) {
  const actions = useContext(HeroActions)
  const shape = useContext(HeroShape)
  const trail = useContext(HeroTrail)
  const appearance = useAppearance()
  useWash(washFor(useArtColor(art[0]), appearance))
  return (
    <PageHeader
      label={title}
      title={title}
      kicker={kicker}
      caption={meta}
      crumbs={trail}
      shape={shape}
      actions={actions || undefined}
      art={<div className={`hero-art${round ? ' round' : ''}`}>{art.length ? <Mosaic ids={art} kind="audio" /> : <span className="art"><Icon name={round ? 'user' : 'disc'} size={44} /></span>}</div>}
    >
      {children}
    </PageHeader>
  )
}
