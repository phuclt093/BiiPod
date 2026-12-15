package com.biipod.tv.ui.screens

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
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.BiiPodSettings
import com.biipod.tv.data.ServerApiClient
import com.biipod.tv.data.SourceMode
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.launch

/**
 * Cấu hình kết nối tới Server ViTube / BiiPod (tùy chọn):
 * - Có nút Quét tự động server cổng 3000 trong mạng LAN (không cần gõ IP bằng remote!)
 * - Có mục đăng nhập tài khoản server để đồng bộ Đã xem / Xem sau / Đã thích từ PC
 */
@Composable
fun ServerSetupScreen(
    settings: AppSettingsSnapshot,
    onDone: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val user by BiiPodRepository.user.collectAsState()

    var url by remember { mutableStateOf(settings.serverUrl.ifBlank { "http://192.168.1." }) }
    var scanning by remember { mutableStateOf(false) }
    var checking by remember { mutableStateOf(false) }
    var foundServers by remember { mutableStateOf<List<String>>(emptyList()) }
    var statusMsg by remember { mutableStateOf("") }
    var isError by remember { mutableStateOf(false) }

    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var loggingIn by remember { mutableStateOf(false) }

    fun connectTo(targetUrl: String) {
        if (checking) return
        checking = true
        isError = false
        statusMsg = "Đang kiểm tra kết nối tới $targetUrl…"
        scope.launch {
            val clean = BiiPodSettings.normalizeServerUrl(targetUrl)
            val ok = BiiPodRepository.testServer(clean)
            checking = false
            if (ok) {
                BiiPodSettings.setServerUrl(ctx, clean)
                BiiPodSettings.setMode(ctx, SourceMode.SERVER)
                BiiPodRepository.refreshUser(ctx)
                url = clean
                isError = false
                statusMsg = "Kết nối thành công tới $clean! Đã chuyển sang chế độ Server."
            } else {
                isError = true
                statusMsg = "Không kết nối được tới $clean. Kiểm tra server đã chạy cổng 3000 và cùng mạng Wi-Fi/LAN."
            }
        }
    }

    LazyColumn(
        Modifier
            .fillMaxSize()
            .background(Bg),
        contentPadding = PaddingValues(horizontal = 56.dp, vertical = 32.dp),
        verticalArrangement = Arrangement.spacedBy(18.dp),
    ) {
        item {
            Text("Kết nối Server ViTube / BiiPod", color = TextMain, fontSize = 26.sp, fontWeight = FontWeight.Bold)
            Text(
                "Tùy chọn nâng cao: nếu bạn chạy vitube-web trên PC trong nhà, BiiPod có thể lấy luồng qua yt-dlp và đồng bộ thư viện.",
                color = TextSub,
                fontSize = 14.sp,
                modifier = Modifier.padding(top = 6.dp),
            )
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Button(
                    onClick = {
                        if (scanning) return@Button
                        scanning = true
                        isError = false
                        statusMsg = "Đang quét server cổng 3000 trong mạng LAN…"
                        scope.launch {
                            val hits = ServerApiClient.discoverLanServers(ctx)
                            foundServers = hits
                            scanning = false
                            statusMsg = if (hits.isNotEmpty()) {
                                "Tìm thấy ${hits.size} máy chủ trong mạng LAN! Chọn bên dưới để kết nối."
                            } else {
                                "Không thấy máy nào mở cổng 3000 trong LAN. Bạn có thể nhập IP thủ công bên dưới."
                            }
                        }
                    },
                    colors = ButtonDefaults.colors(
                        containerColor = Accent,
                        contentColor = Color.White,
                        focusedContainerColor = Color.White,
                        focusedContentColor = Color.Black,
                    ),
                ) {
                    Text(if (scanning) "Đang quét LAN…" else "📡 Tự quét Server trong LAN")
                }

                Button(
                    onClick = {
                        scope.launch {
                            BiiPodSettings.setMode(ctx, SourceMode.DIRECT)
                            onDone()
                        }
                    },
                    colors = ButtonDefaults.colors(
                        containerColor = Surface,
                        contentColor = TextMain,
                        focusedContainerColor = Accent,
                        focusedContentColor = Color.White,
                    ),
                ) { Text("Dùng chế độ Trực tiếp (Không cần Server)") }

                Button(onClick = onDone) { Text("Quay lại") }
            }
        }

        if (foundServers.isNotEmpty()) {
            item {
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(foundServers) { sUrl ->
                        Button(onClick = { connectTo(sUrl) }) { Text("✓ Chọn $sUrl") }
                    }
                }
            }
        }

        item {
            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Địa chỉ Server (IP:3000 hoặc https://…)", color = TextSub, fontSize = 14.sp)
                TvInput(
                    value = url,
                    onChange = { url = it },
                    hint = "http://192.168.1.10:3000",
                    keyboardType = KeyboardType.Uri,
                    imeAction = ImeAction.Go,
                    onAction = { connectTo(url) },
                )
                Button(onClick = { connectTo(url) }) {
                    Text(if (checking) "Đang kiểm tra…" else "Kết nối & Lưu")
                }
            }
        }

        if (statusMsg.isNotEmpty()) {
            item {
                Text(statusMsg, color = if (isError) Accent else OkGreen, fontSize = 14.sp)
            }
        }

        // Đăng nhập tài khoản Server (nếu đã kết nối server)
        if (settings.serverUrl.isNotBlank()) {
            item {
                Column(
                    Modifier
                        .fillMaxWidth()
                        .background(Surface, RoundedCornerShape(14.dp))
                        .padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    Text("Tài khoản đồng bộ Server", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    if (user != null) {
                        Text("Đang đăng nhập: ${user!!.name.ifBlank { user!!.email }}", color = OkGreen, fontSize = 14.sp)
                        Button(onClick = { scope.launch { BiiPodRepository.logoutServer(ctx) } }) { Text("Đăng xuất") }
                    } else {
                        TvInput(value = email, onChange = { email = it }, hint = "Email", keyboardType = KeyboardType.Email)
                        TvInput(value = password, onChange = { password = it }, hint = "Mật khẩu", keyboardType = KeyboardType.Password, password = true)
                        Button(
                            onClick = {
                                if (email.isBlank() || password.isBlank() || loggingIn) return@Button
                                loggingIn = true
                                scope.launch {
                                    val res = BiiPodRepository.loginServer(ctx, email.trim(), password)
                                    loggingIn = false
                                    if (res.user != null) {
                                        isError = false
                                        statusMsg = "Đăng nhập thành công! Thư viện sẽ tự đồng bộ."
                                    } else {
                                        isError = true
                                        statusMsg = res.error ?: "Email hoặc mật khẩu không đúng."
                                    }
                                }
                            }
                        ) {
                            Text(if (loggingIn) "Đang đăng nhập…" else "Đăng nhập Server")
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TvInput(
    value: String,
    onChange: (String) -> Unit,
    hint: String,
    keyboardType: KeyboardType = KeyboardType.Text,
    imeAction: ImeAction = ImeAction.Done,
    password: Boolean = false,
    onAction: () -> Unit = {},
) {
    Box(
        Modifier
            .fillMaxWidth(0.7f)
            .background(Surface, RoundedCornerShape(10.dp))
            .border(1.dp, BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 16.dp, vertical = 14.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        if (value.isEmpty()) Text(hint, color = TextSub, fontSize = 16.sp)
        BasicTextField(
            value = value,
            onValueChange = onChange,
            singleLine = true,
            textStyle = TextStyle(color = TextMain, fontSize = 16.sp),
            cursorBrush = SolidColor(Accent),
            visualTransformation = if (password) PasswordVisualTransformation() else VisualTransformation.None,
            keyboardOptions = KeyboardOptions(keyboardType = keyboardType, imeAction = imeAction),
            keyboardActions = KeyboardActions(onGo = { onAction() }, onDone = { onAction() }),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}
