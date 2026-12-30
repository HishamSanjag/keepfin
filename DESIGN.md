# Keepfin's design

Keepfin looks and moves like a media app: the person's own covers and pictures lead, and the app around them stays quiet. This file is the source of truth for the desktop app and the server's web page; Android's own rules are in `apps/android/DESIGN.md`. The plan behind it is `dev-docs/plans/UI-STUDIO.md`.

Three promises:

1. **Finished from the start.** Every page has a complete default. Nobody has to arrange anything.
2. **Yours if you want.** Theme, accent, shape, density, which sections a page has, how each list shows: all of it can be changed.
3. **Never by accident.** Every page is locked. Nothing on it moves, hides or takes another shape until it is unlocked.

## Copy

Plain, short words. Never show external tool names (yt-dlp, ffmpeg, gallery-dl, aria2c) in the interface, notifications, errors or release notes. Say "download engine", "gallery engine" or "multi-connection transfers". There is no licenses screen; licence texts ship only as files inside the packages (see THIRD-PARTY-NOTICES.md). Words that differ between Windows, a Mac and the server come from `platformWords.ts`, never written in place.

## The frame

`styles/frame.css`, `shell/`. A darker **floor**; on it lie panels with 8 px between them: the sidebar, the page and, when asked for, one panel at the right (Now playing, or Customize). The top bar and the player lie on the floor itself. Settings > Appearance > Panels closes the gaps.

- **Top bar** (52 px): sidebar button, logo, Back and Forward, the one search field (Ctrl+K; a pasted link goes to the download picker), then status, updates, activity and the person. In the desktop app it is the window's title bar: its empty parts move the window, and the system's own buttons lie on it in the theme's colours (`apps/desktop/windowFrame.ts`).
- **Sidebar**: one door for each place. Home, Library, Music, Videos, Photos, Playlists, Downloads; then Pinned, Spaces and Playlists; at the bottom devices, Settings and the version. Exactly one row is lit (`shell/places.ts`). Downloads carries its count and a thin progress line. It can be arranged (Edit sidebar), resized (200 to 360 px) and closed to icons; below 1100 px it is icons and opens over the page.
- **Player bar**: cover, title and heart at the left; transport over the seek line in the middle; lyrics, queue and volume at the right.

Nothing in the frame changes from page to page.

## Pages

`styles/page.css`, `shell/PageHeader.tsx`, `media/`. A page is: one head (h1 26/32, one line of facts, at most two buttons and a ⋯ menu, one of them primary), one row of tools (tabs or chips at the left; filter, View, Select at the right), then its content.

- An album, artist, playlist or collection has its cover in the head, in one of three shapes the person picks (banner, beside the list, small). The top of the page takes the hue of the cover through `Themes.wash`, never the raw colour, and it leaves as the list scrolls. It can be switched off.
- **Sections** (Home, Library, an artist, search) show in one of five shapes: shelf, grid, list, compact, tiles. A section never grows past a few rows; the rest is behind See all, which always leads to a real page.
- **View** is the same menu on every list: sort, shape (grid, list, compact, table), size, columns, the shape of the head.
- **Customize** opens the panel at the right; the page beside it shows each change at once. Undo, redo, reset, Done (which locks).

## Items

`styles/items.css`, `library/rows.tsx`, `library/cells.tsx`, `library/ItemList.tsx`. One card, one row, one table, one chip, one selection bar for the whole app.

- Cards: 16:9 for videos, square for music, round for artists, a photo in its own shape. Their size comes from the shared core: it grows gently with the page and has a ceiling, times the person's Card size. **A wider window shows more items, not bigger ones.** Words sit in a block of fixed height so rows line up. The heart and the menu lie on the picture's corner, never over words.
- Rows: 44 px (40 compact, 52 roomy), a 36 px cover, actions on hover and focus, the heart always when it is on.
- Tables: columns the person picks; the last ones give way when the page is narrow, the title never does.
- Long lists are virtual, keep their head in view, and have a strip to jump along (letters, or months and years).

## Colour

Every colour comes from a token. The themes live in the shared core (`core/…/theme/Themes.kt`): twelve sets (nine dark, three light), each with its own accent, plus eight ready accents, the system's accent or any colour a person picks. The core moves an accent's lightness until it is readable, so no choice can give unreadable text; tests check every pair: text 4.5:1, edges of fields and marks 3:1. `appearance.ts` writes the tokens; `tokens.css` holds Ink and Porcelain for the first moment.

