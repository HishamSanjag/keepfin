// Resets a person's password from the container console (the way back in when the owner forgot theirs).
import {randomInt} from 'node:crypto'
import type {Accounts} from './accounts.js'
import type {Sessions} from './sessions.js'

const LETTERS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'

export function newPassword(length = 16): string {
  let text = ''
  for (let i = 0; i < length; i++) text += LETTERS[randomInt(LETTERS.length)]
  return text
}

/** Sets a new random password for the named person, signs them out everywhere and returns the password. */
export async function resetPassword(accounts: Accounts, sessions: Sessions, name: string): Promise<string> {
  const wanted = name.trim().toLowerCase()
  const person = accounts.list().find((p) => p.name.toLowerCase() === wanted)
  if (!person) throw new Error(`There is no person called "${name.trim()}".`)
  const password = newPassword()
  // the person's own id as the actor: this is the one place that may change any password without signing in
  await accounts.setPassword(person.id, person.id, password)
  sessions.revokePerson(person.id)
  return password
}

/** Runs a console command; returns the lines to print, or undefined when argv holds no command. */
export async function runCommand(argv: string[], accounts: Accounts, sessions: Sessions): Promise<string[] | undefined> {
  const [command, ...rest] = argv
  if (!command) return undefined
  if (command === 'reset-password') {
    if (!rest[0]) throw new Error('Usage: reset-password <name>')
    const password = await resetPassword(accounts, sessions, rest.join(' '))
    return [`New password for ${rest.join(' ').trim()}: ${password}`, 'They are signed out everywhere. Ask them to change it after signing in.']
  }
  throw new Error(`Unknown command "${command}". Known commands: reset-password <name>`)
}
