package app.keepfin.ui.server

import android.graphics.BitmapFactory
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.outlined.ArrowBack
import androidx.compose.material.icons.outlined.DownloadDone
import androidx.compose.material.icons.outlined.Favorite
import androidx.compose.material.icons.outlined.FavoriteBorder
import androidx.compose.material.icons.outlined.FolderShared
import androidx.compose.material.icons.outlined.InsertDriveFile
import androidx.compose.material.icons.outlined.Image
import androidx.compose.material.icons.outlined.Movie
import androidx.compose.material.icons.outlined.MoreVert
import androidx.compose.material.icons.outlined.MusicNote
import androidx.compose.material.icons.outlined.PlaylistAdd
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.produceState
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.LiveRegionMode
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.liveRegion
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import app.keepfin.server.ServerModeApi
import app.keepfin.server.SharedItem
import app.keepfin.server.SharedNeedsServer
import app.keepfin.server.SharedPlayback
import app.keepfin.server.SharedSpace
import app.keepfin.ui.components.SwitchRow
import app.keepfin.ui.theme.Studio
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

// Spaces other people shared with this person (spec 4.3): a "Shared with you" section in the Library, and one screen per shared space.
// The lists are snapshots from the server, so they read offline; only files this phone keeps play offline. The screens are pure over a
// [ServerModeApi] so tests drive them with a fake.

object SharedTags {
    const val SECTION = "shared-section"
    const val SCREEN = "shared-screen"
    const val KEEP = "shared-keep"
    const val OFFLINE = "shared-offline-note"
    const val MESSAGE = "shared-message"
    const val BACK = "shared-back"
    const val ADD_TITLE = "shared-add-title"
    const val NO_PLAYLISTS = "shared-no-playlists"
    fun space(id: String) = "shared-space-$id"
    fun item(id: String) = "shared-item-$id"
    fun menu(id: String) = "shared-menu-$id"
    fun kept(id: String) = "shared-kept-$id"
    fun playlist(id: String) = "shared-playlist-$id"
    const val FAVORITE = "shared-favorite"
    const val ADD_TO = "shared-add-to-playlist"
}

/** One of the person's own playlists, as the picker lists it. */
class PlaylistChoice(val id: String, val name: String)

const val SHARED_OFFLINE_NOTE = "Shared spaces need the server; kept ones play offline."

private const val PAGE = 300

/** What a space line says: the owner, how many items and how big. */
fun sharedSpaceLine(space: SharedSpace): String =
    "from ${space.ownerName.ifEmpty { "someone" }} · ${space.count} ${if (space.count == 1) "item" else "items"} · ${sizeText(space.bytes)}"

/** What the keep switch says. */
fun sharedKeepLine(space: SharedSpace): String = when {
    !space.keep -> "Off · ${space.count} ${if (space.count == 1) "file" else "files"}, ${sizeText(space.bytes)} would come to this phone"
    space.kept >= space.count -> "All ${space.count} ${if (space.count == 1) "file" else "files"} are here · ${sizeText(space.keptBytes)}"
    else -> "${space.kept} of ${space.count} files are here · ${sizeText(space.keptBytes)} of ${sizeText(space.bytes)}"
}

/** The "Shared with you" section of the Library: nothing while no space is shared with this person (or no snapshot is held). */
@Composable
fun SharedWithYouSection(api: ServerModeApi?, onOpen: (String) -> Unit) {
    api ?: return
    val state by api.shared.collectAsStateWithLifecycle()
    if (state.spaces.isEmpty()) return
    Column(Modifier.fillMaxWidth().padding(top = 12.dp).testTag(SharedTags.SECTION)) {
        Text(
            "Shared with you", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp).semantics { heading() },
        )
        for (space in state.spaces) {
            Row(
                Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClickLabel = "Open ${space.name}") { onOpen(space.id) }
                    .padding(horizontal = 16.dp, vertical = 6.dp).testTag(SharedTags.space(space.id)),
                verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp),
            ) {
                Icon(Icons.Outlined.FolderShared, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Column(Modifier.weight(1f)) {
                    Text(space.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(sharedSpaceLine(space), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
                }
                if (space.keep) Icon(Icons.Outlined.DownloadDone, contentDescription = "Kept on this phone", tint = Studio.colors.accentText)
            }
        }
        if (!state.online) {
            Text(
                SHARED_OFFLINE_NOTE, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp),
            )
        }
    }
}

/**
 * One shared space: its items read-only (play, add to playlist, favourite), "Keep on this phone" with its size, and the offline note.
 * [onPlay] gets the queue ids ([SharedPlayback.queueId]) of what can play now and the index to start at; [watch]: it is a video.
 */
