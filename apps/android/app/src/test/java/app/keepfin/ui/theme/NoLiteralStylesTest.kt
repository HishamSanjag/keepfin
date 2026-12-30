package app.keepfin.ui.theme

import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

/** Screens take colours and text sizes from the theme, never from numbers of their own. */
class NoLiteralStylesTest {
    private val literal = Regex("""Color\(0x|Color\.(White|Black|Gray|DarkGray|LightGray|Red|Green|Blue|Yellow|Cyan|Magenta)\b|\b\d+(\.\d+)?f?\.sp\b""")

    /** Brand marks keep their own colours; the theme is where the numbers live. */
    private fun allowed(path: String) = path.startsWith("theme/") || path == "settings/ProviderMarks.kt"

    @Test fun noScreenWritesItsOwnColourOrTextSize() {
        val root = File("src/main/java/app/keepfin/ui")
        assertTrue("run from the app module: ${root.absolutePath}", root.isDirectory)
        val found = root.walkTopDown().filter { it.extension == "kt" }.flatMap { file ->
            val path = file.relativeTo(root).invariantSeparatorsPath
            if (allowed(path)) emptySequence()
            else file.readLines().asSequence().withIndex().filter { literal.containsMatchIn(it.value) }.map { "$path:${it.index + 1}" }
        }.toList()
        assertEquals("use MaterialTheme, Studio.colors, Studio.media or a style in Type.kt", emptyList<String>(), found)
    }
}
