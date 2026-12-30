// The heights and gaps of lists and grids in CSS px, from Density and the size a person gave the list.
import {themeMeasures} from '../../shared/core/theme'
import type {ItemSize} from '../../shared/core/pages'
import {useAppearance} from '../appearance'

const SIZE: Record<ItemSize, number> = {s: 0.88, m: 1, l: 1.24}

export type Measures = {row: number; file: number; line: number; gap: number; text: number; videoText: number}

export function useMeasures(size: ItemSize): Measures {
  const {look} = useAppearance()
  const {row, gap} = themeMeasures.density[look.density]
  const factor = SIZE[size]
  return {
    row: Math.round(row * factor),
    /** A video keeps a 16:9 picture that is worth looking at. */
    file: Math.round((row + 8) * factor),
    line: Math.max(28, Math.round((row - 12) * factor)),
    gap,
    /** The words under a card: one line of title and one of facts; a video's title may take two. */
    text: 46,
    videoText: 62,
  }
}
