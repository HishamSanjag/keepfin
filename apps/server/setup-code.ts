import {randomInt} from 'node:crypto'

// No 0/O, 1/l/I look-alikes.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789'

export function makeSetupCode(length = 8): string {
  return Array.from({length}, () => ALPHABET[randomInt(ALPHABET.length)]).join('')
}

/** The code for this start: KEEPFIN_SETUP_CODE when set, else a new one. Only needed while the owner account does not exist yet. */
export function setupCodeFor(needsSetup: boolean, env: {KEEPFIN_SETUP_CODE?: string} = process.env): string | undefined {
  if (!needsSetup) return undefined
  return env.KEEPFIN_SETUP_CODE?.trim() || makeSetupCode()
}
