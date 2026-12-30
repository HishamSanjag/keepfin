package app.keepfin.ui.home

import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import app.keepfin.core.layout.CardKind
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.library.artModel
import app.keepfin.ui.library.ArtTile
import app.keepfin.ui.library.LibraryRoute
import app.keepfin.LibraryItemKind
import app.keepfin.ui.media.Entry
import app.keepfin.ui.media.SectionSpec
import app.keepfin.ui.media.CardActions
import app.keepfin.ui.media.CardMarks
import app.keepfin.ui.media.MediaCard
import app.keepfin.ui.media.MixArt
import app.keepfin.ui.media.SectionHead

private const val TITLE = "Made from your listening"

@Composable
private fun EmptyCard(title: String, body: String, modifier: Modifier = Modifier) {
    val colors = MaterialTheme.colorScheme
    Column(
        modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp).clip(MaterialTheme.shapes.large).border(1.dp, colors.outlineVariant, MaterialTheme.shapes.large).padding(16.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(title, style = MaterialTheme.typography.bodyLarge, fontWeight = FontWeight.SemiBold)
        Text(body, style = MaterialTheme.typography.bodyMedium, color = colors.onSurfaceVariant)
    }
}

/**
 * Home's "Made from your listening": mix cards built from the person's own plays, nothing leaves the device. With no mixes yet it explains
 * how they appear, when [explainEmpty] (the Videos and Photos chips and a brand-new library say nothing).
 */
internal fun mixesSection(vm: StudioViewModel, mixes: List<HomeMix>, explainEmpty: Boolean) = SectionSpec(
    "mixes", TITLE, CardKind.Mix, mixes.map { mixEntry(vm, it) }, SectionHead(modifier = Modifier.testTag(UiTags.HOME_MIXES)),
    whole = if (mixes.isNotEmpty() || !explainEmpty) null else ({
        EmptyCard(
            "Nothing played yet",
            "Play a few songs and Keepfin builds On repeat, Forgotten favourites and more from what you play. It all stays on this device.",
            Modifier.testTag(UiTags.HOME_NO_LISTENING),
        )
    }),
)

/** A mix opens as a page. */
private fun mixEntry(vm: StudioViewModel, mix: HomeMix): Entry {
    val open = { vm.openLibraryDeep(LibraryRoute.Mix(mix.mix.id)) }
    val covers = mix.songs.filter { it.art != null }.take(4).map { it.artModel() }.ifEmpty { listOfNotNull(mix.songs.firstOrNull()?.artModel()) }
    return Entry(
        key = mix.mix.id, title = mix.mix.title, line = mix.mix.blurb, onClick = open, tag = UiTags.homeMix(mix.mix.id),
        art = { ArtTile(covers.firstOrNull(), mix.mix.title, LibraryItemKind.AUDIO, it) },
    ) {
        MediaCard(CardKind.Mix, mix.mix.title, mix.mix.blurb, CardActions(open, clickLabel = "Open ${mix.mix.title}"), Modifier.testTag(UiTags.homeMix(mix.mix.id)), marks = CardMarks(tag = "MIX")) {
            MixArt(covers, mix.mix.title)
        }
    }
}
