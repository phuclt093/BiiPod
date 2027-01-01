package com.biipod.tv.ui.screens

import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.produceState
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Text
import com.biipod.tv.ui.theme.Accent
import java.time.LocalDate
import java.time.ZoneOffset
import kotlinx.coroutines.delay

// Keep these lunar dates and holiday windows aligned with site/skins.js.
internal fun holidayLabel(date: LocalDate): String? {
    val md = date.monthValue * 100 + date.dayOfMonth
    val tet = listOf(217, 206, 126, 213, 203, 123).getOrNull(date.year - 2026)
    val moon = listOf(925, 915, 1003, 922, 912, 1001).getOrNull(date.year - 2026)
    if (tet != null) {
        val offset = date.toEpochDay() - LocalDate.of(date.year, tet / 100, tet % 100).toEpochDay()
        if (offset in -7L..6L) return "✿  Tết  ✿"
    }
    if (md == moon) return "☾  Trung thu"
    return when (md) {
        in 1218..1226 -> "❄  Giáng sinh"
        in 1229..1231, in 101..103 -> "✦  Năm mới  ✦"
        214 -> "♥  Valentine"
        308, 1020 -> "✿  Ngày Phụ nữ"
        430, 501, 902 -> "★  Việt Nam"
        601 -> "✦  Thiếu nhi"
        1031 -> "☾  Halloween"
        1120 -> "✿  Tri ân thầy cô"
        else -> null
    }
}

@Composable
internal fun HolidayLabel() {
    val zone = ZoneOffset.ofHours(7)
    val today by produceState(LocalDate.now(zone)) {
        while (true) {
            delay(60_000)
            value = LocalDate.now(zone)
        }
    }
    holidayLabel(today)?.let {
        Text(it, color = Accent, fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
    }
}
