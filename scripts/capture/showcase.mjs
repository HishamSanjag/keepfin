// A made-up library for pictures of the app: no real artists, channels or covers. The artwork is drawn from each id, always the same way.
const hash = (text) => [...text].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261)
function random(seed) {
  let a = hash(seed)
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
const palettes = [
  ['#0b132b', '#1c2541', '#3a506b', '#5bc0be', '#f4f1de'],
  ['#2d0a31', '#7b1e5a', '#e0457b', '#ff9e6d', '#ffe8c2'],
  ['#062925', '#0f5e4d', '#2fa37c', '#a9dfbf', '#fff6d6'],
  ['#1a1423', '#3d314a', '#7a4a5e', '#c08a7c', '#f3d9b1'],
  ['#10224a', '#1f4fa3', '#4c8df0', '#f6b23c', '#fff4dc'],
  ['#3a1405', '#8a3b12', '#d9772b', '#f3c26b', '#fff1d4'],
  ['#1d0d3f', '#43218f', '#8b5cf6', '#c9b2ff', '#fdf2ff'],
  ['#33090d', '#8c1c2b', '#e2464f', '#f7a7a0', '#ffeae2'],
  ['#0d2b36', '#14596b', '#2aa0b5', '#f28b66', '#fdf0e0'],
  ['#1b1f27', '#3b4454', '#77859e', '#c7d0df', '#ffffff'],
]
const f = (n) => n.toFixed(1)

/** Landscape for a video, square for anything else. */
export function artwork(id) {
  const wide = id.startsWith('v-') || id.startsWith('p-')
  const [w, h] = wide ? [640, 360] : [400, 400]
  const r = random(id)
  const p = palettes[Math.floor(r() * palettes.length)]
  const kind = wide ? Math.floor(r() * 3) : Math.floor(r() * 6)
  let body = ''
  if (wide) {
    // a horizon, hills and a sun or a moon
    const sun = {x: w * (0.2 + r() * 0.6), y: h * (0.22 + r() * 0.2), r: h * (0.09 + r() * 0.09)}
    body += `<circle cx="${f(sun.x)}" cy="${f(sun.y)}" r="${f(sun.r)}" fill="${p[4]}"/>`
    for (let layer = 0; layer < 4; layer++) {
      const base = h * (0.5 + layer * 0.13)
      let d = `M0 ${h} L0 ${f(base)}`
      for (let x = 1; x <= 8; x++) {
        const y = base + (kind === 0 ? Math.sin(x * 0.9 + layer * 2 + r()) * h * 0.06 : (r() - 0.5) * h * (kind === 1 ? 0.2 : 0.05))
        d += kind === 0 ? ` S${f(((x - 0.5) * w) / 8)} ${f(y - h * 0.02)} ${f((x * w) / 8)} ${f(y)}` : ` L${f((x * w) / 8)} ${f(y)}`
      }
      body += `<path d="${d} V${h}Z" fill="${[p[2], p[1], p[1], p[0]][layer]}" opacity="${[0.75, 0.75, 1, 1][layer]}"/>`
    }
  } else if (kind === 0) {
    for (let i = 0; i < 8; i++) body += `<circle cx="200" cy="${f(215)}" r="${f(190 - i * 24)}" fill="${p[1 + (i % 4)]}"/>`
  } else if (kind === 1) {
    for (let i = 0; i < 13; i++) {
      const s = 60 + r() * 130
      body += `<rect x="${f(r() * 400 - s / 2)}" y="${f(r() * 400 - s / 2)}" width="${f(s)}" height="${f(s)}" fill="${p[1 + Math.floor(r() * 4)]}" opacity=".82" transform="rotate(${f(r() * 60 - 30)} 200 200)"/>`
    }
  } else if (kind === 2) {
    body += `<circle cx="${f(110 + r() * 180)}" cy="${f(110 + r() * 40)}" r="54" fill="${p[4]}"/><path d="M0 300 Q120 90 250 230 T400 150 V400 H0Z" fill="${p[2]}"/><path d="M0 350 Q140 220 270 320 T400 270 V400 H0Z" fill="${p[3]}"/>`
  } else if (kind === 3) {
    for (let i = 0; i < 11; i++) {
      const bar = 50 + r() * 250
      body += `<rect x="${32 + i * 31}" y="${f(200 - bar / 2)}" width="17" height="${f(bar)}" rx="8" fill="${p[2 + (i % 3)]}"/>`
    }
  } else if (kind === 4) {
    body += `<path d="M200 50 L355 345 H45Z" fill="${p[2]}"/><path d="M200 140 L300 345 H100Z" fill="${p[3]}"/><path d="M200 225 L248 345 H152Z" fill="${p[4]}"/>`
  } else {
    for (let i = 0; i < 6; i++) body += `<path d="M0 ${f(90 + i * 52)} C130 ${f(40 + i * 52 + r() * 60)} 270 ${f(150 + i * 52 - r() * 60)} 400 ${f(90 + i * 52)} V400 H0Z" fill="${p[1 + (i % 4)]}" opacity=".9"/>`
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="${wide ? 0 : 1}" y2="1"><stop offset="0" stop-color="${p[0]}"/><stop offset="1" stop-color="${wide ? p[3] : p[1]}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>${body}</svg>`
}

const MB = 1024 ** 2
const HOUR = 3_600_000
const slug = (text) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

const albums = [
  ['Weather Systems', 'The Overcast Choir', 2024, ['Pressure Drop', 'Glass Harbour', 'Cold Front', 'Small Craft', 'Fog Signals', 'Isobar', 'Squall Line', 'Dew Point', 'Clearing', 'The Long Forecast']],
  ['Low Tide Hours', 'Mira Halden', 2024, ['Low Tide Hours', 'Tidal (Night Version)', 'Salt and Paper', 'Slack Water', 'Moon Table', 'Ebb', 'Kelp']],
  ['Saltwater Letters', 'Lena Arkwright', 2023, ['Amber Coastline', 'Postmark', 'Dear Harbour', 'Ink in the Rain', 'Return to Sender']],
  ['Café Sessions', 'Noémie Aubé', 2025, ['Café Océan', 'Deux Sucres', 'Rue des Vagues', 'Petit Matin']],
  ['Harbor Lights', 'Saltwater Radio', 2022, ['Harbor Lights', 'Night Ferry', 'Breakwater', 'Coastline Radio', 'Last Boat Home']],
  ['Static Bloom', 'June Okafor', 2025, ['Static Bloom', 'Paper Lanterns', 'Neon Garden', 'Soft Machines', 'Bloom (Reprise)']],
  ['Drift', 'Ivo Brandt', 2023, ['Copper Satellite', 'Drift Coastline', 'Slow Orbit', 'Re-entry']],
  ['Lanterns Field', 'Paper Kites Society', 2021, ['Wild Frequencies', 'Lanterns Field', 'String Theory', 'Upwind']],
  ['Velvet Hours', 'Quiet Hours', 2024, ['Velvet Hours', 'After Midnight Tea', 'Dim the Lights', 'Slow Train East']],
  ['Lighthouse Keeper', 'The Overcast Choir', 2019, ['Lighthouse Keeper', 'Lamp Oil', 'Hundred Steps']],
  ['North Window', 'The Overcast Choir', 2022, ['North Window', 'Frost Ferns', 'Kettle Song']],
  ['Sunday Kitchen', 'Bea Marlowe', 2025, ['Butter', 'Second Coffee', 'Window Herbs', 'Sunday Kitchen']],
]
const videos = [
  ['Aurora Borealis over Tromsø', 'Northbound Films', 1930, 2160, 0],
  ['Tokyo Night Walk: Shinjuku in the Rain', 'Lantern Walks', 4364, 2160, 0.38],
  ['How a Master Makes Ramen From Scratch', 'Kitchen Atlas', 1267, 1440, 0.62],
  ['Building a Cedar Canoe, Start to Finish', 'Workshop North', 2899, 1080, 0.12],
  ['Salt Flats at Sunrise', 'Northbound Films', 384, 2160, 0],
  ['Learning to Weld at 40', 'Workshop North', 1082, 1080, 0.88],
  ['Faroe Islands from Above', 'Northbound Films', 912, 2160, 0],
  ['One-Pan Lemon Orzo in Ten Minutes', 'Kitchen Atlas', 611, 1080, 0],
  ['Restoring a 1968 Record Player', 'Second Spin', 1744, 1080, 0],
  ['The Quietest Train Ride in Norway', 'Lantern Walks', 5460, 2160, 0],
  ['Iceland Interior: Field Recordings', 'Northbound Films', 1980, 1440, 0],
  ['Sourdough, Explained Simply', 'Kitchen Atlas', 1455, 1080, 0],
]
const lists = [
  ['Night drive', 9, 3],
  ['Road trip', 16, 7],
  ['Focus', 12, 11],
  ['Sunday kitchen', 8, 30],
  ['Running', 11, 19],
  ['Rainy days', 7, 23],
]

/** What the fake bridge shows as the library: {items, playlists}. */
export function showcase(now = Date.now()) {
  const items = []
  let at = 0
  for (const [album, artist, year, songs] of albums)
    songs.forEach((title, index) => {
      const r = random(title + album)
      const plays = Math.floor(r() * r() * 90)
      items.push({
        id: `a-${slug(album)}-${slug(title)}`, space: 'music', path: `C:\\Users\\you\\Keepfin\\Music\\${artist}\\${album}\\${title}.${r() > 0.75 ? 'flac' : 'mp3'}`, folder: `${artist}/${album}`,
        kind: 'audio', title, artist, album, albumArtist: artist, track: index + 1, year, genre: r() > 0.5 ? 'Indie' : 'Ambient', duration: 150 + Math.floor(r() * 210), size: Math.round((4 + r() * 7) * MB),
        modifiedAt: now - at * HOUR, addedAt: now - (at += 2 + r() * 14) * HOUR, hasArt: true, plays, ...(plays && {lastPlayedAt: now - Math.floor(r() * 200) * HOUR}), favorite: r() > 0.8, hasLyrics: title === 'Glass Harbour',
      })
    })
  // every song of an album has the album's cover
  const covers = new Map(items.map((item) => [item.id, `album-${slug(item.album)}`]))
  at = 0
  for (const [title, channel, duration, height, seen] of videos) {
    const r = random(title)
    items.push({
      id: `v-${slug(title)}`, space: 'videos', path: `C:\\Users\\you\\Keepfin\\Videos\\${channel}\\${title}.mp4`, folder: channel, kind: 'video', title, artist: channel, duration, size: Math.round(duration * (height / 1080) * 0.55 * MB),
      modifiedAt: now - at * HOUR, addedAt: now - (at += 5 + r() * 40) * HOUR, hasArt: true, width: Math.round((height * 16) / 9), height, plays: seen ? 1 : 0, ...(seen && {position: duration * seen, lastPlayedAt: now - at * HOUR}), favorite: r() > 0.75,
    })
  }
  for (let index = 0; index < 26; index++) {
    const r = random(`photo ${index}`)
    items.push({
      id: `p-${index}`, space: 'photos', path: `C:\\Users\\you\\Keepfin\\Photos\\photo-${index}.jpg`, folder: '', kind: 'image', title: `Photo ${index + 1}`, artist: 'Northbound Films', size: Math.round((1 + r() * 3) * MB),
      modifiedAt: now, addedAt: now - index * 60 * HOUR, hasArt: true, width: r() > 0.6 ? 1080 : 1620, height: 1080,
    })
  }
  const songs = items.filter((item) => item.kind === 'audio')
  const playlists = lists.map(([name, count, step], index) => ({
    id: `own-${slug(name)}`, name, kind: 'own', itemIds: [...new Set(Array.from({length: count}, (_, i) => songs[(i * step + index * 5) % songs.length].id))], createdAt: now - index * 24 * HOUR,
  }))
  // plenty of listening, so Home has its mixes
  songs.slice(0, 24).forEach((song, index) => Object.assign(song, {plays: 60 - index, lastPlayedAt: now - (index + 1) * 5 * HOUR}))
  return {items, playlists, coverOf: (id) => covers.get(id) ?? id}
}
