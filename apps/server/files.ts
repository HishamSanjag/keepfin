import {mkdirSync, readFileSync, renameSync, rmSync, writeFileSync} from 'node:fs'
import {randomBytes} from 'node:crypto'
import path from 'node:path'

/** Reads a JSON file; a missing file gives the fallback, a damaged one throws so nothing is overwritten by mistake. */
export function readJson<T>(file: string, fallback: T): T {
  let text: string
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return fallback
    throw error
  }
  try {
    return JSON.parse(text) as T
  } catch {
    throw new Error(`The file ${path.basename(file)} is damaged and was left as it is.`)
  }
}

/** Writes JSON through a temp file and a rename so a crash never leaves half a file; private to the owner where the OS allows. */
export function writeJsonAtomic(file: string, value: unknown): void {
  mkdirSync(path.dirname(file), {recursive: true})
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`
  try {
    writeFileSync(temp, JSON.stringify(value, null, 2), {mode: 0o600})
    renameSync(temp, file)
  } catch (error) {
    rmSync(temp, {force: true})
    throw error
  }
}
