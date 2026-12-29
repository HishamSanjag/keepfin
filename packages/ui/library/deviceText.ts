// The words of Music on this PC, in one place so the card, the space and Settings say the same things.
import {words} from '../platformWords'
import {deviceMusicCaption} from '../../shared/core/places'

/** "From this PC's Music folder" (the shared core's words). */
export const deviceCaption = deviceMusicCaption(words.thisPc)

/** Shown while the first scan runs. */
export const findingMusic = (found: number) => `Finding your music… ${found.toLocaleString('en-US')} ${found === 1 ? 'song' : 'songs'}`