- Surfaces separate by tone: floor, canvas, surface, raised. Hairlines only where rows need them.
- The accent marks the one primary action, what is selected or playing, and progress. Artwork supplies the rest.
- Green, amber and red only for states.
- On top of pictures and video: the `--media-*` tokens, the same in every theme.
- `npm run check:colours` fails on a raw colour in a sheet or a component.
- Every background can be told from the others (a test holds them at least 0.035 apart in OKLab): picking a theme has to be seen.
- "More contrast" (or the system's setting) keeps the chosen set and accent and makes their text and lines stronger; forced colours keep selection and progress visible.

## Type, shape, density

Manrope for headings, Inter for text, both bundled, or the system's own face. At 100 %: page title 26/32, section 17/24, subtitle 14/20, text 13/18, caption 12/16. Numbers that line up use tabular figures. Corners come in three steps (`--r-sm`, `--r-md`, `--r-card`, `--r-xl`), density in three (`--row-h`, `--control-h`, `--card-gap`). The whole interface scales from 80 to 140 %.

No blur, no glow, no big shadows. Menus, dialogs and the drawer are the only things that lie above the page.

## The download preview

A link opens one focused window over the page (`packages/ui/preview/`, approved 2026-10-31 as option D of `dev-docs/plans/DOWNLOAD-PREVIEW.md`), the same for every case: a video or song, a song you already have, a playlist, album or channel, several links, a photo post, the moment of reading and a link that could not be read. Its header is the cover, the title, one line of facts and Close; it has two tabs, the main one ("What to save", "Songs · 24", "Links · 5", "Photos · 6") and Extras, whose label counts what was changed from the defaults. The main tab starts with Video | Audio | Both (Both keeps the song's video beside it and is off, with the reason on a line, when none was found), then a Format row and one list under it with no fold (video: MP4, MKV, WebM and every size the engine listed, best first, with resolution, fps, HDR, codec and size; a lossy audio format: Best, 320, 256, 192 and 128 kbps with estimated sizes; Original: the source streams; FLAC and WAV: no list), a row always selected and the Download size matching it. A playlist, album, channel or several links show Format and Quality for all as two compact dropdowns on one line, so the list of items stays the main thing; a list that can be followed also has Keep in sync and how often on this tab, never in Extras. Extras is one group for each thing in plain words (Subtitles, Cut a part, Sponsor parts, Chapters, What goes in the file, Also save beside the file, and for a collection how it is queued). The bottom is always Save to, Add to playlist (when the library is on; the playlist's name once chosen; for a photo post it is absent), Download on… and Download with the size or count. Esc and Close put the window away and keep the link and the review ("Open review" in the field brings it back, Clear discards it); the queue behind never moves.

## States and motion

Busy states in place, progress that never runs ahead of the engine, empty pages that say what to do next. Deleting asks first, in place. A page appears with a short fade (180 ms); nothing animates while a list scrolls. Reduced motion turns every animation into an instant change.

### Motion system

Approved study: `dev-docs/design/mockups/motion.html` (kept private). Motion runs on springs that can be grabbed and redirected mid-way, never fixed-duration timers. Tokens are shared by both apps as (response in seconds, damping ratio); stiffness = (2π / response)², mass 1:

| Token | Response | Damping | Use |
|---|---|---|---|
| quick | 0.24 | 0.90 | press feedback, content swaps, small controls |
| snappy | 0.34 | 0.86 | morphs, covers, rows (a hair of overshoot at most) |
| smooth | 0.46 | 0.94 | containers, lyrics, space card to page |
| sheet | 0.42 | 0.90 | mini player ↔ full player |
| lead / trail | 0.20 / 0.44 | 0.92 / 1.0 | front and back edges of tabs and switch knobs |
| truth | 0.32 | 1.0 | progress: critically damped, never passes the engine's last reported value |

Rules: one shape morphs into its next state; swapped content exits quickly and enters about 70 ms later with a short blur. Drags are direct manipulation and release with the finger's velocity. Animate only transform and opacity in lists. No bounce, glows, particles or gradients on controls. Progress never runs ahead of real engine values.

## Small windows and phones

Below 1100 px the sidebar is icons, below 960 px the right panel opens over the page, below 560 px the window does not go. The server's web page has a phone layout below 700 px: tabs at the bottom, the page's tools in its top bar, menus and the Customize panel as sheets, targets of 44 px, and page choices of its own.

## The mark

A cobalt fin above a download chevron, readable at 16 px. `assets/icons/icon.svg` is the source; `npm run icons:build` makes the rest. In light themes the lettering is ink.
