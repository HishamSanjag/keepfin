package app.keepfin.ui.library

import app.keepfin.core.layout.Page
import app.keepfin.core.layout.PageLayouts

/** The parts of the Library tab, as chips under its title. */
enum class LibraryPlace(val wire: String, val label: String) {
    All("all", "All"), Songs("songs", "Songs"), Albums("albums", "Albums"), Artists("artists", "Artists"), Videos("videos", "Videos"),
    Photos("photos", "Photos"), Playlists("playlists", "Playlists"), Spaces("spaces", "Spaces");

    companion object { fun of(wire: String?) = entries.firstOrNull { it.wire == wire } ?: All }
}

/** The chips of the Playlists place. */
enum class PlaylistKinds(val wire: String, val label: String) { All("all", "All"), Yours("yours", "Yours"), Smart("smart", "Smart"), Downloaded("downloaded", "Downloaded") }

/** Where a See all leads. */
sealed interface SeeAll {
    data class Place(val place: LibraryPlace, val playlists: PlaylistKinds = PlaylistKinds.All) : SeeAll
    data class Route(val route: LibraryRoute) : SeeAll
    data object Downloads : SeeAll
}

/** Sections that are whole where they are, or whose things open one by one. */
private val WHOLE = setOf("home:jump-back-in", "home:mixes", "home:new-releases")

/** The place of a section's See all; null for a section that has none. [space] is the space of a collection the person added. */
fun seeAllOf(page: Page, section: String, space: String = ""): SeeAll? {
    if ("${page.wire}:$section" in WHOLE) return null
    if (PageLayouts.isOwn(section)) {
        val id = section.substringAfter(':')
        return when (section.substringBefore(':')) {
            "playlist" -> SeeAll.Route(LibraryRoute.UserPlaylist(id))
            "collection" -> SeeAll.Route(LibraryRoute.Collection(space, id))
            "space" -> SeeAll.Route(LibraryRoute.Space(id))
            "smart" -> LibraryViews.Smart.entries.firstOrNull { it.name.equals(id.replace('-', '_'), true) }?.let { SeeAll.Route(LibraryRoute.SmartList(it, null)) }
            else -> null
        }
    }
    return when (section) {
        "downloading" -> SeeAll.Downloads
        "continue" -> SeeAll.Route(LibraryRoute.Section(HomeSection.CONTINUE))
        "added-videos", "videos" -> SeeAll.Place(LibraryPlace.Videos)
        "added-music" -> SeeAll.Place(LibraryPlace.Songs)
        "music-videos" -> SeeAll.Route(LibraryRoute.MusicVideos)
        "photos" -> SeeAll.Place(LibraryPlace.Photos)
        "playlists" -> SeeAll.Place(LibraryPlace.Playlists)
        "albums" -> SeeAll.Place(LibraryPlace.Albums)
        "artists" -> SeeAll.Place(LibraryPlace.Artists)
        "collections" -> SeeAll.Place(LibraryPlace.Playlists, PlaylistKinds.Downloaded)
        "spaces" -> SeeAll.Place(LibraryPlace.Spaces)
        else -> null
    }
}
