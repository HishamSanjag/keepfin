// What the computer the engine runs on is called: in messages people read, and as other devices are told.
import {wordsFor} from '../shared/deviceWords.js'

export const words = wordsFor(process.platform)

/** The platform other devices and servers are told. Everything that is not a Mac says what it always said. */
export const wirePlatform = (platform: NodeJS.Platform = process.platform) => (platform === 'darwin' ? 'macos' : 'windows')
