package app.keepfin

/** The opt-in test edition (-PkeepfinTest) installs next to the real app, so every shared public folder name carries its own suffix. */
object AppEdition {
    val test: Boolean = BuildConfig.TEST_EDITION
    /** "Keepfin" for the real app, "Keepfin Test" for the test edition: the public/SAF folder name stem. */
    val folder: String = if (test) "Keepfin Test" else "Keepfin"
    /** [suffix] such as "Music" gives "Keepfin Music" or "Keepfin Test Music". */
    fun folder(suffix: String): String = "$folder $suffix"
}
