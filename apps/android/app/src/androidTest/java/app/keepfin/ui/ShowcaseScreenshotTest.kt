package app.keepfin.ui

import android.os.ParcelFileDescriptor
import android.util.Base64
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performTextInput
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import app.keepfin.CollectionKind
import app.keepfin.InspectResult
import app.keepfin.ItemQuery
import app.keepfin.JobStatus
import app.keepfin.LibraryCollection
import app.keepfin.LibraryItem
import app.keepfin.LibraryItemKind
import app.keepfin.allItems
import app.keepfin.core.layout.Look
import app.keepfin.core.layout.Looks
import app.keepfin.core.layout.Page
import app.keepfin.core.theme.ThemePrefs
import app.keepfin.ui.preview.FakeLibrary.FakeSnapshot
import app.keepfin.ui.preview.Fixtures
import app.keepfin.ui.library.LibraryRoute
import app.keepfin.ui.settings.SettingsCategory
import org.json.JSONObject
import org.junit.After
import org.junit.Assume.assumeTrue
import org.junit.Before
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/**
 * The phone pictures of the README, the website and the What's new pages, over the made-up library that
 * `scripts/capture/capture-android.mjs` puts on the emulator. Run it with that script; alone it is skipped.
 */
@RunWith(AndroidJUnit4::class)
class ShowcaseScreenshotTest {
    @get:Rule val rule = createComposeRule()

    private val instrumentation get() = InstrumentationRegistry.getInstrumentation()

    @Before fun only() {
        assumeTrue(InstrumentationRegistry.getArguments().getString("screenshots") == "true")
        assumeTrue(shell("ls $DIR").contains("library.json"))
        StudioEngine.override = null
    }
    @After fun tearDown() { StudioEngine.override = null }

    private fun shell(command: String): String =
        ParcelFileDescriptor.AutoCloseInputStream(instrumentation.uiAutomation.executeShellCommand(command)).use { it.readBytes().decodeToString() }

    private fun shot(name: String, settleMs: Long = 1_200) {
        Thread.sleep(settleMs)
        shell("screencap -p $DIR/android-$name.png")
    }

    private fun JSONObject.text(key: String) = optString(key).ifEmpty { null }
    private fun JSONObject.number(key: String) = if (has(key)) getDouble(key) else null

    private fun library(): FakeSnapshot {
        val json = JSONObject(shell("cat $DIR/library.json"))
        val folder = File(instrumentation.targetContext.cacheDir, "showcase").apply { mkdirs() }
        val covers = json.getJSONObject("covers")
        covers.keys().forEach { id -> File(folder, "$id.jpg").writeBytes(Base64.decode(covers.getString(id), Base64.DEFAULT)) }
        val list = json.getJSONArray("items")
        val ids = HashMap<String, String>()
        val items = (0 until list.length()).map { index ->
            val it = list.getJSONObject(index)
            val kind = when (it.getString("kind")) { "audio" -> LibraryItemKind.AUDIO; "video" -> LibraryItemKind.VIDEO; else -> LibraryItemKind.IMAGE }
            val table = when (kind) { LibraryItemKind.AUDIO -> "audio"; LibraryItemKind.VIDEO -> "video"; else -> "images" }
            val id = "content://media/external/$table/media/${1_000 + index}"
            ids[it.getString("id")] = id
            LibraryItem(
                id = id, uri = id, space = if (kind == LibraryItemKind.IMAGE) "downloads" else it.getString("space"), folder = it.optString("folder"), kind = kind,
                title = it.getString("title"), artist = it.text("artist"), album = it.text("album"), albumArtist = it.text("albumArtist"),
                track = it.number("track")?.toInt(), year = it.number("year")?.toInt(), duration = it.number("duration"), size = it.getLong("size"),
                modifiedAt = it.getLong("modifiedAt"), addedAt = it.getLong("addedAt"), art = File(folder, it.getString("cover") + ".jpg").path,
                width = it.number("width")?.toInt(), height = it.number("height")?.toInt(), position = it.number("position"), plays = it.optInt("plays"),
                lastPlayedAt = it.number("lastPlayedAt")?.toLong(), favorite = it.optBoolean("favorite"), hasLyrics = it.optBoolean("hasLyrics"), genre = it.text("genre"), disc = 1,
            )
        }
        val own = json.getJSONArray("playlists")
        val playlists = (0 until own.length()).map { index ->
            val it = own.getJSONObject(index)
            val songs = it.getJSONArray("itemIds")
            LibraryCollection(it.getString("id"), it.getString("name"), CollectionKind.OWN, "music", (0 until songs.length()).map { n -> ids.getValue(songs.getString(n)) }, createdAt = it.getLong("createdAt"), updatedAt = it.getLong("createdAt"))
        }
        return FakeSnapshot(items.sortedByDescending { it.addedAt }, playlists, scannedAt = json.getLong("now"))
    }

