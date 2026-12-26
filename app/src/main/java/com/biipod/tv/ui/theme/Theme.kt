package com.biipod.tv.ui.theme

import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.tv.material3.MaterialTheme
import androidx.tv.material3.darkColorScheme

// Bảng màu Obsidian + Coral-Ember đồng bộ dòng ứng dụng *Pod (tương phản cao trên màn TV 2–3m)
val Bg = Color(0xFF090B11)
val RailBg = Color(0xFF10131C)
val Surface = Color(0xFF1B202D)
val SurfaceElevated = Color(0xFF242838)
val BorderSubtle = Color(0xFF2E3347)
val TextMain = Color(0xFFF5F7FC)
val TextSub = Color(0xFFC1C9DB)
val Accent = Color(0xFFFF704C)
val AccentSoft = Color(0x33FF704C)
val LiveRed = Color(0xFFE53935)
val OkGreen = Color(0xFF22C55E)

@Composable
fun BiiPodTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = darkColorScheme(
            primary = Accent,
            onPrimary = Color.White,
            background = Bg,
            surface = Surface,
            onBackground = TextMain,
            onSurface = TextMain,
        ),
        content = content,
    )
}
