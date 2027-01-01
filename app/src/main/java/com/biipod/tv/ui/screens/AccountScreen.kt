package com.biipod.tv.ui.screens

import android.graphics.Bitmap
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.LocalQrPairingServer
import com.biipod.tv.data.QrUtils
import com.biipod.tv.data.SourceMode
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Màn hình Tài khoản & Đăng nhập cho TV Box:
 * - Quét mã QR bằng điện thoại (hỗ trợ cả Server QR Google lẫn ghép nối điện thoại trực tiếp cùng mạng!)
 * - Đăng nhập trực tiếp bằng Số điện thoại / Email Google
 * - Chuyển đổi nhanh giữa các hồ sơ đã lưu trên TV Box
 */
@Composable
fun AccountScreen(settings: AppSettingsSnapshot) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val libState by BiiPodRepository.library(ctx).state.collectAsState()
    val serverUser by BiiPodRepository.user.collectAsState()

    var tab by remember { mutableStateOf("qr") } // "qr" | "phone"
    var qrBitmap by remember { mutableStateOf<Bitmap?>(null) }
    var qrUrlText by remember { mutableStateOf("") }
    var qrHint by remember { mutableStateOf("Đang tạo mã QR…") }
    var statusMsg by remember { mutableStateOf("") }

    // Nhập trực tiếp SĐT / Email Google
    var phoneOrEmail by remember { mutableStateOf("") }
    var displayName by remember { mutableStateOf("") }

    // Khởi tạo mã QR (Server QR nếu đang dùng chế độ Server, hoặc Local Phone Pairing QR nếu dùng chế độ Trực tiếp!)
    DisposableEffect(tab, settings.mode, settings.serverUrl) {
        if (tab != "qr") return@DisposableEffect onDispose {}

        var localServer: LocalQrPairingServer? = null
        var active = true

        val job = scope.launch {
            qrBitmap = null
            qrUrlText = ""
            if (settings.mode == SourceMode.SERVER && settings.serverUrl.isNotBlank()) {
                qrHint = "Đang xin mã QR từ server…"
                val started = BiiPodRepository.qrStartOnServer(ctx)
                if (started.error == null && started.url.isNotBlank()) {
                    val fullUrl = if (started.url.startsWith("http")) started.url else "${settings.serverUrl}${started.url}"
                    qrUrlText = fullUrl
                    qrBitmap = withContext(Dispatchers.Default) { QrUtils.generateQrBitmap(fullUrl, 340) }
                    qrHint = "Quét mã QR bằng điện thoại đã đăng nhập Google trên server ViTube"
                    while (active) {
                        delay(2000)
                        val poll = BiiPodRepository.qrPollOnServer(ctx, started.poll)
                        if (poll.status == "approved" && poll.user != null) {
                            statusMsg = "✓ Đã đăng nhập Google / Server: ${poll.user.name.ifBlank { poll.user.email }}"
                            break
                        } else if (poll.status == "expired") {
                            qrHint = "Mã QR đã hết hạn — bấm Tạo lại mã QR."
                            break
                        }
                    }
                    return@launch
                }
            }

            // Chế độ Trực tiếp: bật server ghép nối mini ngay trên TV Box
            qrHint = "Đang tạo mã QR ghép nối với điện thoại…"
            val srv = LocalQrPairingServer { name, identifier, provider ->
                scope.launch {
                    val prof = BiiPodRepository.library(ctx).signInProfile(name, identifier, provider)
                    statusMsg = "✓ Đã đăng nhập: ${prof.name} (${prof.identifier})"
                }
            }
            localServer = srv
            val url = withContext(Dispatchers.IO) { srv.start() }
            if (url != null) {
                qrUrlText = url
                qrBitmap = withContext(Dispatchers.Default) { QrUtils.generateQrBitmap(url, 340) }
                qrHint = "Dùng camera điện thoại (cùng Wi-Fi/mạng nhà) quét mã QR để đăng nhập bằng Số điện thoại hoặc Email Google!"
            } else {
                qrHint = "Không lấy được địa chỉ mạng LAN của TV Box. Bạn có thể chọn tab Nhập Số điện thoại / Email."
            }
        }

        onDispose {
            active = false
            job.cancel()
            localServer?.stop()
        }
    }

    val activeProfile = libState.activeAccount
    val isSignedIn = activeProfile.provider != "guest" || serverUser != null

    LazyColumn(
        Modifier
            .fillMaxSize()
            .background(Bg),
        contentPadding = PaddingValues(horizontal = 48.dp, vertical = 28.dp),
        verticalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        item {
            Text("Tài khoản BiiPod", color = TextMain, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            if (statusMsg.isNotEmpty()) {
                Text(statusMsg, color = OkGreen, fontSize = 15.sp, fontWeight = FontWeight.Medium, modifier = Modifier.padding(top = 6.dp))
            }
        }

        // Thẻ tài khoản hiện tại
        item {
            Row(
                Modifier
                    .fillMaxWidth()
                    .background(Surface, RoundedCornerShape(16.dp))
                    .padding(20.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween,
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(16.dp)) {
                    Box(
                        Modifier
                            .size(52.dp)
                            .background(if (isSignedIn) Accent else Color(0xFF2B3044), RoundedCornerShape(999.dp)),
                        contentAlignment = Alignment.Center,
                    ) {
                        val initial = (serverUser?.name?.firstOrNull() ?: activeProfile.name.firstOrNull() ?: 'B').uppercaseChar()
                        Text("$initial", color = Color.White, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    }
                    Column {
                        Text(
                            serverUser?.name?.ifBlank { serverUser?.email } ?: activeProfile.name,
                            color = TextMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                        val sub = when {
                            serverUser != null -> "Google / Server · ${serverUser!!.email}"
                            activeProfile.provider == "google" -> "Google · ${activeProfile.identifier}"
                            activeProfile.provider == "phone" -> "Số điện thoại · ${activeProfile.identifier}"
                            else -> "Chế độ Khách — đăng nhập bằng QR, Google hoặc SĐT bên dưới"
                        }
                        Text(sub, color = TextSub, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp))
                    }
                }

                if (isSignedIn) {
                    Button(
                        onClick = {
                            scope.launch {
                                BiiPodRepository.logoutServer(ctx)
                                BiiPodRepository.library(ctx).signOutToGuest()
                                statusMsg = "Đã đăng xuất về chế độ Khách."
                            }
                        },
                        colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                    ) { Text("Đăng xuất") }
                }
            }
        }

        // Chuyển nhanh tài khoản đã lưu
        if (libState.savedAccounts.size > 1) {
            item {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Tài khoản đã lưu trên TV này", color = TextSub, fontSize = 13.sp)
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(libState.savedAccounts, key = { it.id }) { acc ->
                            val cur = acc.id == activeProfile.id
                            Button(
                                onClick = {
                                    scope.launch {
                                        BiiPodRepository.library(ctx).switchAccount(acc)
                                        statusMsg = "Đã chuyển sang tài khoản: ${acc.name}"
                                    }
                                },
                                colors = ButtonDefaults.colors(
                                    containerColor = if (cur) Accent else Surface,
                                    contentColor = if (cur) Bg else TextMain,
                                    focusedContainerColor = TextMain,
                                    focusedContentColor = Bg,
                                ),
                            ) { Text("${acc.name} (${acc.identifier})", fontSize = 13.sp) }
                        }
                    }
                }
            }
        }

        // Chọn phương thức đăng nhập
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(
                    onClick = { tab = "qr" },
                    colors = ButtonDefaults.colors(
                        containerColor = if (tab == "qr") Accent else Surface,
                        contentColor = if (tab == "qr") Bg else TextMain,
                        focusedContainerColor = TextMain,
                        focusedContentColor = Bg,
                    ),
                ) { Text("📱 Quét mã QR (Google / SĐT)", fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }

                Button(
                    onClick = { tab = "phone" },
                    colors = ButtonDefaults.colors(
                        containerColor = if (tab == "phone") Accent else Surface,
                        contentColor = if (tab == "phone") Bg else TextMain,
                        focusedContainerColor = TextMain,
                        focusedContentColor = Bg,
                    ),
                ) { Text("📞 Nhập SĐT / Gmail trực tiếp", fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            }
        }

        // Nội dung Tab QR hoặc Tab Nhập SĐT/Gmail
        item {
            if (tab == "qr") {
                Row(
                    Modifier
                        .fillMaxWidth()
                        .background(Surface, RoundedCornerShape(16.dp))
                        .padding(24.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(28.dp),
                ) {
                    Box(
                        Modifier
                            .size(210.dp)
                            .clip(RoundedCornerShape(14.dp))
                            .background(Color.White)
                            .padding(8.dp),
                        contentAlignment = Alignment.Center,
                    ) {
                        val bmp = qrBitmap
                        if (bmp != null) {
                            Image(
                                bitmap = bmp.asImageBitmap(),
                                contentDescription = "Mã QR đăng nhập BiiPod TV",
                                modifier = Modifier.fillMaxSize(),
                            )
                        } else {
                            Text("Đang tạo QR…", color = Color.Black, fontSize = 13.sp)
                        }
                    }

                    Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Quét QR bằng điện thoại", color = TextMain, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        Text(qrHint, color = TextSub, fontSize = 14.sp, lineHeight = 20.sp)
                        if (qrUrlText.isNotEmpty()) {
                            Text(qrUrlText, color = Accent, fontSize = 13.sp)
                        }
                    }
                }
            } else {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Surface, RoundedCornerShape(16.dp))
                        .padding(24.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    Text("Đăng nhập nhanh bằng Số điện thoại hoặc Gmail", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)

                    AccountField(
                        value = phoneOrEmail,
                        onChange = { phoneOrEmail = it },
                        hint = "Nhập số điện thoại (09...) hoặc Gmail (ten@gmail.com)",
                        keyboardType = KeyboardType.Email,
                    )
                    AccountField(
                        value = displayName,
                        onChange = { displayName = it },
                        hint = "Tên hiển thị (VD: Phòng khách, Anh Phúc…)",
                        keyboardType = KeyboardType.Text,
                    )

                    Button(
                        onClick = {
                            val id = phoneOrEmail.trim()
                            if (id.isEmpty()) return@Button
                            val provider = if (id.contains("@")) "google" else "phone"
                            scope.launch {
                                val prof = BiiPodRepository.library(ctx).signInProfile(displayName, id, provider)
                                statusMsg = "✓ Đã đăng nhập thành công: ${prof.name}"
                                phoneOrEmail = ""
                                displayName = ""
                            }
                        },
                        colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = TextMain, focusedContentColor = Bg),
                    ) { Text("Đăng nhập ngay", fontSize = 15.sp, fontWeight = FontWeight.SemiBold) }
                }
            }
        }
    }
}

@Composable
private fun AccountField(
    value: String,
    onChange: (String) -> Unit,
    hint: String,
    keyboardType: KeyboardType,
) {
    Box(
        Modifier
            .fillMaxWidth(0.75f)
            .background(Bg, RoundedCornerShape(10.dp))
            .border(1.dp, BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 16.dp, vertical = 14.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (value.isEmpty()) Text(hint, color = TextSub, fontSize = 15.sp)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = TextStyle(color = TextMain, fontSize = 16.sp),
            cursorBrush = SolidColor(Accent),
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = ImeAction.Done),
            keyboardActions = KeyboardActions(onDone = {}),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
