package app.keepfin.core.places

import app.keepfin.core.spaces.PlaceStatus
import app.keepfin.core.spaces.WhereWords
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class PlacesTest {
    private val pc = "this PC"
    private fun line(i: PlaceInput) = ItemPlaces.line(ItemPlaces.itemPlace(i), pc)
    private fun acts(i: PlaceInput, kept: Boolean = false) = ItemActions.itemActions(ActionInput(i, kept), pc).associateBy { it.id }
    private val desk = OtherHolder("Desk PC", "device", reachable = true, playable = true)

    @Test fun hereIsOnThisDeviceWhenAnotherPlaceHoldsIt() {
        assertEquals("On this PC", line(PlaceInput(true, serverHolds = true)))
        assertEquals(CardMark.None, ItemPlaces.mark(ItemPlaces.itemPlace(PlaceInput(true, serverHolds = true))))
    }

    @Test fun hereAndNowhereElseIsOnlyHere() {
        assertEquals("Only on this PC", line(PlaceInput(true)))
        assertEquals("Only on this PC · no room on the server", line(PlaceInput(true, noRoomOnServer = true)))
        assertEquals(CardMark.UpArrow, ItemPlaces.mark(ItemPlaces.itemPlace(PlaceInput(true))))
    }

    @Test fun serverWhenReachableThenDevicesThenUnreachable() {
        assertEquals("On your server", line(PlaceInput(false, serverHolds = true, serverReachable = true, others = listOf(desk))))
        assertEquals("On Desk PC", line(PlaceInput(false, serverHolds = true, serverReachable = false, others = listOf(desk))))
        val off = PlaceInput(false, serverHolds = true)
        assertEquals("On your server · connect to play", line(off))
        assertEquals("Server off", ItemPlaces.reasonWords(ItemPlaces.itemPlace(off)))
        assertEquals(CardMark.Dimmed, ItemPlaces.mark(ItemPlaces.itemPlace(off)))
        val away = PlaceInput(false, others = listOf(OtherHolder("Pixel", "device", reachable = false, playable = true)))
        assertEquals("On Pixel · connect to play", line(away))
        assertEquals("Not reachable", ItemPlaces.reasonWords(ItemPlaces.itemPlace(away)))
    }

    @Test fun aHolderThatDoesNotPlayIsNamedAndDoesNotPlay() {
        val i = PlaceInput(false, others = listOf(OtherHolder("Pixel", "device", true, false)))
        assertEquals("On Pixel (playing from it is off)", line(i))
        assertFalse(ItemPlaces.itemPlace(i).plays)
        val cloud = PlaceInput(false, others = listOf(OtherHolder("Google Drive", "cloud", true, false)))
        assertEquals("On Google Drive (it keeps a copy but does not play it)", line(cloud))
    }

    @Test fun comingAndMissing() {
        assertEquals("Coming to this PC · 40%", line(PlaceInput(false, comingProgress = 40, serverHolds = true)))
        assertEquals("Coming to this PC", line(PlaceInput(false, comingProgress = -1, serverHolds = true)))
        assertTrue(ItemPlaces.itemPlace(PlaceInput(false, comingProgress = 5, serverHolds = true)).plays)
        assertEquals("File missing", line(PlaceInput(false, missingHere = true)))
        assertEquals(CardMark.Warning, ItemPlaces.mark(ItemPlaces.itemPlace(PlaceInput(false, missingHere = true))))
        // the file is gone here but the server holds it: it is on the server
        assertEquals("On your server", line(PlaceInput(false, missingHere = true, serverHolds = true, serverReachable = true)))
    }

    @Test fun removeOnlyWhenAnotherPlaceHoldsIt() {
        val only = acts(PlaceInput(true))
        assertFalse(only.getValue("remove").enabled)
        assertEquals("This is the only copy. It stays until another place holds it.", only.getValue("remove").reason)
        assertTrue(acts(PlaceInput(true, serverHolds = true)).getValue("remove").enabled)
        val kept = acts(PlaceInput(true, serverHolds = true), kept = true)
        assertFalse(kept.getValue("remove").enabled)
        assertEquals("Stop keeping on this PC", kept.getValue("keep").label)
        assertEquals("It is not on this PC.", acts(PlaceInput(false, serverHolds = true)).getValue("remove").reason)
    }

    @Test fun getOnlyFromTheServerWhenItAnswers() {
        assertTrue(acts(PlaceInput(false, serverHolds = true, serverReachable = true)).getValue("get").enabled)
        assertEquals("Your server cannot be reached right now.", acts(PlaceInput(false, serverHolds = true)).getValue("get").reason)
        // a paired device plays its own file; only the server sends one here
        assertEquals("Only files on your server can be brought here.", acts(PlaceInput(false, others = listOf(desk))).getValue("get").reason)
        assertEquals("Only files on your server can be brought here.", acts(PlaceInput(false, serverReachable = true, others = listOf(desk))).getValue("get").reason)
        assertEquals("Already on this PC.", acts(PlaceInput(true, serverHolds = true, serverReachable = true)).getValue("get").reason)
        assertEquals("No other place holds it.", acts(PlaceInput(false, missingHere = true)).getValue("get").reason)
        assertEquals("Already on its way.", acts(PlaceInput(false, comingProgress = 1, serverHolds = true, serverReachable = true)).getValue("get").reason)
    }

    @Test fun keepNeedsAServer() {
        val alone = acts(PlaceInput(true)).getValue("keep")
        assertFalse(alone.enabled)
        assertEquals("Without a server, nothing is removed from this PC by itself.", alone.reason)
        assertTrue(acts(PlaceInput(true, withServer = true)).getValue("keep").enabled)
        assertFalse(acts(PlaceInput(true, others = listOf(desk))).getValue("keep").enabled)
    }

    @Test fun playKeepDeleteWhere() {
        val off = acts(PlaceInput(false, serverHolds = true))
        assertFalse(off.getValue("play").enabled)
        assertEquals("Connect to play: your server cannot be reached.", off.getValue("play").reason)
        assertFalse(off.getValue("keep").enabled)
        assertTrue(off.getValue("delete").enabled && off.getValue("where").enabled)
        assertEquals(listOf("play", "keep", "get", "remove", "delete", "where"), ItemActions.itemActions(ActionInput(PlaceInput(true)), pc).map { it.id })
        assertEquals("Where is it?", off.getValue("where").label)
        assertEquals("Keep on this phone", ItemActions.itemActions(ActionInput(PlaceInput(true)), "this phone")[1].label)
        assertEquals("The file is missing.", acts(PlaceInput(false, missingHere = true)).getValue("play").reason)
        assertNull(acts(PlaceInput(true)).getValue("play").reason)
    }

    @Test fun freeUpWords() {
        assertEquals("Free up space on this PC", FreeUpWords.button(pc))
        assertEquals("Frees 12.4 GB. Files stay on your server and your other places.", FreeUpWords.confirm(13_314_398_618L, true))
        assertEquals("Frees 3.0 KB. Files stay on your other places.", FreeUpWords.confirm(3072, false))
        assertEquals("Nothing to free: every file here is the only copy", FreeUpWords.NOTHING)
        assertEquals("Freed 1.0 GB from 1 file.", FreeUpWords.done(1_073_741_824L, 1))
    }

    @Test fun vocabulary() {
        assertEquals("Keep on this phone", Vocabulary.keepOn("this phone"))
        assertEquals("Only on this PC", Vocabulary.onlyOn(pc))
        assertEquals("From this PC's Music folder", Vocabulary.deviceMusic(pc))
        assertEquals("Server off", Vocabulary.SERVER_OFF)
        assertEquals("Keep a copy here", Vocabulary.KEEP_COPY_HERE)
    }

    @Test fun serverRowAndSignInState() {
        assertEquals("Your server", WhereWords.SERVER_NAME)
        assertEquals("Everything", WhereWords.SERVER_HOLDS)
        assertEquals("up to date · 2 min ago", WhereWords.serverState(true, 1_000_000L - 120_000L, 1_000_000L))
        assertEquals("off · last seen 5 min ago", WhereWords.serverState(false, 1_000_000L - 300_000L, 1_000_000L))
        assertEquals("off", WhereWords.serverState(false, null, 0))
        assertEquals("sign in again", WhereWords.state(PlaceStatus("signIn"), true, 0))
    }

    @Test fun serverBackupRows() {
        val now = 100_000_000L
        assertEquals("Backup on your server", WhereWords.backupName(false))
        assertEquals("Mirror on your server", WhereWords.backupName(true))
        assertEquals("backing up", WhereWords.backupState(now - 3_600_000L, true, true, now))
        assertEquals("last backup failed · 1 h ago", WhereWords.backupState(now - 3_600_000L, true, false, now))
        assertEquals("backed up 2 min ago", WhereWords.backupState(now - 120_000L, false, false, now))
        assertEquals("not backed up yet", WhereWords.backupState(null, false, false, now))
    }
}
