package app.keepfin.merge

import app.keepfin.core.library.DiffContext
import app.keepfin.core.library.LibCollection
import app.keepfin.core.library.LibItem
import app.keepfin.core.library.LibModel
import app.keepfin.core.library.LibRoutes
import app.keepfin.core.library.LibraryMapping
import app.keepfin.core.library.RecordingObserved
import app.keepfin.folder.FakeFolderAccess
import app.keepfin.folder.FolderLayout
import app.keepfin.folder.KeepfinFolders
import app.keepfin.folder.KeepfinStore
import app.keepfin.folder.OpDraft
import app.keepfin.folder.OpenFolderResult
import app.keepfin.folder.ProfileStore
import app.keepfin.folder.StoreOptions
import app.keepfin.folder.sql.JdbcHost
import app.keepfin.folder.sql.SqlMergeState
import java.io.File
import java.nio.file.Files
import java.security.MessageDigest
import java.util.UUID
import java.util.concurrent.TimeUnit
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test

/** Leave the server: a combine of this library into a new empty library of this phone that takes only the items this phone holds a file for. */
class LeaveServerTest {
    private lateinit var root: File
    private val stores = ArrayList<KeepfinStore>()
    private val sId = "11111111-1111-4111-8111-111111111111"
    private val sReplica = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1"
    private val sActor = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa"
    private val folder = FakeFolderAccess()

    @Before fun setUp() { root = Files.createTempDirectory("keepfin-leave").toFile() }
    @After fun tearDown() { stores.forEach { it.abandon() }; root.deleteRecursively() }

    private fun sha(bytes: ByteArray) = "sha256:" + MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    private fun drafts(id: String, title: String, place: String?, hash: String, size: Long): List<OpDraft> {
        val item = LibItem(id = id, space = "music", kind = "audio", title = title, addedAt = 1_000.0, place = place)
        val ctx = DiffContext(sActor, sReplica, { UUID.randomUUID().toString() }, { 0L }, { emptyList() }, RecordingObserved())
        val model = LibModel(listOf(item), emptyList(), emptyList(), LibRoutes("music", "downloads"))
        val out = LibraryMapping.diff(null, model, ctx).filter { it.kind != "profile.set" }.map { OpDraft(it.kind, it.body) }.toMutableList()
        out.add(1, LibraryMapping.reviseDraft(id, hash, size, emptyList()).let { OpDraft(it.kind, it.body) })
        return out
    }

