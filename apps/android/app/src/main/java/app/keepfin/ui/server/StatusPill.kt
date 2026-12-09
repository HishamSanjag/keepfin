package app.keepfin.ui.server

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import app.keepfin.core.places.LinkWords
import kotlinx.coroutines.delay

// The status pill of the phone: a small line under the tab's title, shown only while something is not normal (server off, syncing,
// paused, sign in again, removed), as the pill in the middle of the Windows bar. It fits in the height the title bar already has, so
// nothing moves when it appears. Tapping it opens the same sheet as the picture (the picture stays the 48 dp way in). The words and when
// it shows come from the shared core.

object StatusPillTags {
    const val PILL = "status-pill"
}

@Composable
internal fun StatusPill(view: LinkView, dot: Color, onClick: () -> Unit) {
    // a quick sync never shows the pill
    var slowSync by remember { mutableStateOf(false) }
    LaunchedEffect(view.kind) {
        slowSync = false
        if (view.kind == "syncing") { delay(LinkWords.PILL_SYNC_DELAY_MS); slowSync = true }
    }
    val words = view.pill?.takeUnless { view.kind == "syncing" && !slowSync } ?: return
    Row(
        Modifier.height(20.dp).clip(CircleShape).clickable(role = Role.Button, onClick = onClick).padding(end = 6.dp)
            .testTag(StatusPillTags.PILL).semantics { contentDescription = "$words. Server status"; liveRegion = LiveRegionMode.Polite },
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(8.dp).background(dot, CircleShape))
        Text(words, style = MaterialTheme.typography.labelLarge, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
