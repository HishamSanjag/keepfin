package app.keepfin.ui.player

/**
 * Where the one playing video is shown (dev-docs/plans/VIDEO-PLAYER-MINI.md): Full, the bar above the navigation (Mini), or the system's
 * picture-in-picture window. The video itself is never duplicated: only this decides which surface holds it.
 * Picture-in-picture does not change [mini], so coming back to the app returns to the mode the video came from.
 */
data class VideoShell(val mini: Boolean = false, val pip: Boolean = false) {
    /** The full screen draws the picture: in Full, and while the system window shows the app (whatever mode it came from). */
    val showsFull: Boolean get() = pip || !mini
    val showsMini: Boolean get() = mini && !pip

    /** Back from Full while a video plays (or is paused): the video goes on in the bar. */
    fun minimise() = copy(mini = true)
    fun expand() = copy(mini = false)
    fun enterPip() = copy(pip = true)
    /** "Back to tab" or the system's expand: the same mode, still playing. */
    fun pipExpanded() = copy(pip = false)
    /** The window was closed: the video is paused and waits in the bar. */
    fun pipDismissed() = copy(pip = false, mini = true)

    companion object {
        /** A song's music video and a video kept as a song have their own way back (to the song); only library videos go to Mini. */
        fun canMini(request: app.keepfin.ui.library.VideoRequest) = !request.musicVideo && !request.fromPlayer

        /** The bar plays the video itself only while the player still holds it; otherwise (a song replaced it) it shows the poster. */
        fun holdsPlayer(requestId: String, currentId: String?) = currentId == requestId

        /** A downward drag in the middle of the full screen minimises it once it is long enough. */
        fun dragMinimises(totalDownPx: Float, thresholdPx: Float) = totalDownPx >= thresholdPx

        /** A drag up on the bar expands it. */
        fun dragExpands(totalUpPx: Float, thresholdPx: Float) = totalUpPx >= thresholdPx
    }
}
