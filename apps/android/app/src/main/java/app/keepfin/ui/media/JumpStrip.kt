package app.keepfin.ui.media

import androidx.compose.foundation.background
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.systemGestureExclusion
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.ProgressBarRangeInfo
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.progressBarRangeInfo
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.setProgress
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp

/** How wide the strip's touch target is; a list beside it leaves this much room. */
val JumpStripWidth = 48.dp

/**
 * The thin strip at the right of a long list: letters for a list by name, months or years for one by date. A tap or a drag
 * along it goes there, with a bubble naming the place. [at] is the place on screen.
 */
@Composable
fun BoxScope.JumpStrip(jumps: List<Jump>, at: Int, onJump: (Jump) -> Unit, modifier: Modifier = Modifier) {
    if (jumps.size < 2) return
    var held by remember { mutableStateOf<Int?>(null) }
    val go by rememberUpdatedState(onJump)
    val now = (held ?: at).coerceIn(0, jumps.lastIndex)
    held?.let { index ->
        Surface(shape = MaterialTheme.shapes.medium, color = MaterialTheme.colorScheme.primary, modifier = Modifier.align(Alignment.CenterEnd).padding(end = JumpStripWidth + 12.dp)) {
            Text(jumps[index].label, style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp).testTag("jump-bubble"))
        }
    }
    Box(modifier.align(Alignment.CenterEnd).padding(vertical = 8.dp).fillMaxHeight(), contentAlignment = Alignment.Center) {
        // only the strip's own height takes the edge swipe away from the system
        Column(
            Modifier.width(JumpStripWidth).heightIn(min = 48.dp).systemGestureExclusion().testTag("jump-strip")
                .semantics {
                    contentDescription = "Jump in the list"
                    stateDescription = jumps[now].label
                    progressBarRangeInfo = ProgressBarRangeInfo(now.toFloat(), 0f..jumps.lastIndex.toFloat(), (jumps.size - 2).coerceAtLeast(0))
                    setProgress { value -> go(jumps[value.toInt().coerceIn(0, jumps.lastIndex)]); true }
                }
                .pointerInput(jumps) {
                    awaitEachGesture {
                        fun place(y: Float) = (y / size.height * jumps.size).toInt().coerceIn(0, jumps.lastIndex)
                        val down = awaitFirstDown()
                        down.consume()
                        held = place(down.position.y).also { go(jumps[it]) }
                        while (true) {
                            val change = awaitPointerEvent().changes.firstOrNull { it.id == down.id } ?: break
                            if (!change.pressed) break
                            change.consume()
                            val next = place(change.position.y)
                            if (next != held) { held = next; go(jumps[next]) }
                        }
                        held = null
                    }
                },
            horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(1.dp, Alignment.CenterVertically),
        ) {
            jumps.forEachIndexed { index, jump ->
                Text(
                    jump.short, style = MaterialTheme.typography.labelSmall, maxLines = 1,
                    color = if (index == now) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = if (index == now) Modifier.background(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.shapes.extraSmall).padding(horizontal = 3.dp) else Modifier,
                )
            }
        }
    }
}