@Composable
fun SharedSpaceScreen(
    api: ServerModeApi,
    spaceId: String,
    playlists: List<PlaylistChoice>,
    onBack: () -> Unit,
    onPlay: (ids: List<String>, index: Int, watch: Boolean) -> Unit,
    modifier: Modifier = Modifier,
) {
    val state by api.shared.collectAsStateWithLifecycle()
    val space = state.spaces.firstOrNull { it.id == spaceId }
    val scope = rememberCoroutineScope()
    var loaded by remember(spaceId) { mutableStateOf(emptyList<SharedItem>()) }
    var more by remember(spaceId) { mutableStateOf(true) }
    var message by remember { mutableStateOf<String?>(null) }
    var favourites by remember { mutableStateOf(emptyMap<String, Boolean>()) }
    var adding by remember { mutableStateOf<SharedItem?>(null) }

    // a new snapshot or new files: the same number of rows is read again, so the list never jumps back
    LaunchedEffect(spaceId, space?.count, space?.kept, space?.keep, state.refreshedAt) {
        val want = maxOf(loaded.size, PAGE)
        val rows = withContext(Dispatchers.IO) { api.sharedItems(spaceId, null, want) }
        loaded = rows
        more = rows.size >= want
    }

    fun act(done: String, work: () -> Unit) {
        scope.launch {
            message = try {
                withContext(Dispatchers.IO) { work() }
                done
            } catch (e: SharedNeedsServer) {
                "Needs the server."
            } catch (e: Exception) {
                e.message ?: "That did not work."
            }
        }
    }

    Column(modifier.fillMaxSize().testTag(SharedTags.SCREEN)) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onClick = onBack, modifier = Modifier.size(48.dp).testTag(SharedTags.BACK)) { Icon(Icons.AutoMirrored.Outlined.ArrowBack, contentDescription = "Back") }
            Column(Modifier.weight(1f)) {
                Text(space?.name ?: "Shared space", style = MaterialTheme.typography.titleLarge, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.semantics { heading() })
                if (space != null) Text(sharedSpaceLine(space), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
            }
        }
        if (space == null) {
            Text(
                "This space is not shared with you any more. Its list and files were removed from this phone.", style = MaterialTheme.typography.bodyMedium,
                modifier = Modifier.padding(16.dp).semantics { liveRegion = LiveRegionMode.Polite },
            )
            return@Column
        }
        if (!state.online) {
            Text(
                SHARED_OFFLINE_NOTE, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp).testTag(SharedTags.OFFLINE),
            )
        }
        SwitchRow("Keep on this phone", space.keep, { on -> scope.launch(Dispatchers.IO) { api.setSharedKeep(spaceId, on) } }, subtitle = sharedKeepLine(space), tag = SharedTags.KEEP)
        message?.let {
            Text(
                it, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurface,
                modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp).testTag(SharedTags.MESSAGE).semantics { liveRegion = LiveRegionMode.Polite },
            )
        }
        LazyColumn(Modifier.weight(1f).fillMaxWidth()) {
            items(loaded, key = { it.id }) { item ->
                val available = state.online || item.kept
                val playable = SharedPlayback.playable(item)
                SharedItemRow(
                    api, item, dimmed = !available || !playable, online = state.online, favourite = favourites[item.id] ?: item.favorite,
                    onPlay = {
                        if (playable && available) {
                            val queue = loaded.filter { SharedPlayback.playable(it) && (state.online || it.kept) }
                            onPlay(queue.map { SharedPlayback.queueId(it.id) }, queue.indexOfFirst { it.id == item.id }.coerceAtLeast(0), item.media == "video")
                        }
                    },
                    onFavourite = { on -> act(if (on) "Added to your favourites." else "Removed from your favourites.") { api.sharedFavorite(item.id, on); favourites = favourites + (item.id to on) } },
                    onAddToPlaylist = { adding = item },
                )
            }
            if (more) item("more") {
                LaunchedEffect(loaded.size) {
                    val next = withContext(Dispatchers.IO) { api.sharedItems(spaceId, loaded.lastOrNull()?.id, PAGE) }
                    loaded = (loaded + next).distinctBy { it.id } // the refresh above may have read this page meanwhile
                    more = next.size >= PAGE
                }
            }
        }
    }

    adding?.let { item ->
        AlertDialog(
            onDismissRequest = { adding = null },
            title = { Text("Add to playlist", modifier = Modifier.testTag(SharedTags.ADD_TITLE)) },
            text = {
                if (playlists.isEmpty()) Text("You have no playlists yet. Make one in the Library first.", modifier = Modifier.testTag(SharedTags.NO_PLAYLISTS))
                else Column {
                    for (p in playlists) {
                        Text(
                            p.name, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.fillMaxWidth().heightIn(min = 48.dp).clickable(role = Role.Button) {
                                adding = null
                                act("Added to ${p.name}.") { api.sharedAddToPlaylist(item.id, p.id) }
                            }.padding(vertical = 12.dp).testTag(SharedTags.playlist(p.id)),
                        )
                    }
                }
            },
            confirmButton = {},
            dismissButton = { TextButton(onClick = { adding = null }, modifier = Modifier.heightIn(min = 48.dp)) { Text("Cancel") } },
        )
    }
}

