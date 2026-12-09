// A person's round picture: their photo, or their initials on a colour picked from the name, so each person looks the same everywhere.
import {useState, type CSSProperties} from 'react'
import '../styles/person.css'
import {photoUrl, type Person} from '../server'

const HUES = [214, 262, 160, 24, 330, 190, 45, 290]

export function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean)
  if (!words.length) return '?'
  const letters = words.length === 1 ? [...words[0]].slice(0, 2) : [[...words[0]][0], [...words[words.length - 1]][0]]
  return letters.join('').toUpperCase()
}

export function hueOf(name: string): number {
  let sum = 0
  for (const char of name.trim().toLowerCase()) sum = (sum * 31 + char.codePointAt(0)!) >>> 0
  return HUES[sum % HUES.length]
}

/** [src]: a photo the app already has (the Windows app gets the person's photo from the server as a data: URL). */
export function PersonAvatar({person, size = 32, src}: {person?: Pick<Person, 'id' | 'name' | 'photo'>; size?: number; src?: string}) {
  const url = src ?? (person ? photoUrl(person) : undefined)
  // a photo that fails to load falls back to the initials
  const [broken, setBroken] = useState('')
  const name = person?.name ?? ''
  const style = {width: size, height: size, fontSize: Math.round(size * 0.4), '--avatar-hue': hueOf(name)} as CSSProperties
  return (
    <span className="person-avatar" style={style} aria-hidden="true">
      {url && broken !== url ? <img src={url} alt="" draggable={false} onError={() => setBroken(url)} /> : initialsOf(name)}
    </span>
  )
}
