package app.keepfin.core.copies

import app.keepfin.core.sync.A
import app.keepfin.core.sync.JArr
import app.keepfin.core.sync.JNum
import app.keepfin.core.sync.JStr
import app.keepfin.core.sync.logOf
import app.keepfin.core.sync.op
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class LetGoTest {
    private val content = "sha256:" + "a".repeat(64)
    private val file = InvLine("song.mp3", 100, 1000000)
    private val baseline = BaselineEntry(file.path, "item", "revision", content, Stat(100, 1000000), Stat(100, 1000000), 90000000, 1)
    private fun relation(mode: CopyMode, holds: Boolean) = Rel(
        mode = mode,
        d = listOf(DesiredEntry(file.path, "item", "revision", content, 100, mainHolds = holds)),
        c = listOf(file), l = listOf(baseline),
    )

    @Test fun twoWayLeavesReleasedFilesAlone() {
        val plan = relation(CopyMode.TwoWay, false).plan()
        assertTrue(plan.actions.isEmpty())
        assertTrue(plan.review.isEmpty())
        val changed = Rel(d = listOf(DesiredEntry(file.path, "item", "revision", content, 100, mainHolds = false)), c = listOf(file.copy(mtimeMs = 2000000)), l = listOf(baseline)).plan()
        assertTrue(changed.actions.isEmpty())
        assertTrue(changed.review.isEmpty())
    }

    @Test fun twoWayRestoresARealMissingFile() {
        assertEquals(listOf(ActionKind.RestoreFromCopy), relation(CopyMode.TwoWay, true).plan().actions.map { it.kind })
    }

    @Test fun backupAndMirrorLeaveReleasedFilesAlone() {
        for (mode in listOf(CopyMode.Backup, CopyMode.Mirror)) {
            val plan = relation(mode, false).plan()
            assertTrue(plan.actions.isEmpty())
            assertTrue(plan.review.isEmpty())
        }
    }

    @Test fun explicitDeleteStillRemovesTheMirrorFile() {
        val plan = Rel(mode = CopyMode.Mirror, c = listOf(file), l = listOf(baseline), library = SimpleLibraryFacts(setOf("item"))).plan()
        assertEquals(listOf(ActionKind.RemoveFromCopy), plan.actions.map { it.kind })
        assertEquals(Archive.Trash, plan.actions.single().archive)
    }

    @Test fun desiredSetMarksPathsBorrowedFromAnotherReplica() {
        val item = "00000000-0000-4000-8000-000000000001"
        val other = "00000000-0000-4000-8000-000000000002"
        val state = logOf(listOf(
            op(A, 1, 1, "item.add", "item" to JStr(item)),
            op(A, 2, 2, "item.place", "item" to JStr(item), "place" to JStr(other), "path" to JStr(file.path)),
            op(A, 3, 3, "item.revise", "item" to JStr(item), "content" to JStr(content), "size" to JNum(100), "parents" to JArr(emptyList())),
        )).state
        assertTrue(desiredSetFrom(state, "this-device", Holds(all = true)).entries.isEmpty())
        val borrowed = desiredSetFrom(state, "this-device", Holds(all = true), anyPlacement = true).entries.single()
        assertEquals(false, borrowed.mainHolds)
        assertTrue(desiredSetFrom(state, other, Holds(all = true)).entries.single().mainHolds)
    }

}