    @Test fun leavingGivesANewLibraryWithExactlyTheHeldItemsAndMovesNoFile() {
        KeepfinFolders.create(folder, sId, sReplica, "2026-11-22T00:00:00Z")
        val dir = File(root, "dev-s")
        val state = SqlMergeState(File(dir, "state/state.db").path, sId, sReplica, null, JdbcHost())
        val store = KeepfinStore.open(
            StoreOptions(folder = folder, libraryId = sId, actor = sActor, deviceDir = dir, outboxDir = File(dir, "outbox"), newId = { UUID.randomUUID().toString() }, state = state, flushIdleMs = 3_600_000),
        ).get(10, TimeUnit.SECONDS).also { stores += it }

        val ids = mapOf("h1" to UUID.randomUUID().toString(), "h2" to UUID.randomUUID().toString(), "m1" to UUID.randomUUID().toString(), "s1" to UUID.randomUUID().toString())
        val files = mapOf("h1" to ByteArray(300) { (it % 251).toByte() }, "h2" to ByteArray(400) { (it % 241).toByte() })
        folder.mkdirs("Music")
        for ((k, bytes) in files) {
            folder.publish("Music/$k.bin", bytes)
            store.apply(drafts(ids.getValue(k), k, "Music/$k.bin", sha(bytes), bytes.size.toLong())).get(10, TimeUnit.SECONDS)
        }
        // m1 is recorded here but its file is gone; s1 has no placement on this phone at all (only the server holds it)
        store.apply(drafts(ids.getValue("m1"), "m1", "Music/m1.bin", sha(ByteArray(10)), 10)).get(10, TimeUnit.SECONDS)
        store.apply(drafts(ids.getValue("s1"), "s1", null, sha(ByteArray(20)), 20)).get(10, TimeUnit.SECONDS)
        val playlist = LibCollection(UUID.randomUUID().toString(), "Road trip", "playlist", "music", listOf(ids.getValue("h1"), ids.getValue("m1"), ids.getValue("s1"), ids.getValue("h2")))
        val ctx = DiffContext(sActor, sReplica, { UUID.randomUUID().toString() }, { 0L }, { emptyList() }, RecordingObserved())
        val known = listOf("h1" to "Music/h1.bin", "h2" to "Music/h2.bin", "m1" to "Music/m1.bin", "s1" to null).map { (k, p) -> LibItem(id = ids.getValue(k), space = "music", kind = "audio", title = k, addedAt = 1_000.0, place = p) }
        val routes = LibRoutes("music", "downloads")
        val withList = LibraryMapping.diff(LibModel(known, emptyList(), emptyList(), routes), LibModel(known, listOf(playlist), emptyList(), routes), ctx)
        store.apply(withList.filter { it.kind != "profile.set" }.map { OpDraft(it.kind, it.body) }).get(10, TimeUnit.SECONDS)

        assertEquals(4, LibraryReader(store, state, sReplica).collections().single().itemIds.size)
        val onDisk = files.keys.associateWith { folder.read("Music/$it.bin").toList() }
        val profiles = ProfileStore(File(root, "profiles.json"))
        val env = object : MergeEnv {
            override val filesDir: File get() = root
            override val profiles = profiles
            override val sqlHost = JdbcHost()
            override val signer = null
            override fun folder(treeUri: String) = this@LeaveServerTest.folder
            override fun offer(deviceId: String) = null
            override fun currentProfile() = null
            override fun openLibrary() = OpenLibrary(store, state, sReplica, sId, "Mine", FolderLayout(""), dir)
            override fun join(journal: MergeJournal, progress: (String, Int) -> Unit, cancelled: () -> Boolean): JoinOutcome =
                LocalTarget.create(folder, FolderLayout.forLibrary(journal.tLibraryId), journal.tLibraryId, journal.tName)
            override fun peer(journal: MergeJournal): PeerPort? = null
            override fun reopen() {}
            override fun remapOutside(maps: IdMaps) {}
            override fun refusal(): String? = null
            override fun copyRunning() = false
            override fun replayPlays(libraryId: String, plays: List<MergeFence.Play>, maps: IdMaps?) {}
        }
        val tId = UUID.randomUUID().toString()
        val journals = JournalStore(File(root, "merges"))
        val j = MergeJournal(
            mergeId = "leave-1", stage = MergeStage.Planned, peerDeviceId = OWN_DEVICE_ID, keepMine = true, treeUri = "tree", sProfileId = "p1", tProfileId = "p2",
            sLibraryId = sId, sReplicaId = sReplica, sActor = sActor, sName = "Mine", sRecords = "", tLibraryId = tId, tName = "Mine", startedAt = 1, heldOnly = true,
        )
        journals.write(j)
        val done = Combiner(env, journals, { false }) { _, _, _ -> }.run(j.mergeId)

        // the phone is bound to a library with a new id; the old one's records are still where they were
        assertEquals(MergeStage.Active, done.stage)
        val pointer = (KeepfinFolders.open(folder) as OpenFolderResult.Ok).folder
        assertEquals(tId, pointer.libraryId)
        assertNotEquals(sId, pointer.libraryId)
        assertTrue(pointer.libraries.any { it.libraryId == sId && it.role == "previous" })
        assertEquals(tId, profiles.current()!!.libraryId)
        assertTrue(folder.stat(".keepfin/ops") != null)

        // exactly the held items; the playlist keeps only the held entries
        val t = Staging.open(env, folder, done)
        try {
            val items = t.reader.items(t.reader.orderPage("", 100).map { it.second })
            assertEquals(setOf("h1", "h2"), items.map { it.title }.toSet())
            val lists = t.reader.collections()
            assertEquals(1, lists.size)
            assertEquals(items.map { it.id }.toSet(), lists.single().itemIds.toSet())
            assertEquals(2, lists.single().itemIds.size)
        } finally {
            t.close()
        }
        // no file moved or went
        for ((k, bytes) in onDisk) assertEquals(bytes, folder.read("Music/$k.bin").toList())
    }
}