    /** The app over the showcase library, in [look], which is the text the app itself saves. */
    private fun open(dark: Boolean, tab: Destination, look: String = "{}"): Harness {
        val h = Harness("library")
        val chosen = JSONObject(look).put("mode", if (dark) "dark" else "light")
        h.prefs.chooseLook(ThemePrefs.read(chosen.toString()))
        h.engine.setJobs(emptyList())
        h.engine.fakeLibrary.setSnapshot(library())
        h.vm.navigate(tab)
        h.show(rule)
        return h
    }

    private fun mode(dark: Boolean) = if (dark) "dark" else "light"

    @Test fun homeDark() = home(true)
    @Test fun homeLight() = home(false)
    private fun home(dark: Boolean) {
        open(dark, Destination.HOME)
        rule.waitForTag(UiTags.HOME_GRID)
        shot("home-${mode(dark)}")
    }

    @Test fun libraryDark() = libraryPages(true)
    @Test fun libraryLight() = libraryPages(false)
    private fun libraryPages(dark: Boolean) {
        val h = open(dark, Destination.LIBRARY)
        rule.waitForTag("library-places")
        shot("library-home-${mode(dark)}")
        rule.onNodeWithTag("place-songs").performClick()
        rule.waitForTag(UiTags.LIB_LIST)
        shot("songs-${mode(dark)}")
        rule.onNodeWithTag("place-albums").performClick()
        rule.waitUntil(5_000) { rule.exists(UiTags.LIB_LIST) }
        shot("albums-${mode(dark)}")
        val album = h.engine.fakeLibrary.browse.albums(ItemQuery(), null, 100).first { it.title == "Weather Systems" }
        rule.runOnIdle { h.vm.openLibraryDetail(LibraryRoute.Album(album.space, album.routeKey)) }
        rule.waitForIdle()
        shot("album-${mode(dark)}")
    }

    @Test fun customizeDark() = customize(true)
    @Test fun customizeLight() = customize(false)
    private fun customize(dark: Boolean) {
        open(dark, Destination.HOME)
        rule.waitForTag(UiTags.HOME_GRID)
        rule.onNodeWithTag("edit-page").performClick()
        rule.waitForTag("edit-bar")
        rule.onNodeWithTag("section-open-jump-back-in").performClick()
        shot("customize-${mode(dark)}")
    }

    @Test fun viewDark() = view(true)
    @Test fun viewLight() = view(false)
    private fun view(dark: Boolean) {
        val h = open(dark, Destination.LIBRARY)
        h.prefs.pages.setLocked(Page.Albums, locked = false)
        rule.waitForTag("library-places")
        rule.onNodeWithTag("place-albums").performClick()
        rule.waitForTag(UiTags.LIB_LIST)
        rule.onNodeWithTag(UiTags.LIB_SORT_VIEW).performClick()
        rule.waitForTag("view-sheet")
        shot("view-${mode(dark)}")
    }

    @Test fun appearanceDark() = appearance(true)
    @Test fun appearanceLight() = appearance(false)
    private fun appearance(dark: Boolean) {
        val h = open(dark, Destination.HOME)
        rule.runOnIdle { h.openSettings(SettingsCategory.APPEARANCE) }
        rule.waitForIdle()
        shot("appearance-${mode(dark)}")
    }

