package com.biipod.tv.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.darkColorScheme

import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.tv.material3.lightColorScheme

private val Light = staticCompositionLocalOf { false }

val Bg: Color @Composable get() = if (Light.current) Color(0xFFF4F6FB) else Color(0xFF090B11)
val RailBg: Color @Composable get() = if (Light.current) Color(0xFFFFFFFF) else Color(0xFF10131C)
val Surface: Color @Composable get() = if (Light.current) Color(0xFFFFFFFF) else Color(0xFF1B202D)
val SurfaceElevated: Color @Composable get() = if (Light.current) Color(0xFFE6EBF6) else Color(0xFF242838)
val BorderSubtle: Color @Composable get() = if (Light.current) Color(0xFFC4CCDD) else Color(0xFF2E3347)
val TextMain: Color @Composable get() = if (Light.current) Color(0xFF151D31) else Color(0xFFF5F7FC)
val TextSub: Color @Composable get() = if (Light.current) Color(0xFF475670) else Color(0xFFC1C9DB)
val Accent: Color @Composable get() = if (Light.current) Color(0xFFBD3220) else Color(0xFFFF704C)
val AccentSoft: Color @Composable get() = if (Light.current) Color(0xFFFFDBD4) else Color(0x33FF704C)
val LiveRed = Color(0xFFE53935)
val OkGreen: Color @Composable get() = if (Light.current) Color(0xFF137344) else Color(0xFF22C55E)

@Composable
fun BiiPodTheme(light: Boolean = false, content: @Composable () -> Unit) {
    CompositionLocalProvider(Light provides light) {
        val scheme = if (light) lightColorScheme() else darkColorScheme()
        MaterialTheme(
            colorScheme = scheme.copy(
                primary = Accent, onPrimary = Bg,
                background = Bg, surface = Surface,
                onBackground = TextMain, onSurface = TextMain,
            ),
            content = content,
        )
    }
}
