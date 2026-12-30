package app.keepfin.ui.player

import app.keepfin.ui.theme.MediaColors
import androidx.compose.animation.Crossfade
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.FilterQuality
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import app.keepfin.ui.components.studioImageLoader
import app.keepfin.ui.theme.Studio
import coil3.compose.AsyncImage
import coil3.request.ImageRequest
import coil3.size.Size

/** Text on the wash: near-white, and a lighter secondary than the dark theme's, so every pair clears WCAG AA over the darkest scrim. */
internal val OnWash = MediaColors.text
internal val OnWashDim = MediaColors.text2

/** The darkening laid over the artwork. At this strength even a pure-white cover leaves the wash dark enough for [OnWashDim] (5:1 or better). */
internal const val WASH_SCRIM = 0.72f

/** In the light theme the scrim is the app's surface colour, strong enough that the dim text keeps AA over even a black cover. */
internal const val LIGHT_WASH_SCRIM = 0.86f

/**
 * The full player's theme: the app's own colours in the light theme; in the dark one the dark scheme with the near-white text pair that
 * clears AA over the wash. Both keep the typography and shapes.
 */
@Composable
internal fun PlayerTheme(light: Boolean, content: @Composable () -> Unit) {
    if (light) { content(); return }
    app.keepfin.ui.theme.KeepfinTheme(app.keepfin.ui.theme.LocalThemePrefs.current.copy(mode = app.keepfin.core.theme.Mode.Dark)) {
        val scheme = MaterialTheme.colorScheme
        MaterialTheme(colorScheme = scheme.copy(onSurface = OnWash, onBackground = OnWash, onSurfaceVariant = OnWashDim), typography = MaterialTheme.typography, shapes = MaterialTheme.shapes, content = content)
    }
}

/**
 * The full player's background: a blurred, darkened wash of the current artwork that cross-fades when the track changes (instantly
 * with animations off). The artwork is read at 64 px and stretched, which is already a soft blur on every Android version; no real blur is drawn (it is costly per frame). Without artwork it is a calm cobalt-to-ink gradient. The scrim is constant, so contrast of
 * text on the wash does not depend on how bright or busy the cover is.
 */
@Composable
fun ArtworkWash(art: Any?, modifier: Modifier = Modifier, light: Boolean = false) {
    val canvas = if (light) MaterialTheme.colorScheme.surface else Studio.colors.floor
    val veil = if (light) canvas else Studio.media.shade
    val top = if (light) LIGHT_WASH_SCRIM else WASH_SCRIM
    val bottom = if (light) LIGHT_WASH_SCRIM + 0.08f else 0.86f
    val reduced = Studio.reducedMotion
    val context = LocalContext.current
    val loader = studioImageLoader()
    val picture = art.takeIf { Studio.artworkColour }
    Box(modifier.background(canvas)) {
        Crossfade(targetState = picture, animationSpec = tween(if (reduced) 0 else 800), label = "wash", modifier = Modifier.fillMaxSize()) { model ->
            if (model == null) {
                Box(Modifier.fillMaxSize().background(Brush.verticalGradient(if (light) listOf(MaterialTheme.colorScheme.primaryContainer, canvas) else listOf(MaterialTheme.colorScheme.primaryContainer, MaterialTheme.colorScheme.background))))
            } else {
                val request = remember(model) { ImageRequest.Builder(context).data(model).size(Size(64, 64)).build() }
                AsyncImage(
                    model = request, contentDescription = null, imageLoader = loader, contentScale = ContentScale.Crop, filterQuality = FilterQuality.Medium,
                    modifier = Modifier.fillMaxSize(),
                )
            }
        }
        Box(Modifier.fillMaxSize().background(Brush.verticalGradient(listOf(veil.copy(alpha = top), veil.copy(alpha = bottom)))))
    }
}
