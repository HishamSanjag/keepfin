// How far the signed-in person reaches in a space: their own, or the level it was shared at. Everything on the desktop is theirs.
// The server decides for real; screens only hide what would be refused.
import type {Space} from '../../shared/library'
import {atLeast, type Standing} from '../../shared/visibility'
import {serverMode} from '../bridge'
import {spaceById} from './libStore'

export const reachOf = (space: Pick<Space, 'level'> | undefined): Standing => (serverMode && space?.level ? space.level : 'own')

/** Whether the person reaches [needs] in the space; a space the list does not know counts as theirs. */
export const mayIn = (spaceId: string | undefined, needs: Standing): boolean => atLeast(reachOf(spaceById(spaceId)), needs)

/** Whether the person reaches [needs] in the space of every one of these items. */
export const mayAll = (items: readonly {space: string}[], needs: Standing): boolean => items.every((item) => mayIn(item.space, needs))
