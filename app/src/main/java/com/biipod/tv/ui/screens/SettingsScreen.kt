package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import coil.imageLoader
import com.biipod.tv.BuildConfig
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.BiiPodSettings
import com.biipod.tv.data.DEFAULT_OVERSCAN
import com.biipod.tv.data.OVERSCAN_OPTIONS
import com.biipod.tv.data.SourceMode
import com.biipod.tv.ui.components.AccountBadge
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.launch

private val QUALITY_OPTIONS = listOf(360, 480, 720, 1080, 1440, 2160)
private val SPEED_OPTIONS = listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f)

@Composable
fun SettingsScreen(
    settings: AppSettingsSnapshot,
    onCheckUpdate: () -> Unit,
    onOpenServerSetup: () -> Unit,
    onOpenAccount: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    var notice by remember { mutableStateOf("") }

    LazyColumn(
        Modifier
            .fillMaxSize()
            .background(Bg),
        contentPadding = PaddingValues(horizontal = 48.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        item {
            Row(
                Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = androidx.compose.ui.Alignment.CenterVertically,
            ) {
                Column(Modifier.weight(1f).padding(end = 12.dp)) {
                    Text("Cài đặt BiiPod TV", color = TextMain, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                    Text(
                        "Phiên bản v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE}) · Tối ưu riêng cho Android TV Box",
                        color = TextSub,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(top = 4.dp),
                    )
                }
                AccountBadge(onClick = onOpenAccount)
            }
            if (notice.isNotEmpty()) {
                Text(notice, color = OkGreen, fontSize = 14.sp, modifier = Modifier.padding(top = 8.dp))
            }
        }

        // 1. Cập nhật ứng dụng — 1 bấm duy nhất!
        item {
            SettingCard(
                title = "Cập nhật ứng dụng",
                desc = "Kiểm tra & tải phiên bản BiiPod TV mới nhất tự động từ biipod.pages.dev (không cần USB).",
            ) {
                OptionBtn(
                    label = "🔄 Kiểm tra cập nhật ngay",
                    active = true,
                    onClick = onCheckUpdate,
                )
            }
        }

        item {
            SettingCard(
                title = "Giao diện",
                desc = "Chọn màu nền cho TV. Trình phát luôn dùng nền tối.",
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    listOf(false, true).forEach { light ->
                        OptionBtn(
                            label = if (light) "Sáng" else "Tối",
                            active = settings.lightTheme == light,
                            onClick = { scope.launch { BiiPodSettings.setLightTheme(ctx, light) } },
                        )
                    }
                }
            }
        }

        item {
            SettingCard(
                title = "Kích thước video trên trang chủ",
                desc = "Chọn thẻ lớn để đọc tiêu đề từ xa hoặc thẻ gọn để xem nhiều video hơn.",
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    listOf(false, true).forEach { large ->
                        OptionBtn(
                            label = if (large) "Lớn" else "Gọn",
                            active = settings.largeCards == large,
                            onClick = { scope.launch { BiiPodSettings.setLargeCards(ctx, large) } },
                        )
                    }
                }
            }
        }

        item {
            SettingCard(
                title = "Trang trí ngày lễ",
                desc = "Hiện họa tiết trên trang chủ theo lịch Việt Nam, giữ nguyên màu nền đã chọn.",
            ) {
                OptionBtn(
                    label = if (settings.seasonal) "Đang bật" else "Đang tắt",
                    active = settings.seasonal,
                    onClick = { scope.launch { BiiPodSettings.setSeasonal(ctx, !settings.seasonal) } },
                )
            }
        }

        // 2. Căn khung hình (overscan)
        item {
            SettingCard(
                title = "Căn khung hình TV (chống mất viền)",
                desc = "Nhiều TV / máy chiếu cắt bớt mép màn hình nên menu trái và nút góc phải bị khuất. Tăng lề tới khi thấy đủ cả 4 cạnh; TV hiển thị đủ thì chọn 0%.",
            ) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(OVERSCAN_OPTIONS) { pct ->
                        OptionBtn(
                            label = when (pct) {
                                0 -> "Tắt (0%)"
                                DEFAULT_OVERSCAN -> "$pct% (chuẩn TV)"
                                8 -> "$pct% (máy chiếu)"
                                else -> "$pct%"
                            },
                            active = settings.overscanPercent == pct,
                            onClick = {
                                scope.launch {
                                    BiiPodSettings.setOverscanPercent(ctx, pct)
                                    notice = "Đã đặt lề an toàn $pct% mỗi cạnh."
                                }
                            },
                        )
                    }
                }
            }
        }

        // 3. Chất lượng tối đa
        item {
            SettingCard(
                title = "Chất lượng video tối đa",
                desc = "TV Box RAM 1–2GB nên giữ 720p hoặc 1080p để tua mượt và không đứng hình.",
            ) {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(QUALITY_OPTIONS) { h ->
                        OptionBtn(
                            label = if (h == 2160) "4K (2160p)" else "${h}p",
                            active = settings.maxHeight == h,
                            onClick = {
                                scope.launch {
                                    BiiPodSettings.setMaxHeight(ctx, h)
                                    notice = "Đã đặt trần chất lượng ${h}p."
                                }
                            },
                        )
                    }
                }
            }
        }

        // 3. Giải mã phần cứng H.264
        item {
            SettingCard(
                title = "Ưu tiên giải mã phần cứng H.264 + AAC",
                desc = "Khuyên BẬT trên TV Box chip Amlogic / Allwinner / Rockchip đời cũ để tránh ExoPlayer tụt về giải mã CPU khi gặp VP9/AV1.",
            ) {
                OptionBtn(
                    label = if (settings.forceH264) "● Đang BẬT (Ổn định nhất cho Box)" else "Đang TẮT (Cho phép VP9/AV1)",
                    active = settings.forceH264,
                    onClick = {
                        scope.launch {
                            BiiPodSettings.setForceH264(ctx, !settings.forceH264)
                        }
                    },
                )
            }
        }

        // 4. Phát liên tục & Tốc độ mặc định
        item {
            SettingCard(
                title = "Phát liên tục & Tốc độ mặc định",
                desc = "Hết video sẽ đếm ngược 8 giây chuyển video kế tiếp (bấm phím bất kỳ để hủy).",
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        OptionBtn(
                            label = if (settings.autoPlayNext) "● Tự phát kế tiếp: BẬT" else "Tự phát kế tiếp: TẮT",
                            active = settings.autoPlayNext,
                            onClick = { scope.launch { BiiPodSettings.setAutoPlayNext(ctx, !settings.autoPlayNext) } },
                        )
                        OptionBtn(
                            label = if (settings.audioOnlyDefault) "● Mặc định Chỉ nghe nhạc: BẬT" else "Mặc định Chỉ nghe nhạc: TẮT",
                            active = settings.audioOnlyDefault,
                            onClick = { scope.launch { BiiPodSettings.setAudioOnlyDefault(ctx, !settings.audioOnlyDefault) } },
                        )
                    }
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(SPEED_OPTIONS) { sp ->
                            OptionBtn(
                                label = "${sp}x",
                                active = settings.playbackSpeed == sp,
                                onClick = { scope.launch { BiiPodSettings.setPlaybackSpeed(ctx, sp) } },
                            )
                        }
                    }
                }
            }
        }

        // 5. Bộ nhớ đệm
        item {
            SettingCard(
                title = "Bộ nhớ đệm (Cache) trên TV Box",
                desc = "Xóa cache luồng và ảnh thumbnail để giải phóng dung lượng bộ nhớ trên TV Box.",
            ) {
                OptionBtn(
                    label = "Dọn bộ nhớ đệm ngay",
                    active = false,
                    onClick = {
                        BiiPodRepository.direct.clearCache()
                        BiiPodRepository.bilibili.clearCache()
                        ctx.imageLoader.memoryCache?.clear()
                        notice = "Đã xóa sạch bộ nhớ đệm BiiPod."
                    },
                )
            }
        }

        // 6. Nâng cao (Tùy chọn: chỉ dành cho ai muốn kết nối server vitube-web trên PC)
        item {
            SettingCard(
                title = "Nâng cao: Nguồn phát (${settings.mode.label})",
                desc = "Mặc định BiiPod chạy trực tiếp không cần máy tính. Chỉ dùng Server riêng nếu bạn có chạy vitube-web trong mạng LAN.",
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    OptionBtn(
                        label = "⚡ Trực tiếp (Mặc định)",
                        active = settings.mode == SourceMode.DIRECT,
                        onClick = {
                            scope.launch {
                                BiiPodSettings.setMode(ctx, SourceMode.DIRECT)
                                notice = "Đang dùng chế độ Trực tiếp (không cần PC)."
                            }
                        },
                    )
                    OptionBtn(
                        label = "Kết nối Server riêng…",
                        active = settings.mode == SourceMode.SERVER,
                        onClick = onOpenServerSetup,
                    )
                }
            }
        }
    }
}

@Composable
private fun SettingCard(
    title: String,
    desc: String,
    content: @Composable () -> Unit,
) {
    Column(
        Modifier
            .fillMaxWidth()
            .background(Surface, RoundedCornerShape(14.dp))
            .padding(20.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(title, color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
        Text(desc, color = TextSub, fontSize = 13.sp, lineHeight = 19.sp)
        Spacer(Modifier.height(2.dp))
        content()
    }
}

@Composable
private fun OptionBtn(
    label: String,
    active: Boolean,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.colors(
            containerColor = if (active) Accent else Bg,
            contentColor = if (active) Bg else TextMain,
            focusedContainerColor = TextMain,
            focusedContentColor = Bg,
        ),
    ) {
        Text(label, fontSize = 13.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal)
    }
}
