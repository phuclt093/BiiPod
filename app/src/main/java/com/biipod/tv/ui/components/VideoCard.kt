package com.biipod.tv.ui.components

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Glow
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import androidx.compose.ui.platform.LocalContext
import coil.compose.AsyncImage
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.LiveRed
import com.biipod.tv.ui.theme.Surface as CardSurface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub

/**
 * Thẻ video chuẩn Android TV:
 * - Dùng trực tiếp ClickableSurfaceDefaults.scale (1.035f) + border (3dp trắng) của tv-material3,
 *   KHÔNG scale chồng 2 lần và KHÔNG bị gập/cắt viền trên LazyRow.
 * - Gắn focusRequester thẳng vào Surface để D-Pad điều hướng chính xác tuyệt đối.
 */
@Composable
fun VideoCard(
    item: VideoItem,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    focusRequester: FocusRequester? = null,
    width: Int = 252,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()
    val shape = RoundedCornerShape(10.dp)
    // Video ở Trang chủ / Tìm kiếm / Kênh tải mới từ YouTube nên không kèm vị trí đã xem:
    // tra lịch sử (trình phát lưu mỗi 10 giây) để vẽ thanh tiến trình giống YouTube.
    val history = BiiPodRepository.library(LocalContext.current).state.collectAsState().value.history
    val progress = remember(item.id, item.watchProgress, history) {
        item.watchProgress.takeIf { it > 0f } ?: (history.firstOrNull { it.id == item.id }?.watchProgress ?: 0f)
    }

    Column(
        modifier
            .width(width.dp)
            .padding(vertical = 5.dp, horizontal = 4.dp)
    ) {
        val surfaceMod = Modifier
            .fillMaxWidth()
            .aspectRatio(16f / 9f)
            .let { if (focusRequester != null) it.focusRequester(focusRequester) else it }

        Surface(
            onClick = onClick,
            interactionSource = interaction,
            shape = ClickableSurfaceDefaults.shape(shape = shape, focusedShape = shape),
            scale = ClickableSurfaceDefaults.scale(focusedScale = 1.035f, pressedScale = 1.02f),
            border = ClickableSurfaceDefaults.border(
                border = Border.None,
                focusedBorder = Border(
                    border = BorderStroke(3.dp, Accent),
                    inset = 0.dp,
                    shape = shape,
                ),
            ),
            glow = ClickableSurfaceDefaults.glow(
                focusedGlow = Glow(elevationColor = Accent.copy(alpha = 0.35f), elevation = 10.dp)
            ),
            colors = ClickableSurfaceDefaults.colors(
                containerColor = CardSurface,
                focusedContainerColor = CardSurface,
            ),
            modifier = surfaceMod,
        ) {
            Box(Modifier.fillMaxSize().clip(shape)) {
                AsyncImage(
                    model = item.thumbnail,
                    contentDescription = item.title,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize(),
                )

                val badge = if (item.isLive) "TRỰC TIẾP" else item.durationText
                if (badge.isNotEmpty()) {
                    Text(
                        text = badge,
                        color = Color.White,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier
                            .align(Alignment.BottomEnd)
                            .padding(end = 6.dp, bottom = if (progress > 0.02f) 10.dp else 6.dp)
                            .background(
                                if (item.isLive) LiveRed else Color(0xCC0D0E14),
                                RoundedCornerShape(4.dp),
                            )
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    )
                }

                if (progress > 0.02f && !item.isLive) {
                    Box(
                        Modifier
                            .align(Alignment.BottomStart)
                            .fillMaxWidth()
                            .height(4.dp)
                            .background(Color(0x66000000))
                    ) {
                        Box(
                            Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(progress.coerceIn(0f, 1f))
                                .background(LiveRed)
                        )
                    }
                }
            }
        }

        Spacer(Modifier.height(6.dp))

        Text(
            text = item.title,
            color = if (focused) Accent else TextMain,
            fontSize = if (width >= 215) 16.sp else 14.sp,
            fontWeight = if (focused) FontWeight.SemiBold else FontWeight.Medium,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
            minLines = 2,
            lineHeight = if (width >= 215) 20.sp else 17.sp,
        )
        Row(
            modifier = Modifier.padding(top = 2.dp),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            if (item.author.name.isNotBlank()) {
                Text(
                    item.author.name, color = Accent, fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold, maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
            }
            if (item.viewsText.isNotBlank()) {
                Text(item.viewsText, color = if (focused) TextMain else TextSub, fontSize = 12.sp, maxLines = 1)
            }
        }
    }
}
