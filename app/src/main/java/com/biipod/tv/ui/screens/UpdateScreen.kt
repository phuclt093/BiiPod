package com.biipod.tv.ui.screens

import androidx.activity.compose.BackHandler
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.BuildConfig
import com.biipod.tv.data.AppUpdater
import com.biipod.tv.data.UpdateManifest
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import java.io.File

private sealed interface UpdateUiState {
    data object Checking : UpdateUiState
    data class UpToDate(val manifest: UpdateManifest) : UpdateUiState
    data class Available(val manifest: UpdateManifest) : UpdateUiState
    data class Downloading(val manifest: UpdateManifest, val progress: Float, val detail: String) : UpdateUiState
    data class ReadyToInstall(val apkFile: File, val needsPermission: Boolean) : UpdateUiState
    data class Failed(val message: String) : UpdateUiState
}

/**
 * Màn hình Cập nhật 1 chạm cho Android TV Box:
 * - Mở ra là TỰ ĐỘNG kiểm tra ngay tại https://biipod.pages.dev/update.json
 * - Không hiện ô nhập URL hay cấu hình server rườm rà
 * - Tự động đặt focus vào nút hành động chính (chỉ cần bấm OK 1 lần trên remote!)
 */
@Composable
fun UpdateScreen(onClose: () -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    var state by remember { mutableStateOf<UpdateUiState>(UpdateUiState.Checking) }
    val primaryFocus = remember { FocusRequester() }

    BackHandler { onClose() }

    fun checkNow() {
        state = UpdateUiState.Checking
        scope.launch {
            val res = AppUpdater.checkForUpdates(ctx, customUrl = "", allowLanFallback = true)
            val mf = res.manifest
            state = when {
                res.error != null || mf == null -> UpdateUiState.Failed(
                    res.error ?: "Chưa kiểm tra được bản cập nhật mới.\nKiểm tra kết nối mạng (LAN / Wi-Fi) rồi bấm Thử lại."
                )
                res.hasUpdate -> UpdateUiState.Available(mf)
                else -> UpdateUiState.UpToDate(mf)
            }
        }
    }

    fun startDownload(mf: UpdateManifest) {
        if (AppUpdater.needsInstallPermission(ctx)) {
            AppUpdater.openInstallPermissionSettings(ctx)
        }
        state = UpdateUiState.Downloading(mf, 0f, "Đang kết nối tải bản mới…")
        scope.launch {
            runCatching {
                AppUpdater.downloadApk(ctx, mf.apkUrl) { received, total ->
                    if (total > 0L) {
                        val p = (received.toFloat() / total.toFloat()).coerceIn(0f, 1f)
                        val txt = String.format(
                            "Đang tải %.1f / %.1f MB (%d%%)",
                            received / (1024.0 * 1024.0),
                            total / (1024.0 * 1024.0),
                            (p * 100).toInt(),
                        )
                        state = UpdateUiState.Downloading(mf, p, txt)
                    } else {
                        val txt = String.format("Đã tải %.1f MB…", received / (1024.0 * 1024.0))
                        state = UpdateUiState.Downloading(mf, 0.25f, txt)
                    }
                }
            }.onSuccess { file ->
                val needPerm = AppUpdater.needsInstallPermission(ctx)
                state = UpdateUiState.ReadyToInstall(file, needPerm)
                if (!needPerm) {
                    runCatching { AppUpdater.launchApkInstaller(ctx, file) }
                }
            }.onFailure { err ->
                state = UpdateUiState.Failed("Tải bản cập nhật thất bại: ${err.message ?: "Lỗi mạng"}")
            }
        }
    }

    // Tự động kiểm tra ngay khi mở màn hình
    LaunchedEffect(Unit) { checkNow() }

    // Tự động đưa focus remote vào nút chính mỗi khi đổi trạng thái
    LaunchedEffect(state::class) {
        delay(60)
        runCatching { primaryFocus.requestFocus() }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(48.dp),
        contentAlignment = Alignment.Center,
    ) {
        Column(
            Modifier
                .widthIn(max = 640.dp)
                .fillMaxWidth()
                .background(Surface, RoundedCornerShape(20.dp))
                .border(1.dp, BorderSubtle, RoundedCornerShape(20.dp))
                .padding(36.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("Cập nhật BiiPod TV", color = TextMain, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            Text(
                "Phiên bản hiện tại: v${BuildConfig.VERSION_NAME} (build ${BuildConfig.VERSION_CODE})",
                color = TextSub,
                fontSize = 14.sp,
            )

            Spacer(Modifier.height(4.dp))

            when (val s = state) {
                UpdateUiState.Checking -> {
                    Text(
                        "Đang kiểm tra phiên bản mới từ biipod.pages.dev…",
                        color = TextMain,
                        fontSize = 17.sp,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    Button(
                        onClick = onClose,
                        modifier = Modifier.focusRequester(primaryFocus),
                        colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                    ) { Text("Hủy") }
                }

                is UpdateUiState.UpToDate -> {
                    Text(
                        "✓ Bạn đang dùng bản mới nhất (v${BuildConfig.VERSION_NAME})",
                        color = OkGreen,
                        fontSize = 19.sp,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                    )
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Button(
                            onClick = onClose,
                            modifier = Modifier.focusRequester(primaryFocus),
                            colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                        ) { Text("Đóng", fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }

                        Button(
                            onClick = { checkNow() },
                            colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Kiểm tra lại", fontSize = 15.sp) }
                    }
                }

                is UpdateUiState.Available -> {
                    Text(
                        "Đã có BiiPod TV v${s.manifest.version}!",
                        color = OkGreen,
                        fontSize = 22.sp,
                        fontWeight = FontWeight.Bold,
                    )
                    if (s.manifest.notes.isNotBlank()) {
                        Text(
                            s.manifest.notes,
                            color = TextMain,
                            fontSize = 14.sp,
                            lineHeight = 20.sp,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxWidth()
                                .background(Bg, RoundedCornerShape(10.dp))
                                .padding(14.dp),
                        )
                    }
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Button(
                            onClick = { startDownload(s.manifest) },
                            modifier = Modifier.focusRequester(primaryFocus),
                            colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                        ) { Text("⬇ Cập nhật ngay", fontSize = 16.sp, fontWeight = FontWeight.Bold) }

                        Button(
                            onClick = onClose,
                            colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Để sau", fontSize = 15.sp) }
                    }
                }

                is UpdateUiState.Downloading -> {
                    Text("Đang tải BiiPod v${s.manifest.version}…", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Box(
                        Modifier
                            .fillMaxWidth()
                            .height(10.dp)
                            .clip(RoundedCornerShape(999.dp))
                            .background(Bg)
                    ) {
                        Box(
                            Modifier
                                .fillMaxHeight()
                                .fillMaxWidth(s.progress.coerceIn(0.03f, 1f))
                                .background(Accent)
                        )
                    }
                    Text(s.detail, color = TextSub, fontSize = 14.sp)
                }

                is UpdateUiState.ReadyToInstall -> {
                    Text(
                        if (s.needsPermission) "Hãy cấp quyền cài đặt cho BiiPod rồi bấm Cài đặt ngay"
                        else "Đã tải xong bản cập nhật!",
                        color = OkGreen,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.SemiBold,
                        textAlign = TextAlign.Center,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Button(
                            onClick = {
                                if (AppUpdater.needsInstallPermission(ctx)) {
                                    AppUpdater.openInstallPermissionSettings(ctx)
                                } else {
                                    runCatching { AppUpdater.launchApkInstaller(ctx, s.apkFile) }
                                }
                            },
                            modifier = Modifier.focusRequester(primaryFocus),
                            colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                        ) {
                            Text(
                                if (s.needsPermission) "Cấp quyền & Cài đặt" else "Cài đặt ngay",
                                fontSize = 15.sp,
                                fontWeight = FontWeight.Bold,
                            )
                        }
                        Button(
                            onClick = onClose,
                            colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Đóng", fontSize = 15.sp) }
                    }
                }

                is UpdateUiState.Failed -> {
                    Text(s.message, color = Accent, fontSize = 15.sp, lineHeight = 22.sp, textAlign = TextAlign.Center)
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(14.dp)) {
                        Button(
                            onClick = { checkNow() },
                            modifier = Modifier.focusRequester(primaryFocus),
                            colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                        ) { Text("Thử lại", fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }

                        Button(
                            onClick = onClose,
                            colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Quay lại", fontSize = 15.sp) }
                    }
                }
            }
        }
    }
}
