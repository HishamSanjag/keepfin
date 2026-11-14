// Opening and showing files, with the server's form: on Keepfin Server a finished file is saved to this device, and there is no folder to show.
import {serverMode} from './bridge'
import {saveJobFile} from './server'
import {act} from './store'

export const canReveal = !serverMode

/** The finished file of a download: opened on the desktop, saved to this device on the server. */
export function openJobFile(id: string) {
  if (serverMode) saveJobFile(id)
  else void act('open', {id})
}
/** Show in folder (desktop only). */
export function revealJobFile(id: string) {
  if (!serverMode) void act('reveal', {id})
}
/** A collection's source page, in a new browser tab on the server and in the default browser on the desktop. */
export function openGroupSource(id: string, url: string) {
  if (serverMode) window.open(url, '_blank', 'noopener,noreferrer')
  else void act('openGroupLink', {id})
}
/** The word on the button that gives the person the file. */
export const openFileLabel = serverMode ? 'Download' : 'Open'
