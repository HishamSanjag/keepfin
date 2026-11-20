package app.keepfin.server

import android.net.Uri
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import app.keepfin.PlaybackItems.EXTRA_FOLDER
import app.keepfin.PlaybackItems.EXTRA_KIND
import app.keepfin.PlaybackItems.EXTRA_SPACE
import app.keepfin.net.PeerPlayback

// Playing an item of a space shared with this person: the player queue holds `shared:<itemId>` and the playback service asks here for the
// full item. A kept file plays from the private cache (offline too); otherwise the player reads it from the server with Range requests
// (`keepfin-peer://content/<hex>?item=<id>`, see PeerDataSource), in the foreground and in background playback alike. Nothing is saved
// into the person's library.

object SharedPlayback {
    const val PREFIX = "shared:"

    @Volatile internal var store: ServerShared? = null

    fun isShared(mediaId: String) = mediaId.startsWith(PREFIX)

    /** The queue id of a shared item. */
    fun queueId(itemId: String) = PREFIX + itemId

    /** Only audio and video play; pictures and other files are listed but not played. */
    fun playable(item: SharedItem) = item.media == "audio" || item.media == "video"

    /** The address the player opens for [item]: the kept file, else the server through the peer data source. Null when the item has no content. */
    internal fun uriFor(item: SharedItem, kept: java.io.File?): String? {
        if (kept != null) return Uri.fromFile(kept).toString()
        val base = PeerPlayback.contentUri(item.content, item.title) ?: return null
        return "$base&item=${java.net.URLEncoder.encode(item.id, "UTF-8")}"
    }

    /** The playable item for a queue id; null when the item is not known (its space was taken back). */
    fun mediaItem(mediaId: String): MediaItem? {
        val s = store ?: return null
        val item = s.item(mediaId.removePrefix(PREFIX)) ?: return null
        val uri = uriFor(item, s.keptFile(item.id)) ?: return null
        val art = if (item.hasArt) s.art(item.id, null)?.let { Uri.fromFile(it) } else null
        val extras = android.os.Bundle().apply {
            putString(EXTRA_KIND, if (item.media == "video") "video" else "audio"); putString(EXTRA_SPACE, item.spaceId); putString(EXTRA_FOLDER, "")
        }
        val metadata = MediaMetadata.Builder()
            .setTitle(item.title).setDisplayTitle(item.title).setArtist(item.artist ?: item.albumArtist).setAlbumTitle(item.album).setAlbumArtist(item.albumArtist)
            .setTrackNumber(item.track).setDiscNumber(item.disc).setReleaseYear(item.year).setGenre(item.genre)
            .setDurationMs(item.duration?.let { (it * 1000).toLong() })
            .setArtworkUri(art).setIsBrowsable(false).setIsPlayable(true)
            .setMediaType(if (item.media == "audio") MediaMetadata.MEDIA_TYPE_MUSIC else MediaMetadata.MEDIA_TYPE_VIDEO)
            .setExtras(extras).build()
        return MediaItem.Builder().setMediaId(mediaId).setUri(Uri.parse(uri)).setMediaMetadata(metadata).build()
    }
}
