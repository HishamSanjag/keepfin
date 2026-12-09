// The client for Keepfin Server's own API (accounts, sessions, people, cookies, file downloads). Only used when serverMode is on.
import {useSyncExternalStore} from 'react'
import {serverMode} from './bridge'

export type Role = 'owner' | 'person'
export type Permissions = {download: boolean; upload: boolean}
export type Person = {id: string; name: string; role: Role; permissions: Permissions; created: number; primary?: boolean; /** Bytes; none means no limit. */ storageLimit?: number; /** What the person owns in the library (owners read it on the People page). */ items?: number; bytes?: number; /** When the profile photo last changed (ms); none means initials. */ photo?: number}
/** Where the server keeps a folder: `where` is the path on the server computer, `saved` false when the files would not survive the container. */
export type ServerFolder = {inside: string; where: string; saved: boolean}
/** A backup on the server computer; [person] is a person's id or 'everyone'; [held]: a run waits for the owner to review [changes]. */
export type ServerBackup = {id: string; person: string; path: string; mode: 'backup' | 'mirror'; lastRun?: number; files: number; bytes: number; problem?: string; held?: boolean; changes?: number; running?: boolean}
export type ServerStorage = {media: ServerFolder; config: ServerFolder; freeBytes?: number; totalBytes?: number}

/** The person's photo address, changing whenever the photo does. */
export const photoUrl = (person: Pick<Person, 'id' | 'photo'>) => (person.photo ? `/api/v1/people/${encodeURIComponent(person.id)}/photo?v=${person.photo}` : undefined)
export type ServerSession = {id: string; kind: 'browser' | 'device'; label: string; address: string; created: number; lastUsed: number; current: boolean; personId?: string}

export const permissionLabels: {key: keyof Permissions; label: string}[] = [
  {key: 'download', label: 'Download from links'},
  {key: 'upload', label: 'Upload files'},
]

/** The role as people read it: an owner runs the server, a person is a member. */
export const roleLabel = (role: Role) => (role === 'owner' ? 'Owner' : 'Member')

export const minPasswordLength = 1

/** The owner's conversion limits: how many at once, and the cache's size in gigabytes. */
export type PlaybackLimits = {simultaneous: number; cacheGb: number}

/** A message for the person to read; empty and body-less failures get a plain fallback. */
async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(path, {credentials: 'same-origin', ...init})
  if (response.status === 204) return undefined as T
  const text = await response.text()
  let body: any = {}
  try {
    body = text ? JSON.parse(text) : {}
  } catch {
    /* not JSON */
  }
  if (!response.ok) throw new Error(typeof body.error === 'string' && body.error ? body.error : 'The server could not do that.')
  return body as T
}

const json = (method: string, data: unknown): RequestInit => ({method, headers: {'Content-Type': 'application/json'}, body: JSON.stringify(data)})

