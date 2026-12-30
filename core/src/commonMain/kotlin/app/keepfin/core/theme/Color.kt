package app.keepfin.core.theme

import kotlin.math.PI
import kotlin.math.atan2
import kotlin.math.cbrt
import kotlin.math.cos
import kotlin.math.floor
import kotlin.math.pow
import kotlin.math.sin
import kotlin.math.sqrt

/** An opaque sRGB colour, 0-255 per channel. */
data class Rgb(val r: Int, val g: Int, val b: Int) {
    val hex: String get() = "#" + listOf(r, g, b).joinToString("") { HEX[it shr 4].toString() + HEX[it and 15] }

    /** WCAG relative luminance. */
    val luminance: Double get() = 0.2126 * linear(r / 255.0) + 0.7152 * linear(g / 255.0) + 0.0722 * linear(b / 255.0)

    fun alpha(share: Double): String = "rgba($r, $g, $b, $share)"

    companion object {
        private const val HEX = "0123456789abcdef"

        /** `#rgb` or `#rrggbb`; null for anything else. */
        fun of(text: String?): Rgb? {
            val body = text?.removePrefix("#") ?: return null
            val full = if (body.length == 3) body.map { "$it$it" }.joinToString("") else body
            if (full.length != 6) return null
            val digits = full.map { HEX.indexOf(it.lowercaseChar()) }
            if (digits.any { it < 0 }) return null
            return Rgb(digits[0] * 16 + digits[1], digits[2] * 16 + digits[3], digits[4] * 16 + digits[5])
        }

        internal fun linear(c: Double): Double = if (c <= 0.04045) c / 12.92 else ((c + 0.055) / 1.055).pow(2.4)
        internal fun encoded(c: Double): Double = if (c <= 0.0031308) c * 12.92 else 1.055 * c.pow(1 / 2.4) - 0.055
    }
}

/** WCAG contrast of two colours, 1 to 21. */
fun contrast(a: Rgb, b: Rgb): Double {
    val (light, dark) = if (a.luminance >= b.luminance) a to b else b to a
    return (light.luminance + 0.05) / (dark.luminance + 0.05)
}

/** [share] of [b] over [a], channel by channel. */
fun mix(a: Rgb, b: Rgb, share: Double): Rgb {
    fun part(x: Int, y: Int) = floor(x + (y - x) * share + 0.5).toInt()
    return Rgb(part(a.r, b.r), part(a.g, b.g), part(a.b, b.b))
}

/** A colour by how it looks: lightness 0-1, chroma (0 is grey) and hue in degrees. The same step looks the same in every hue. */
data class Oklch(val l: Double, val c: Double, val h: Double) {
    /** The nearest colour a screen can show: chroma gives way, lightness and hue stay. */
    fun toRgb(): Rgb {
        channels(c)?.let { return it }
        var low = 0.0
        var high = c
        repeat(20) {
            val mid = (low + high) / 2
            if (channels(mid) == null) high = mid else low = mid
        }
        return channels(low) ?: channels(0.0) ?: if (l >= 0.5) Rgb(255, 255, 255) else Rgb(0, 0, 0)
    }

    private fun channels(chroma: Double): Rgb? {
        val a = chroma * cos(h * PI / 180)
        val b = chroma * sin(h * PI / 180)
        val x = (l + 0.3963377774 * a + 0.2158037573 * b).let { it * it * it }
        val y = (l - 0.1055613458 * a - 0.0638541728 * b).let { it * it * it }
        val z = (l - 0.0894841775 * a - 1.2914855480 * b).let { it * it * it }
        val linear = doubleArrayOf(
            4.0767416621 * x - 3.3077115913 * y + 0.2309699292 * z,
            -1.2684380046 * x + 2.6097574011 * y - 0.3413193965 * z,
            -0.0041960863 * x - 0.7034186147 * y + 1.7076147010 * z,
        )
        if (linear.any { it < -0.0005 || it > 1.0005 }) return null
        val parts = linear.map { floor(Rgb.encoded(it.coerceIn(0.0, 1.0)) * 255 + 0.5).toInt() }
        return Rgb(parts[0], parts[1], parts[2])
    }

    companion object {
        fun of(rgb: Rgb): Oklch {
            val r = Rgb.linear(rgb.r / 255.0)
            val g = Rgb.linear(rgb.g / 255.0)
            val b = Rgb.linear(rgb.b / 255.0)
            val x = cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
            val y = cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
            val z = cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
            val l = 0.2104542553 * x + 0.7936177850 * y - 0.0040720468 * z
            val a = 1.9779984951 * x - 2.4285922050 * y + 0.4505937099 * z
            val c = 0.0259040371 * x + 0.7827717662 * y - 0.8086757660 * z
            val hue = atan2(c, a) * 180 / PI
            return Oklch(l, sqrt(a * a + c * c), if (hue < 0) hue + 360 else hue)
        }
    }
}
