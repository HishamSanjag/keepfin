package app.keepfin.core.places

// One name for each idea, decided once (plan section 11, rule R10). Both apps and the server's web page use these words.
// [device] is "this PC" or "this phone".

object Vocabulary {
    /** Keep a file on this device and never let it go automatically (not "Always on this PC"). */
    fun keepOn(device: String): String = "Keep on $device"
    fun stopKeeping(device: String): String = "Stop keeping on $device"

    /** "Automatic" means only the tier that keeps files up to a size. */
    const val AUTOMATIC = "Automatic"

    /** Space folders and collections do not say "Automatic". */
    const val FOLDER_NAMED_BY_KEEPFIN = "Keepfin names the folder"
    const val COLLECTION_CHECKS = "Checks by itself"

    /** "Only on this PC" means no other place holds it. */
    fun onlyOn(device: String): String = "Only on $device"

    /** What the card of a file from the device's own music folder says instead. */
    fun deviceMusic(device: String): String = "From $device's Music folder"

    const val ON_YOUR_SERVER = "On your server"
    const val KEEP_COPY_HERE = "Keep a copy here"
    const val SERVER_OFF = "Server off"
    const val SIGN_IN_AGAIN = "sign in again"
}
