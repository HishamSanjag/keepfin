package app.keepfin.ui.player

import android.app.PictureInPictureParams
import android.content.pm.PackageManager
import android.os.Build
import android.util.Rational
import androidx.activity.ComponentActivity
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.compositionLocalOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.ui.StudioViewModel

/** The system's picture-in-picture window, for the Full screen and the Mini bar alike. */
class VideoPip(val supported: Boolean, val enter: () -> Unit)

/** Test hook: the tag of the one video surface in whichever mode shows it, and how many times the full screen was ever started. */
const val VIDEO_SURFACE_TAG = "video-surface"

object PlayerProbe { @Volatile var screens = 0 }

val LocalVideoPip =compositionLocalOf { VideoPip(false) {} }

/**
 * Lives as long as a video is open, in any mode: it owns picture-in-picture and what leaving the app does, and draws the full screen
 * when the video is in Full (or in the system window). The Mini bar is drawn by [VideoMiniBar] in the bottom navigation column.
 */
@Composable
fun VideoHost(vm: StudioViewModel) {
    if (vm.video == null) return
    val pip = rememberVideoPip(vm)
    CompositionLocalProvider(LocalVideoPip provides pip) { vm.videoFull?.let { VideoPlayerScreen(vm, it) } }
}

@Composable
private fun rememberVideoPip(vm: StudioViewModel): VideoPip {
    val context = LocalContext.current
    val activity = remember(context) { context.findActivity() }
    val port = vm.player
    val ui by port.ui.collectAsStateWithLifecycle()
    val tracks by port.tracks.collectAsStateWithLifecycle()
    val supported = remember { context.packageManager.hasSystemFeature(PackageManager.FEATURE_PICTURE_IN_PICTURE) }
    val exitedAt = remember { longArrayOf(0L) }

    fun params(auto: Boolean): PictureInPictureParams {
        val w = tracks.videoWidth.takeIf { it > 0 } ?: 16
        val h = tracks.videoHeight.takeIf { it > 0 } ?: 9
        val ratio = (w.toFloat() / h).coerceIn(0.5f, 2.2f)
        return PictureInPictureParams.Builder().setAspectRatio(Rational((ratio * 1000).toInt(), 1000)).apply { if (Build.VERSION.SDK_INT >= 31) setAutoEnterEnabled(auto) }.build()
    }
    fun enter() { if (supported) try { activity?.enterPictureInPictureMode(params(false)) } catch (_: Exception) { vm.say("Picture-in-picture isn't available right now.") } }

    // On demand, and automatically when the person leaves to the home screen while the video (not a song that replaced it) plays.
    val videoPlays = ui.playing && VideoShell.holdsPlayer(vm.video?.id.orEmpty(), ui.current?.id)
    DisposableEffect(videoPlays, tracks.videoWidth, tracks.videoHeight) {
        val component = activity as? ComponentActivity
        val leave = Runnable { if (videoPlays) enter() }
        // a window that refuses picture-in-picture (some multi-window modes, a host without it) throws: the player goes on without it
        if (supported && Build.VERSION.SDK_INT >= 31) runCatching { activity?.setPictureInPictureParams(params(videoPlays)) }
        else if (supported) component?.addOnUserLeaveHintListener(leave)
        val listener = androidx.core.util.Consumer<androidx.core.app.PictureInPictureModeChangedInfo> { info ->
            if (info.isInPictureInPictureMode) vm.setVideoPip(true)
            else {
                exitedAt[0] = System.currentTimeMillis()
                // still on screen: "Back to tab"; the app already stopped: the window was closed
                vm.setVideoPip(false, dismissed = component?.lifecycle?.currentState?.isAtLeast(Lifecycle.State.STARTED) != true)
            }
        }
        component?.addOnPictureInPictureModeChangedListener(listener)
        onDispose {
            if (supported && Build.VERSION.SDK_INT >= 31) runCatching { activity?.setPictureInPictureParams(PictureInPictureParams.Builder().setAutoEnterEnabled(false).build()) }
            else component?.removeOnUserLeaveHintListener(leave)
            component?.removeOnPictureInPictureModeChangedListener(listener)
        }
    }
    // Leaving the app pauses the video; a picture-in-picture window that was just closed leaves it waiting in the bar.
    LifecycleEventEffect(Lifecycle.Event.ON_STOP) {
        // only a video that holds the player pauses: a song that replaced it plays on
        if (VideoShell.holdsPlayer(vm.video?.id.orEmpty(), port.ui.value.current?.id)) port.pause()
        if (vm.videoShell.pip || System.currentTimeMillis() - exitedAt[0] < 1_000) vm.setVideoPip(false, dismissed = true)
    }
    return VideoPip(supported) { enter() }
}
