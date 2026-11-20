package app.keepfin.folder.sql

import app.keepfin.core.copies.AutoKeep
import app.keepfin.core.copies.Holds
import app.keepfin.core.copies.Tier
import app.keepfin.core.sync.JArr
import app.keepfin.core.sync.JNum
import app.keepfin.core.sync.JObj
import app.keepfin.core.sync.JStr
import app.keepfin.folder.FakeFolderAccess
import app.keepfin.folder.KeepfinStore
import app.keepfin.folder.OpDraft
import app.keepfin.folder.StoreOptions
import java.io.File
import org.json.JSONObject
import java.nio.file.Files
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Before
import org.junit.Test

/** The two tiers of what a device keeps, read from the SQL state: the always tier (chosen items) and the automatic tier up to a cap. */
class CopiesSqlKeepTest {
    private val library = "11111111-1111-4111-8111-111111111111"
    private val actor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    private val replica = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1"
    private val other = "b2b2b2b2-b2b2-4b2b-8b2b-b2b2b2b2b2b2"
    private val day = 86_400_000L
    private val now = 1_800_000_000_000L
    private lateinit var root: File
    private var store: KeepfinStore? = null
    private var ids = 0
    private var clock = 1_700_000_000_000L

    @Before fun setUp() { root = Files.createTempDirectory("keepfin-keep").toFile() }

    @After fun tearDown() {
        store?.abandon()
        root.deleteRecursively()
    }

    private fun item(n: Int) = "%08x-0000-4000-8000-000000000000".format(n)
    private fun content(n: Int) = "sha256:" + "%064x".format(n)
    private fun draft(kind: String, vararg body: Pair<String, app.keepfin.core.sync.Jv>) = OpDraft(kind, linkedMapOf(*body))

    /** An item of 100 + n bytes, placed by [placedBy] at `Music/Song n.mp3`, played at [playedAt] when given. */
    private fun add(n: Int, placedBy: String? = replica, playedAt: Long? = null): List<OpDraft> {
        val fields = linkedMapOf<String, app.keepfin.core.sync.Jv>("space" to JStr("Music"), "media" to JStr("audio"), "title" to JStr("Song $n"))
        playedAt?.let { fields["lastPlayedAt"] = JNum(it) }
        val out = ArrayList<OpDraft>()
        out += draft("item.add", "item" to JStr(item(n)), "fields" to JObj(fields))
        placedBy?.let { out += draft("item.place", "item" to JStr(item(n)), "place" to JStr(it), "path" to JStr("Music/Song $n.mp3")) }
        out += draft("item.revise", "item" to JStr(item(n)), "content" to JStr(content(n)), "size" to JNum(100L + n), "parents" to JArr(emptyList()))
        return out
    }

    private fun query(drafts: List<OpDraft>): CopiesSql {
        val dir = File(root, "dev")
        val state = SqlMergeState(File(dir, "state.db").path, library, replica, null, JdbcHost())
        val s = KeepfinStore.open(
            StoreOptions(folder = FakeFolderAccess(), libraryId = library, actor = actor, deviceDir = dir, outboxDir = File(dir, "outbox"), newId = { "00000000-0000-4000-8000-%012d".format(++ids) }, now = { clock++ }, flushIdleMs = 3_600_000, state = state),
        ).get(10, TimeUnit.SECONDS)
        store = s
        s.apply(drafts).get(10, TimeUnit.SECONDS)
        val reader = IndexReader(state.statePath, { state.epoch }) { JdbcHost().open(it) }
        return CopiesSql(reader::rows)
    }

