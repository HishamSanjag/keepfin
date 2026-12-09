package app.keepfin.ui.player

/** The A-B loop: both ends in ms, -1 when not set. B only exists after A and later than it. */
internal data class LoopAB(val a: Long = -1L, val b: Long = -1L) {
    val active: Boolean get() = a >= 0 && b > a

    /** Setting A drops a B that is no longer after it. */
    fun withA(positionMs: Long): LoopAB = LoopAB(positionMs, if (b > positionMs) b else -1L)

    /** B needs an A and must be later than it; otherwise nothing changes. */
    fun withB(positionMs: Long): LoopAB = if (a >= 0 && positionMs > a) LoopAB(a, positionMs) else this

    fun cleared(): LoopAB = LoopAB()

    /** Where to jump when playback has reached [positionMs], or null when it is still inside (or there is no loop). */
    fun jumpFor(positionMs: Long): Long? = if (active && positionMs >= b) a else null
}

/** Frame stepping and the exact time shown while paused (mm:ss.ff). */
internal object FrameTime {
    const val DEFAULT_FPS = 30f

    /** A usable frame rate: the video's when known and sane, else 30. */
    fun fpsOrDefault(fps: Float): Float = if (fps.isFinite() && fps in 1f..240f) fps else DEFAULT_FPS

    /** One frame back or forward on the frame grid (as on Windows): whole milliseconds cannot hold 1/30 s, so steps of stepMs drift and stall. */
    fun step(ms: Long, direction: Int, fps: Float): Long {
        val rate = fpsOrDefault(fps).toDouble()
        val index = Math.round(ms.coerceAtLeast(0L) * rate / 1000.0) + direction
        return Math.ceil(index.coerceAtLeast(0L) * 1000.0 / rate).toLong()
    }

    /** "01:24.18": minutes, seconds and the frame inside the second; "1:02:03.05" from an hour on. */
    fun format(ms: Long, fps: Float): String {
        val rate = fpsOrDefault(fps)
        val t = ms.coerceAtLeast(0L)
        // the small tolerance keeps a frame's start (33 ms at 30 fps is 0.99 of a frame) on that frame, like Windows
        val frame = ((t % 1000) * rate / 1000.0 + 0.05).toInt().coerceAtMost(Math.ceil(rate.toDouble()).toInt() - 1)
        val total = t / 1000
        val h = total / 3600; val m = (total / 60) % 60; val s = total % 60
        val ff = "%02d".format(frame)
        return if (h > 0) "%d:%02d:%02d.%s".format(h, m, s, ff) else "%02d:%02d.%s".format(m, s, ff)
    }

    /** "1:30", "90", "1:02:03" or with ".ff" frames ("1:30.12") to milliseconds; null when it is not a time. */
    fun parse(text: String, fps: Float): Long? {
        val clean = text.trim()
        if (clean.isEmpty() || clean.any { !(it.isDigit() || it == ':' || it == '.') }) return null
        val frames = if ('.' in clean) clean.substringAfter('.') else ""
        if ('.' in clean && (frames.isEmpty() || '.' in frames || ':' in frames)) return null
        val parts = clean.substringBefore('.').split(':')
        if (parts.size > 3 || parts.any { it.isEmpty() || it.length > 6 }) return null
        val numbers = parts.map { it.toLong() }
        if (numbers.size > 1 && numbers.drop(1).any { it > 59 }) return null
        val seconds = numbers.fold(0L) { acc, n -> acc * 60 + n }
        val frameMs = if (frames.isEmpty()) 0L else Math.round(frames.toLong() * 1000.0 / fpsOrDefault(fps))
        return seconds * 1000 + frameMs
    }
}

/** The fine speed steps of the Advanced sheet. */
internal object FineSpeed {
    const val MIN = 0.25f
    const val MAX = 3f
    val PRESETS = listOf(0.5f, 0.75f, 1f, 1.25f, 1.5f, 2f, 3f)

    /** The nearest 0.05 step inside the range. */
    fun snap(value: Float): Float = (Math.round(value.coerceIn(MIN, MAX) * 20) / 20f)
}
