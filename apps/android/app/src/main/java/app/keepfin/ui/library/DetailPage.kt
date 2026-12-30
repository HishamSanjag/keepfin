package app.keepfin.ui.library

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.foundation.layout.padding
import androidx.compose.ui.unit.dp
import app.keepfin.LibraryItem
import app.keepfin.core.layout.HeaderStyle
import app.keepfin.ui.media.PageRef
import app.keepfin.ui.media.ViewButton
import app.keepfin.ui.media.phoneHeader
import app.keepfin.ui.media.state

/**
 * The page of an album, an artist or a playlist: under its banner, or (the "Small" top) under a plain title with the Play
 * buttons. [content] draws the list and places [head] as its first row.
 */
@Composable
fun DetailPage(
    ui: LibraryUi, ref: PageRef, title: String, kind: String?, facts: String, songs: List<LibraryItem>, spaceId: String?,
    actions: @Composable () -> Unit, circle: Boolean = false, extra: (@Composable androidx.compose.foundation.layout.RowScope.() -> Unit)? = null,
    modifier: Modifier = Modifier, playable: List<LibraryItem> = songs,
    content: @Composable (LazyListState, @Composable () -> Unit) -> Unit,
) {
    val listState = rememberLazyListState()
    val banner = phoneHeader(ui.vm.prefs.pages.state(ref).list?.header) == HeaderStyle.Banner
    val trailing: @Composable () -> Unit = { Row { ViewButton(ui.vm.prefs.pages, ref); actions() } }
    if (banner) BandedDetail(ui, title, null, songs.coverModel(), spaceId, listState, modifier = modifier, trailing = trailing) {
        content(listState) { CollectionHeaderBlock(ui, title, kind, facts, songs, spaceId, circle = circle, playable = playable, extra = extra) }
    } else Column(modifier.fillMaxSize().statusBarsPadding()) {
        DetailHeader(ui, title, listOfNotNull(kind, facts).joinToString(" · "), trailing)
        content(listState) {
            Column(Modifier.fillMaxWidth()) {
                extra?.let { Row(Modifier.padding(horizontal = 16.dp), content = it) }
                if (playable.isNotEmpty() && !ui.selection.mode) PlayButtons(ui, playable)
            }
        }
    }
}
