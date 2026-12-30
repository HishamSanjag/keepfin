package app.keepfin.ui.player

import app.keepfin.ui.theme.Studio
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.LinearProgressIndicator
import androidx.compose.material3.LocalContentColor
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.RectangleShape
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.ui.compose.ContentFrame
import androidx.media3.ui.compose.SURFACE_TYPE_SURFACE_VIEW
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.library.ItemArt
import app.keepfin.ui.library.rememberItem

/**
 * A video that keeps playing while the person moves around the app: a bar above the bottom navigation on every tab. Its picture is the
 * same player's surface as the full screen (never a second player). Tap or drag up opens the full screen; Close is the only way it stops.
 * While a song has taken the player the bar waits with the video's poster and Play brings the video back from where it stopped.
 */
@Composable
fun VideoMiniBar(vm: StudioViewModel) {
    val request = vm.videoMini ?: return
    val ui by vm.player.ui.collectAsStateWithLifecycle()
    val item by rememberItem(vm.lib.browse, request.id)
    val holds = VideoShell.holdsPlayer(request.id, ui.current?.id)
    val density = androidx.compose.ui.platform.LocalDensity.current
    val expandAt = with(density) { 48.dp.toPx() }
    val title = item?.title ?: ui.current?.takeIf { holds }?.title.orEmpty()
    val state = if (!holds) "Paused" else if (ui.playing) "Playing" else "Paused"
    val up = remember { floatArrayOf(0f) }
    Surface(
        Modifier.padding(horizontal = 8.dp, vertical = 6.dp).fillMaxWidth().testTag(TAG),
        shape = MaterialTheme.shapes.large, color = MaterialTheme.colorScheme.surfaceContainerHigh, tonalElevation = 0.dp, shadowElevation = 12.dp,
    ) {
        Column {
            Row(Modifier.fillMaxWidth().height(68.dp).padding(start = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                Row(
                    Modifier.weight(1f).height(68.dp)
                        .pointerInput(Unit) {
                            detectVerticalDragGestures(onDragStart = { up[0] = 0f }, onDragEnd = { if (VideoShell.dragExpands(up[0], expandAt)) vm.expandVideo() }) { _, dy -> up[0] -= dy }
                        }
                        .clickable(role = Role.Button, onClickLabel = "Open the video") { vm.expandVideo() }
                        .semantics(mergeDescendants = true) { contentDescription = "Video, $title, $state" }
                        .testTag("$TAG-open"),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(Modifier.height(54.dp).aspectRatio(16f / 9f).clip(MaterialTheme.shapes.small).background(Studio.media.shade).testTag(VIDEO_SURFACE_TAG)) {
                        val player = vm.player.player
                        val poster = @Composable { item?.let { ItemArt(it, Modifier.fillMaxSize(), RectangleShape) } }
                        if (holds && player != null) ContentFrame(player, Modifier.fillMaxSize(), SURFACE_TYPE_SURFACE_VIEW, ContentScale.Fit, false) { Box(Modifier.fillMaxSize().background(Studio.media.shade)) { poster() } }
                        else poster()
                    }
                    Spacer(Modifier.width(12.dp))
                    Column(Modifier.weight(1f)) {
                        Text(title, style = MaterialTheme.typography.titleSmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        Text(state, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                    }
                }
                IconButton(
                    onClick = { if (holds) vm.player.toggle() else item?.let { vm.playVideo(it, context = request.context); vm.leaveVideo() } },
                    modifier = Modifier.size(48.dp).testTag("$TAG-play"),
                ) { PlayPauseIcon(holds && ui.playing, LocalContentColor.current, if (holds && ui.playing) "Pause" else "Play", size = 24.dp) }
                IconButton(onClick = vm::closeVideo, modifier = Modifier.size(48.dp).testTag("$TAG-close")) {
                    Icon(Icons.Outlined.Close, contentDescription = "Close the video", modifier = Modifier.size(22.dp))
                }
            }
            MiniProgress(vm, holds)
        }
    }
}

/** The thin progress line along the bar's lower edge; only this redraws on a tick. */
@Composable
private fun MiniProgress(vm: StudioViewModel, holds: Boolean) {
    val position by vm.player.position.collectAsStateWithLifecycle()
    val fraction = if (holds && position.durationMs > 0) (position.positionMs.toFloat() / position.durationMs).coerceIn(0f, 1f) else 0f
    LinearProgressIndicator(progress = { fraction }, modifier = Modifier.fillMaxWidth().height(2.dp).testTag("$TAG-progress"), color = MaterialTheme.colorScheme.primary, trackColor = MaterialTheme.colorScheme.onSurface.copy(alpha = .12f), gapSize = 0.dp, drawStopIndicator = {})
}

private const val TAG = "video-mini"
