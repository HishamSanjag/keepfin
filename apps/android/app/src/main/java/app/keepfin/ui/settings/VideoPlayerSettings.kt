package app.keepfin.ui.settings

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.SegmentedButton
import androidx.compose.material3.SegmentedButtonDefaults
import androidx.compose.material3.SingleChoiceSegmentedButtonRow
import androidx.compose.material3.Slider
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.stateDescription
import androidx.compose.ui.unit.dp
import app.keepfin.ui.StudioViewModel
import app.keepfin.ui.UiTags
import app.keepfin.ui.components.RowSeparator
import app.keepfin.ui.components.SettingsGroup
import app.keepfin.ui.components.SupportingText
import app.keepfin.ui.components.SwitchRow
import app.keepfin.ui.player.VideoListLogic

/** Settings › Library & playback › Video player: the video list, the paused frame controls and Autoplay. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VideoPlayerGroup(vm: StudioViewModel) {
    val prefs = vm.prefs
    SettingsGroup("Video player", tag = UiTags.setting("video-player")) {
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            Text("List style", style = MaterialTheme.typography.bodyLarge)
            Text("How the video list sits when the phone is sideways. Standing up, it is always a sheet under the video.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            SingleChoiceSegmentedButtonRow(Modifier.fillMaxWidth().padding(top = 8.dp)) {
                listOf(VideoListLogic.STYLE_PANEL to "Side panel", VideoListLogic.STYLE_SHELF to "Bottom shelf").forEachIndexed { index, (value, label) ->
                    SegmentedButton(
                        selected = prefs.videoListStyle == value, onClick = { prefs.chooseVideoListStyle(value) },
                        shape = SegmentedButtonDefaults.itemShape(index, 2), modifier = Modifier.testTag(UiTags.setting("video-list-style-$value")),
                    ) { Text(label, maxLines = 1) }
                }
            }
        }
        RowSeparator()
        Column(Modifier.padding(horizontal = 16.dp, vertical = 10.dp)) {
            val seeThrough = Math.round((1f - prefs.videoPanelOpacity) * 100)
            Text("See-through", style = MaterialTheme.typography.bodyLarge)
            Text("How much of the video shows through the list: $seeThrough%.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Slider(
                value = 1f - prefs.videoPanelOpacity, onValueChange = { prefs.chooseVideoPanelOpacity(VideoListLogic.clampOpacity(1f - it)) },
                valueRange = (1f - VideoListLogic.MAX_OPACITY)..(1f - VideoListLogic.MIN_OPACITY), steps = 6,
                modifier = Modifier.testTag(UiTags.setting("video-see-through")).semantics { stateDescription = "$seeThrough percent" },
            )
        }
        RowSeparator()
        SupportingText("What the video list shows")
        SwitchRow("This list", prefs.videoListThisList, prefs::chooseVideoListThisList, subtitle = "The list the video was opened from.", tag = UiTags.setting("video-list-this-list"))
        SwitchRow("Continue watching", prefs.videoListContinue, prefs::chooseVideoListContinue, tag = UiTags.setting("video-list-continue"))
        SwitchRow("Same channel", prefs.videoListSameChannel, prefs::chooseVideoListSameChannel, tag = UiTags.setting("video-list-same-channel"))
        SwitchRow("Recently added", prefs.videoListRecent, prefs::chooseVideoListRecent, tag = UiTags.setting("video-list-recent"))
        RowSeparator()
        SwitchRow(
            "Always show frame controls when paused", prefs.videoFrameControls, prefs::chooseVideoFrameControls,
            subtitle = "Off: open them from More › Advanced › Frame by frame; they hide when the video plays.", tag = UiTags.setting("video-frame-controls"),
        )
        RowSeparator()
        SwitchRow(
            "Autoplay", prefs.videoAutoplay, prefs::chooseVideoAutoplay,
            subtitle = "Start the next video by itself when one ends. The player's top bar has the same switch.", tag = UiTags.setting("video-autoplay"),
        )
    }
}
