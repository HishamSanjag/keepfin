package app.keepfin.ui.player

import app.keepfin.ui.theme.Studio
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.ChevronLeft
import androidx.compose.material.icons.outlined.ChevronRight
import androidx.compose.material.icons.outlined.PhotoCamera
import androidx.compose.material3.Button
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.C
import androidx.media3.common.Player
import app.keepfin.ui.library.LibraryViews
import app.keepfin.ui.theme.tabular
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** The selected video track's frame rate, or -1 when the player does not say (the controls then use 30). */
internal fun videoFps(player: Player?): Float {
    val groups = player?.currentTracks?.groups ?: return -1f
    val group = groups.firstOrNull { it.type == C.TRACK_TYPE_VIDEO && it.isSelected && it.length > 0 } ?: return -1f
    return group.getTrackFormat(0).frameRate
}

/** A 48 dp button that steps once on a tap and keeps stepping while it is held. */
@Composable
private fun StepButton(icon: ImageVector, description: String, tag: String, onStep: () -> Unit) {
    val step by rememberUpdatedState(onStep)
    val scope = rememberCoroutineScope()
    Box(
        Modifier.size(48.dp)
            .pointerInput(Unit) {
                detectTapGestures(onPress = {
                    step()
                    val repeat = scope.launch { delay(450); while (true) { step(); delay(70) } }
                    tryAwaitRelease()
                    repeat.cancel()
                })
            }
            .semantics(mergeDescendants = true) { contentDescription = description; role = Role.Button; onClick(description) { step(); true } }
            .testTag(tag),
        contentAlignment = Alignment.Center,
    ) { Icon(icon, contentDescription = null, tint = Studio.media.text) }
}

/** Shown above the controls while paused: frame back, the exact time with frames, frame forward. */
@Composable
internal fun FrameControls(port: PlayerPort, fps: Float, onPoke: () -> Unit, modifier: Modifier = Modifier) {
    val position by port.position.collectAsStateWithLifecycle()
    fun move(direction: Int) {
        val now = port.position.value
        port.seekTo(FrameTime.step(now.positionMs, direction, fps).coerceIn(0L, now.durationMs.takeIf { it > 0 } ?: Long.MAX_VALUE))
        onPoke()
    }
    Row(modifier.clip(RoundedCornerShape(50)).background(Studio.media.shade.copy(alpha = .55f)), verticalAlignment = Alignment.CenterVertically) {
        StepButton(Icons.Outlined.ChevronLeft, "Frame back", "video-frame-back") { move(-1) }
        Text(
            FrameTime.format(position.positionMs, fps), color = Studio.media.text, style = MaterialTheme.typography.titleSmall.tabular(),
            modifier = Modifier.padding(horizontal = 8.dp).testTag("video-frame-time").semantics { stateDescription = "Time with frames" },
        )
        StepButton(Icons.Outlined.ChevronRight, "Frame forward", "video-frame-forward") { move(1) }
    }
}

/** Advanced: speed in fine steps, the A-B loop, save this frame and go to a time. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun AdvancedSheet(
    port: PlayerPort, speed: Float, fps: Float, loop: LoopAB, onLoop: (LoopAB) -> Unit, onSaveFrame: () -> Unit, onFrameByFrame: () -> Unit, onDismiss: () -> Unit,
) {
    val position by port.position.collectAsStateWithLifecycle()
    var time by remember { mutableStateOf("") }
    var bad by remember { mutableStateOf(false) }
    fun goTo() {
        val ms = FrameTime.parse(time, fps)
        if (ms == null) { bad = true; return }
        port.seekTo(ms.coerceAtMost(position.durationMs.takeIf { it > 0 } ?: ms)); onDismiss()
    }
    PlayerSheet("Advanced", "video-advanced-sheet", onDismiss) {
        Column(Modifier.heightIn(max = 620.dp).verticalScroll(rememberScrollState()).padding(horizontal = 24.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("Speed", style = MaterialTheme.typography.labelLarge)
            Text(speedLabel(speed), style = MaterialTheme.typography.headlineSmall.tabular())
            Slider(
                value = speed, onValueChange = { port.setSpeed(FineSpeed.snap(it)) }, valueRange = FineSpeed.MIN..FineSpeed.MAX, steps = 54,
                modifier = Modifier.testTag("video-fine-speed").semantics { stateDescription = "Speed ${speedLabel(speed)}" },
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FineSpeed.PRESETS.forEach { value -> FilterChip(speed == value, { port.setSpeed(value) }, label = { Text(speedLabel(value)) }, modifier = Modifier.heightIn(min = 48.dp).testTag("fine-speed-$value")) }
            }
            Text("Loop A–B", style = MaterialTheme.typography.labelLarge, modifier = Modifier.padding(top = 8.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                OutlinedButton(onClick = { onLoop(loop.withA(position.positionMs)) }, modifier = Modifier.heightIn(min = 48.dp).testTag("loop-a")) {
                    Text(if (loop.a >= 0) "A ${LibraryViews.mmss(loop.a / 1000.0)}" else "Set A")
                }
                OutlinedButton(onClick = { onLoop(loop.withB(position.positionMs)) }, enabled = loop.a >= 0, modifier = Modifier.heightIn(min = 48.dp).testTag("loop-b")) {
                    Text(if (loop.b >= 0) "B ${LibraryViews.mmss(loop.b / 1000.0)}" else "Set B")
                }
                TextButton(onClick = { onLoop(loop.cleared()) }, enabled = loop.a >= 0, modifier = Modifier.heightIn(min = 48.dp).testTag("loop-clear")) { Text("Clear") }
            }
            Text("The loop shows in amber on the seek bar.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedButton(onClick = onFrameByFrame, modifier = Modifier.heightIn(min = 48.dp).testTag("video-frame-by-frame")) { Text("Frame by frame") }
                TextButton(onClick = onSaveFrame, modifier = Modifier.heightIn(min = 48.dp).testTag("video-save-frame")) {
                    Icon(Icons.Outlined.PhotoCamera, null, Modifier.size(18.dp)); Spacer(Modifier.width(8.dp)); Text("Save this frame")
                }
            }
            Text("Go to", style = MaterialTheme.typography.labelLarge)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.Top) {
                OutlinedTextField(
                    value = time, onValueChange = { text -> time = text.filter { it.isDigit() || it == ':' || it == '.' }.take(12); bad = false }, singleLine = true,
                    placeholder = { Text("mm:ss") }, isError = bad, supportingText = if (bad) ({ Text("Enter a time like 1:30") }) else null,
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal, imeAction = ImeAction.Go), keyboardActions = KeyboardActions(onGo = { goTo() }),
                    modifier = Modifier.weight(1f).testTag("video-go-to-field"),
                )
                Button(onClick = ::goTo, modifier = Modifier.heightIn(min = 56.dp).testTag("video-go-to")) { Text("Go") }
            }
            Text("Now ${FrameTime.format(position.positionMs, fps)}", style = MaterialTheme.typography.bodySmall.tabular(), color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.fillMaxWidth())
        }
    }
}