export const api = {
  hello: () => call<{version?: string}>('/api/v1/hello'),
  me: () => call<{person: Person}>('/api/v1/me'),
  changePassword: (current: string, password: string) => call<void>('/api/v1/me/password', json('POST', {current, password})),
  sessions: (all = false) => call<{sessions: ServerSession[]}>(`/api/v1/sessions${all ? '?all=1' : ''}`),
  endSession: (id: string) => call<void>(`/api/v1/sessions/${encodeURIComponent(id)}`, {method: 'DELETE'}),
  people: () => call<{people: Person[]}>('/api/v1/people'),
  addPerson: (data: {name: string; password: string; role: Role; permissions: Permissions}) => call<{person: Person}>('/api/v1/people', json('POST', data)),
  /** [storageLimit]: bytes, or null to remove the limit. */
  editPerson: (id: string, data: {name?: string; role?: Role; permissions?: Permissions; storageLimit?: number | null}) => call<unknown>(`/api/v1/people/${encodeURIComponent(id)}`, json('PATCH', data)),
  resetPassword: (id: string, password: string) => call<void>(`/api/v1/people/${encodeURIComponent(id)}/password`, json('POST', {password})),
  /** [library]: what happens to their items and folders; the server refuses to remove someone who has items without it. */
  removePerson: (id: string, library?: 'delete' | 'move') => call<void>(`/api/v1/people/${encodeURIComponent(id)}${library ? `?library=${library}` : ''}`, {method: 'DELETE'}),
  playback: () => call<PlaybackLimits>('/api/v1/playback'),
  setPlayback: (patch: Partial<PlaybackLimits>) => call<PlaybackLimits>('/api/v1/playback', json('PATCH', patch)),
  /** What you hold and your own limit. */
  myStorage: () => call<{bytes: number; items: number; limit?: number}>('/api/v1/me/storage'),
  /** Owners: whether members may use the server's site sign-ins. */
  signInPolicy: () => call<{membersMayUseServer: boolean}>('/api/v1/signins/policy'),
  setSignInPolicy: (membersMayUseServer: boolean) => call<{membersMayUseServer: boolean}>('/api/v1/signins/policy', json('PATCH', {membersMayUseServer})),
  cookies: (text: string) => call<{result: unknown}>('/api/v1/cookies', {method: 'POST', headers: {'Content-Type': 'text/plain'}, body: text}),
  setPhoto: (image: Blob) => call<void>('/api/v1/me/photo', {method: 'PUT', headers: {'Content-Type': image.type}, body: image}),
  removePhoto: () => call<void>('/api/v1/me/photo', {method: 'DELETE'}),
  /** Owners: where the server keeps media and settings on its computer, and the free space. */
  serverStorage: () => call<ServerStorage>('/api/v1/server/storage'),
  /** Owners: copies of a library, or everyone's, in a folder on the server computer. */
  backups: () => call<{backups: ServerBackup[]}>('/api/v1/server/backups'),
  addBackup: (data: {path: string; mode: ServerBackup['mode']; person: string}) => call<{backup: ServerBackup}>('/api/v1/server/backups', json('POST', data)),
  removeBackup: (id: string) => call<void>(`/api/v1/server/backups/${encodeURIComponent(id)}`, {method: 'DELETE'}),
  /** [confirmHeld]: apply the replacements and removals a run held back for review. */
  runBackup: (id: string, confirmHeld = false) => call<{backup: ServerBackup}>(`/api/v1/server/backups/${encodeURIComponent(id)}/run${confirmHeld ? '?confirmHeld=true' : ''}`, {method: 'POST'}),
}

export async function signOut(then = '/signin') {
  try {
    await call<void>('/api/v1/signout', {method: 'POST'})
  } finally {
    location.assign(then)
  }
}

/** Signs out here and opens the sign-in page with the people who used this browser before. */
export const switchPerson = () => signOut('/signin?switch=1')

/** Saves a file to this device by following a download link (the server answers with a download header). */
export function saveToDevice(url: string) {
  const link = document.createElement('a')
  link.href = url
  link.download = ''
  link.rel = 'noopener'
  document.body.appendChild(link)
  link.click()
  link.remove()
}
export const saveJobFile = (jobId: string) => saveToDevice(`/media/v1/job/${encodeURIComponent(jobId)}?download=1`)
export const saveItemFile = (itemId: string) => saveToDevice(`/media/v1/item/${encodeURIComponent(itemId)}?download=1`)

// Who is signed in: loaded once at start in server mode, so screens can check role and permissions.
let me: Person | undefined
let meError = ''
let started = false
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((listener) => listener())

export function loadMe() {
  if (!serverMode || started) return
  started = true
  void api
    .me()
    .then((result) => {
      me = result.person
    })
    .catch((error) => {
      meError = error instanceof Error ? error.message : String(error)
    })
    .finally(emit)
}
export const refreshMe = () => {
  started = false
  loadMe()
}
export const getMe = () => me
export const meLoadError = () => meError
export const useMe = () => {
  loadMe()
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    () => me,
  )
}

/** What the signed-in person may do. On the desktop (no server) everything is allowed. Until `me` loads, nothing needing a permission shows. */
export function can(person: Person | undefined, permission: keyof Permissions): boolean {
  if (!serverMode) return true
  if (!person) return false
  return person.role === 'owner' || person.permissions[permission]
}
export const isOwner = (person: Person | undefined) => !serverMode || person?.role === 'owner'
export const useCan = (permission: keyof Permissions) => can(useMe(), permission)