    @Test fun playerDark() = player(true)
    @Test fun playerLight() = player(false)
    private fun player(dark: Boolean) {
        val h = open(dark, Destination.HOME)
        rule.waitForTag(UiTags.HOME_GRID)
        val album = h.engine.fakeLibrary.allItems().filter { it.album == "Weather Systems" }.sortedBy { it.track }
        rule.runOnIdle { h.vm.playAudio(album, album.indexOfFirst { it.title == "Glass Harbour" }) }
        rule.mainClock.autoAdvance = false
        repeat(40) { if (!rule.exists(UiTags.MINI_PLAYER)) { rule.mainClock.advanceTimeBy(250); Thread.sleep(50) } }
        rule.mainClock.advanceTimeBy(1_000)
        shot("mini-player-${mode(dark)}")
        rule.onNodeWithTag(UiTags.MINI_PLAYER).performClick()
        rule.mainClock.advanceTimeBy(1_500)
        shot("player-${mode(dark)}")
        rule.onNodeWithTag(UiTags.FULL_LYRICS_TOGGLE).performClick()
        rule.mainClock.advanceTimeBy(800)
        h.vm.player.seekTo(16_000)
        rule.mainClock.advanceTimeBy(1_500)
        shot("lyrics-${mode(dark)}")
    }

    @Test fun downloadsDark() = downloads(true)
    @Test fun downloadsLight() = downloads(false)
    private fun downloads(dark: Boolean) {
        val link = "https://www.youtube.com/watch?v=aurora8k"
        val h = open(dark, Destination.DOWNLOADS)
        val videos = h.engine.fakeLibrary.allItems().filter { it.kind == LibraryItemKind.VIDEO }
        fun cover(title: String) = "file://" + videos.first { it.title.startsWith(title) }.art
        h.engine.inspectResults[link] = InspectResult.Media(
            Fixtures.bigBuckBunny(link).copy(title = "Aurora Borealis over Tromsø", uploader = "Northbound Films", duration = 1930.0, thumbnail = cover("Aurora")),
        )
        h.engine.setJobs(listOf(
            Fixtures.job("s1", "Tokyo Night Walk: Shinjuku in the Rain", cover("Tokyo"), JobStatus.DOWNLOADING, label = "2160p · MP4", percent = 64f).copy(uploader = "Lantern Walks"),
            Fixtures.job("s2", "Faroe Islands from Above", cover("Faroe"), JobStatus.DOWNLOADING, label = "2160p · MP4", percent = 21f).copy(uploader = "Northbound Films"),
            Fixtures.job("s3", "Sourdough, Explained Simply", cover("Sourdough"), JobStatus.QUEUED, label = "1080p · MP4").copy(uploader = "Kitchen Atlas"),
            Fixtures.job("s4", "Salt Flats at Sunrise", cover("Salt"), JobStatus.COMPLETED, label = "2160p · MP4", percent = 100f).copy(uploader = "Northbound Films"),
            Fixtures.job("s5", "Restoring a 1968 Record Player", cover("Restoring"), JobStatus.COMPLETED, label = "1080p · MP4", percent = 100f).copy(uploader = "Second Spin"),
        ))
        rule.waitForTag(UiTags.job("s1"))
        shot("downloads-${mode(dark)}")
        rule.onNodeWithTag(UiTags.LINK_FIELD).performTextInput(link)
        rule.waitForTag(UiTags.REVIEW)
        rule.waitUntil(10_000) { rule.exists(UiTags.DOWNLOAD) }
        shot("review-${mode(dark)}", 1_800)
    }

    /** The same Home as other people could have it. */
    @Test fun looks() {
        val h = open(true, Destination.HOME, """{"dark":"dusk","accent":"violet","corners":"round"}""")
        rule.waitForTag(UiTags.HOME_GRID)
        rule.runOnIdle { h.prefs.pages.setAll(Looks.pages(Look.Music, true)) }
        shot("look-plum-dark")
        fun look(name: String, prefs: String, pages: Look) {
            rule.runOnIdle { h.prefs.chooseLook(ThemePrefs.read(prefs)); h.prefs.pages.setAll(Looks.pages(pages, true)) }
            rule.waitForIdle()
            shot("look-$name-dark")
        }
        look("cinema", """{"mode":"dark","dark":"onyx","accent":"red","corners":"sharp"}""", Look.Video)
        look("ember", """{"mode":"dark","dark":"ember","density":"compact"}""", Look.Compact)
        look("forest", """{"mode":"dark","dark":"pine"}""", Look.Standard)
    }

    private companion object { const val DIR = "/data/local/tmp/showcase" }
}
