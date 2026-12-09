package app.keepfin.where

import app.keepfin.folder.sql.WhereHolding
import app.keepfin.server.ServerBackup
import app.keepfin.server.ServerBackups
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The server's backups as places in Where your files are, and the reading of the server's answer. */
class WhereBackupsTest {
    private val now = 1_800_000_000_000L
    private val hour = 3_600_000L

    private fun build(backups: List<ServerBackup>) = WhereCompose.build(
        WhereInputs(
            "me", "lib", 10, listOf(WhereHolding("me", emptySet(), 10, 100)), emptyList(), emptyList(), emptyMap(), emptyList(), emptyList(), emptyList(), now,
            server = ServerFacts(true, now, 100, backups),
        ),
    ).places

    @Test fun backupsComeRightAfterTheServer() {
        val places = build(listOf(ServerBackup("a", false, now - hour, files = 7), ServerBackup("b", true, null)))
        assertEquals(listOf("this", "server", "server-backup:a", "server-backup:b"), places.map { it.id })
        assertEquals("Backup on your server", places[2].name)
        assertEquals("Everything", places[2].holds)
        assertEquals("backed up 1 h ago", places[2].state)
        assertEquals("Mirror on your server", places[3].name)
        assertEquals("not backed up yet", places[3].state)
        assertEquals(0L, places[3].bytes)
        // no size of its own: the row shows the file count once it ran, as on Windows
        assertEquals(0L, places[2].bytes)
        assertEquals("7 files · backed up 1 h ago", places[2].sizeAndState)
        assertEquals("not backed up yet", places[3].sizeAndState)
    }

    @Test fun failedAndRunningWords() {
        val places = build(listOf(ServerBackup("a", false, now - hour, problem = true), ServerBackup("b", false, now, running = true)))
        assertEquals("last backup failed · 1 h ago", places[2].state)
        assertEquals("backing up", places[3].state)
    }

    @Test fun readsTheAnswer() {
        val got = ServerBackups.parse("""{"backups":[{"id":"x","mode":"mirror","lastRun":5,"problem":true,"files":12},{"id":"y","mode":"backup","running":true},{"id":"z","mode":"other"},{"mode":"backup"}]}""")!!
        assertEquals(listOf(ServerBackup("x", true, 5L, problem = true, files = 12L), ServerBackup("y", false, null, running = true)), got)
        assertEquals(emptyList<ServerBackup>(), ServerBackups.parse("""{"backups":[]}"""))
        assertNull(ServerBackups.parse("""{"nope":1}"""))
        assertNull(ServerBackups.parse("not json"))
    }
}
