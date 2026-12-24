package com.biipod.tv.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface as CardSurface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub

/**
 * Logo / Avatar tài khoản nằm cố định ở góc trên bên phải màn hình TV:
 * - Khi ĐÃ đăng nhập: vòng tròn màu (logo G / chữ cái đầu / SĐT) + chấm xanh online + tên tài khoản.
 * - Khi CHƯA đăng nhập: nút gọn "☺ Đăng nhập" để nhận biết ngay và bấm đăng nhập 1 chạm.
 */
@Composable
fun AccountBadge(
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    compact: Boolean = false,
) {
    val ctx = LocalContext.current
    val libState by BiiPodRepository.library(ctx).state.collectAsState()
    val serverUser by BiiPodRepository.user.collectAsState()

    val isServerSignedIn = serverUser != null
    val localAcc = libState.activeAccount
    val isSignedIn = isServerSignedIn || localAcc.provider != "guest"

    val displayName = when {
        isServerSignedIn -> serverUser!!.name.ifBlank { serverUser!!.email.substringBefore("@").ifBlank { "Google" } }
        isSignedIn -> localAcc.name.ifBlank { localAcc.identifier.ifBlank { "Tài khoản" } }
        else -> "Đăng nhập"
    }

    val providerKey = when {
        isServerSignedIn -> "google"
        else -> localAcc.provider
    }

    val providerTag = when (providerKey) {
        "google", "server" -> "Google"
        "phone" -> "SĐT"
        "qr" -> "QR"
        else -> ""
    }

    val avatarColor = when (providerKey) {
        "google", "server" -> Color(0xFF4285F4)
        "phone" -> Color(0xFF16A34A)
        "qr" -> Color(0xFF8B5CF6)
        else -> Color(0xFF2D3348)
    }

    val avatarGlyph = when {
        !isSignedIn -> "☺"
        providerKey == "google" || providerKey == "server" -> "G"
        providerKey == "phone" -> displayName.firstOrNull { it.isLetter() }?.uppercaseChar()?.toString() ?: "☎"
        else -> displayName.firstOrNull()?.uppercaseChar()?.toString() ?: "U"
    }

    Surface(
        onClick = onClick,
        modifier = modifier,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(999.dp)),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.05f),
        border = ClickableSurfaceDefaults.border(
            border = Border(
                border = androidx.compose.foundation.BorderStroke(
                    width = 1.dp,
                    color = if (isSignedIn) OkGreen.copy(alpha = 0.55f) else BorderSubtle,
                ),
                shape = RoundedCornerShape(999.dp),
            ),
            focusedBorder = Border(
                border = androidx.compose.foundation.BorderStroke(2.dp, Color.White),
                shape = RoundedCornerShape(999.dp),
            ),
        ),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = CardSurface,
            focusedContainerColor = Accent,
        ),
    ) {
        Row(
            Modifier.padding(start = 6.dp, end = if (compact) 6.dp else 12.dp, top = 5.dp, bottom = 5.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(8.dp),
        ) {
            Box(Modifier.size(30.dp)) {
                Box(
                    Modifier
                        .fillMaxSize()
                        .clip(CircleShape)
                        .background(avatarColor),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = avatarGlyph,
                        color = Color.White,
                        fontSize = if (isSignedIn) 14.sp else 15.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }
                if (isSignedIn) {
                    Box(
                        Modifier
                            .size(10.dp)
                            .align(Alignment.BottomEnd)
                            .clip(CircleShape)
                            .background(OkGreen)
                            .border(1.5.dp, Bg, CircleShape)
                    )
                }
            }

            if (!compact) Column(Modifier.widthIn(max = 128.dp)) {
                Text(
                    text = displayName,
                    color = if (isSignedIn) TextMain else TextSub,
                    fontSize = 12.sp,
                    fontWeight = if (isSignedIn) FontWeight.SemiBold else FontWeight.Medium,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                if (isSignedIn && providerTag.isNotEmpty()) {
                    Text(
                        text = "● $providerTag",
                        color = OkGreen,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Medium,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}