@Composable
private fun SharedItemRow(
    api: ServerModeApi,
    item: SharedItem,
    dimmed: Boolean,
    online: Boolean,
    favourite: Boolean,
    onPlay: () -> Unit,
    onFavourite: (Boolean) -> Unit,
    onAddToPlaylist: () -> Unit,
) {
    var menu by remember { mutableStateOf(false) }
    val line = listOfNotNull(item.artist ?: item.albumArtist, item.album).joinToString(" · ").ifEmpty { item.media.replaceFirstChar { it.uppercase() } }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 56.dp).clickable(role = Role.Button, onClick = onPlay).padding(start = 16.dp).testTag(SharedTags.item(item.id)),
        verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        Row(Modifier.weight(1f).alpha(if (dimmed) .5f else 1f), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            SharedArt(api, item)
            Column(Modifier.weight(1f).padding(vertical = 6.dp)) {
                Text(item.title, style = MaterialTheme.typography.bodyLarge, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    if (!online && !item.kept) "Needs the server" else line,
                    style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis,
                )
            }
        }
        if (item.kept) Icon(Icons.Outlined.DownloadDone, contentDescription = "On this phone", tint = Studio.colors.accentText, modifier = Modifier.size(20.dp).testTag(SharedTags.kept(item.id)))
        Box {
            IconButton(onClick = { menu = true }, modifier = Modifier.size(48.dp).testTag(SharedTags.menu(item.id))) { Icon(Icons.Outlined.MoreVert, contentDescription = "More for ${item.title}") }
            DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                DropdownMenuItem(
                    text = { Text("Add to playlist") }, leadingIcon = { Icon(Icons.Outlined.PlaylistAdd, contentDescription = null) },
                    onClick = { menu = false; onAddToPlaylist() }, modifier = Modifier.heightIn(min = 48.dp).testTag(SharedTags.ADD_TO),
                )
                DropdownMenuItem(
                    text = { Text(if (favourite) "Remove from favourites" else "Add to favourites") },
                    leadingIcon = { Icon(if (favourite) Icons.Outlined.Favorite else Icons.Outlined.FavoriteBorder, contentDescription = null) },
                    onClick = { menu = false; onFavourite(!favourite) }, modifier = Modifier.heightIn(min = 48.dp).testTag(SharedTags.FAVORITE),
                )
            }
        }
    }
}

/** The cover of a shared item: the cached file, or fetched while the server answers; an icon for the kind when there is none. */
@Composable
private fun SharedArt(api: ServerModeApi, item: SharedItem) {
    val bitmap by produceState<androidx.compose.ui.graphics.ImageBitmap?>(null, item.id, item.hasArt) {
        value = if (!item.hasArt) null else withContext(Dispatchers.IO) {
            runCatching {
                api.sharedArt(item.id)?.let { f ->
                    val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }.also { BitmapFactory.decodeFile(f.path, it) }
                    var sample = 1
                    while (bounds.outWidth / (sample * 2) >= 192) sample *= 2
                    BitmapFactory.decodeFile(f.path, BitmapFactory.Options().apply { inSampleSize = sample })?.asImageBitmap()
                }
            }.getOrNull()
        }
    }
    Box(Modifier.size(44.dp).clip(MaterialTheme.shapes.extraSmall).background(MaterialTheme.colorScheme.surfaceVariant), contentAlignment = Alignment.Center) {
        val art = bitmap
        if (art != null) Image(art, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        else Icon(
            when (item.media) { "audio" -> Icons.Outlined.MusicNote; "video" -> Icons.Outlined.Movie; "image" -> Icons.Outlined.Image; else -> Icons.Outlined.InsertDriveFile },
            contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}

/** The shared space page inside the Library tab: plays through the app's player and offers the person's own playlists. */
@Composable
fun SharedSpaceRoute(vm: app.keepfin.ui.StudioViewModel, id: String) {
    val api = rememberServerApi() ?: return
    val library by vm.lib.library.collectAsStateWithLifecycle()
    val playlists = remember(library.playlists) { library.playlists.map { PlaylistChoice(it.id, it.name) } }
    SharedSpaceScreen(api, id, playlists, onBack = { vm.back() }, onPlay = { ids, index, watch -> vm.player.playNow(ids, index, 0L, true, watch) })
}