    @Test fun aDeletedItemsPlacementOfThisDeviceIsListedForTheTrash() {
        query(add(1) + add(2) + add(3, placedBy = other))
        val s = store!!
        for (n in listOf(1, 3)) {
            val o = s.observed(items = listOf(item(n))).get(10, TimeUnit.SECONDS).items.getValue(item(n))
            s.apply(listOf(draft("item.delete", "item" to JStr(item(n)), "observedTags" to JArr(o.tags.map { JStr(it.toString()) }), "observedHeads" to JArr(o.heads.map { JStr(it.toString()) })))).get(10, TimeUnit.SECONDS)
        }
        val state = SqlMergeState(File(root, "dev/state.db").path, library, replica, null, JdbcHost())
        val reader = IndexReader(state.statePath, { state.epoch }) { JdbcHost().open(it) }
        // only item 1: deleted and placed by this replica (2 is present; 3 was placed by another replica)
        val rows = CopiesSql(reader::rows).placedDeleted(replica)
        assertEquals(listOf(item(1) to "Music/Song 1.mp3"), rows.map { it.id to it.path })
        assertEquals("Song 1", CopiesSql(reader::rows).deletedRecords(listOf(item(1)), replica).getValue(item(1)).title)
        assertEquals(content(1), rows.single().content)
        assertEquals(101L, rows.single().size)
        reader.close()
    }

    @Test fun theAutomaticTierKeepsDownloadedHereFavouritesAndRecentPlaysUpToTheCap() {
        val q = query(
            add(1, playedAt = now - 2 * day) + add(2, playedAt = now - 90 * day) + add(3) + add(4, playedAt = now - 1 * day) + add(5) +
                draft("set.add", "set" to JStr("favourites"), "element" to JStr(item(3))).let { listOf(it) },
        )
        val keep = KeepContext(downloadedHere = setOf(item(5)), nowMs = now)
        val entries = q.desiredEntries(replica, Holds(auto = AutoKeep(capBytes = 10_000, sinceDays = 30)), keep = keep).toList()
        // downloaded here first, then the favourite, then the recent plays (most recent first); item 2 is too old
        assertEquals(setOf(item(5), item(3), item(4), item(1)), entries.map { it.itemId }.toSet())
        assertEquals(setOf(Tier.Auto), entries.map { it.tier }.toSet())
        // a cap that fits only the first two (105 + 103 = 208) keeps exactly those
        val small = q.desiredEntries(replica, Holds(auto = AutoKeep(capBytes = 210, sinceDays = 30)), keep = keep).map { it.itemId }.toList()
        assertEquals(listOf(item(5), item(3)), small)
        // without a keep context the automatic tier is off, as it is for every older caller
        assertEquals(emptyList<String>(), q.desiredEntries(replica, Holds(auto = AutoKeep(10_000, 30))).map { it.itemId }.toList())
    }

    @Test fun chosenItemsAreTheAlwaysTierAndNeverCountedAgainstTheCap() {
        val q = query(add(1, playedAt = now - day) + add(2, playedAt = now - day))
        val keep = KeepContext(nowMs = now)
        val entries = q.desiredEntries(replica, Holds(items = setOf(item(1)), auto = AutoKeep(capBytes = 102, sinceDays = 30)), keep = keep).toList()
        assertEquals(mapOf(item(1) to Tier.Always, item(2) to Tier.Auto), entries.associate { it.itemId to it.tier })
    }

    @Test fun anItemThisDeviceDidNotPlaceTakesAnotherReplicasPathOnlyWhenAsked() {
        val q = query(add(1, placedBy = other))
        val holds = Holds(all = true)
        assertEquals(emptyList<String>(), q.desiredEntries(replica, holds).map { it.path }.toList())
        assertEquals(listOf("Music/Song 1.mp3"), q.desiredEntries(replica, holds, keep = KeepContext(nowMs = now, anyPlacement = true)).map { it.path }.toList())
    }

    @Test fun placedFilesAreTheItemsThisDeviceHolds() {
        val q = query(add(1, playedAt = now) + add(2, placedBy = other))
        val held = q.placedFiles(replica)
        assertEquals(listOf(item(1)), held.map { it.id })
        assertEquals("Music/Song 1.mp3", held.single().path)
        assertEquals(content(1), held.single().content)
        assertEquals(101L, held.single().size)
        assertEquals(now, held.single().lastPlayedAtMs)
        assertEquals("Music", held.single().space)
    }
}
