// A page's card sizes: the shared core turns the page width and the Card size setting into one size per kind, written as CSS
// variables on the page root, so a resize re-lays every card without React work per card.
import {useEffect, useState} from 'react'
import {CARD_KINDS, cardSize, fitCards} from '../../shared/core/layout'
import {themeMeasures} from '../../shared/core/theme'
import {useAppearance} from '../appearance'
import {useCardPrefs} from './cardStore'

/** Returns the ref callback for the page's root element, which also carries `data-card-text`. */
export function useCardSizes() {
  const {scale, text} = useCardPrefs()
  const {gap} = themeMeasures.density[useAppearance().look.density]
  const [root, setRoot] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!root) return
    root.dataset.cardText = text
    const apply = () => {
      const {paddingLeft, paddingRight} = getComputedStyle(root)
      const width = root.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight)
      for (const kind of CARD_KINDS) root.style.setProperty(`--card-${kind}`, `${kind === 'photo' ? cardSize(kind, width, scale) : fitCards(width, cardSize(kind, width, scale), gap).width}px`)
    }
    apply()
    let frame = 0
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(apply)
    })
    observer.observe(root)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
    }
  }, [root, scale, text, gap])
  return setRoot
}
