package app.keepfin.ui.components

import android.content.Context
import android.graphics.BitmapFactory
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue
import app.keepfin.folder.FolderAccess
import app.keepfin.folder.FolderError
import app.keepfin.server.artIdOf
import app.keepfin.server.pickArt
import coil3.ImageLoader
import coil3.asImage
import coil3.decode.DataSource
import coil3.fetch.FetchResult
import coil3.fetch.Fetcher
import coil3.fetch.ImageFetchResult
import coil3.key.Keyer
import coil3.request.Options
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

// The picture of an item whose file is not on this phone (plan FILES-AND-PLACES R5): the library's pictures are synced into the Keepfin
// folder (`.keepfin/art/<item id>.<jpg|png|webp>`, see server/ServerArt.kt), so the card reads that file, not the media file.

/** The folder picture of [itemId]; [version] changes when a pictures pass brought new files, so a card that had none asks again. */
data class FolderArt(val itemId: String, val version: Int)

/** Which pictures the folder holds, listed once per [version]; the folder itself is reached through [source]. */
object ArtFiles {
    /** The open library's folder and the directory its pictures are in; null while no library is open. */
    @Volatile var source: (() -> Pair<FolderAccess, String>?)? = null

    /** Compose reads this when it builds a model, so cards recompose when the pictures pass brings files. */
    var version by mutableIntStateOf(0)
        private set

    private var listed: Map<String, String> = emptyMap()
    private var listedAt = -1

    fun changed() { version += 1 }

    @Synchronized private fun names(): Map<String, String> {
        val v = version
        if (listedAt == v) return listed
        listed = try {
            val (folder, dir) = source?.invoke() ?: return emptyMap()
            folderArtNames(folder.list(dir).entries.filter { !it.isDirectory }.map { it.name })
        } catch (e: FolderError) {
            emptyMap()
        }
        listedAt = v
        return listed
    }

    /** The picture's bytes, or null when the folder has none for this item. Blocking: the image loader calls it off the main thread. */
    fun read(itemId: String): ByteArray? {
        val name = names()[itemId] ?: return null
        val (folder, dir) = source?.invoke() ?: return null
        return try { folder.read("$dir/$name") } catch (e: FolderError) { null }
    }
}

/** Item id to its picture file: a real picture wins over a stand-in cut from a video frame (`<id>.frame.<ext>`). */
internal fun folderArtNames(names: Collection<String>): Map<String, String> =
    names.groupBy { artIdOf(it) }.mapValues { (id, _) -> pickArt(names, id)!! }

internal class FolderArtFetcher(private val art: FolderArt) : Fetcher {
    override suspend fun fetch(): FetchResult? = withContext(Dispatchers.IO) {
        val bytes = ArtFiles.read(art.itemId) ?: return@withContext null
        val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeByteArray(bytes, 0, bytes.size, bounds)
        var sample = 1
        while (bounds.outWidth / sample > 1280 || bounds.outHeight / sample > 1280) sample *= 2
        val bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.size, BitmapFactory.Options().apply { inSampleSize = sample }) ?: return@withContext null
        ImageFetchResult(bitmap.asImage(), isSampled = sample > 1, dataSource = DataSource.DISK)
    }

    class Factory(@Suppress("UNUSED_PARAMETER") context: Context) : Fetcher.Factory<FolderArt> {
        override fun create(data: FolderArt, options: Options, imageLoader: ImageLoader): Fetcher = FolderArtFetcher(data)
    }
}

internal class FolderArtKeyer : Keyer<FolderArt> {
    override fun key(data: FolderArt, options: Options): String = "folder-art:${data.itemId}|${data.version}"
}
