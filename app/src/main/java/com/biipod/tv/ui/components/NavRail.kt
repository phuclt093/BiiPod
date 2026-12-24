package com.biipod.tv.ui.components

import androidx.compose.ui.zIndex
import androidx.compose.foundation.focusGroup
import androidx.compose.animation.animateContentSize
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.interaction.collectIsFocusedAsState
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import com.biipod.tv.data.SourceMode
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.RailBg
import com.biipod.tv.ui.theme.SurfaceElevated
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub

data class NavItem(val key: String, val label: String, val glyph: String)

/**
 * Menu dọc bám mép trái chuẩn Android TV, bung rộng mượt khi điều khiển chạm vào.
 * Dùng glyph chữ sẵn trong font hệ thống để box đời cũ vẽ cực nhẹ, 0 giật.
 */
@Composable
fun NavRail(
    items: List<NavItem>,
    selected: String,
    mode: SourceMode,
    onSelect: (String) -> Unit,
    modifier: Modifier = Modifier,
) {
    var expanded by remember { mutableStateOf(false) }

    Column(
        modifier
            .width(72.dp)
            .zIndex(1f)
            .wrapContentWidth(Alignment.Start, unbounded = true)
            .fillMaxHeight()
            .animateContentSize()
            .onFocusChanged { expanded = it.hasFocus }
            .width(if (expanded) 196.dp else 72.dp)
            .background(RailBg)
            .focusGroup()
            // Cuộn được: 7 mục + logo ≈ 456dp, sát chiều cao 540dp của TV khi bật lề an toàn 5–8%.
            // Focus D-pad tự cuộn mục đang chọn vào khung nhìn.
            .verticalScroll(rememberScrollState())
            .padding(vertical = 14.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        // Logo BiiPod thu gọn / bung đủ
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Box(
                Modifier
                    .size(36.dp)
                    .background(Accent, RoundedCornerShape(10.dp)),
                contentAlignment = Alignment.Center,
            ) {
                Text("▶", color = Color.White, fontSize = 16.sp, fontWeight = FontWeight.Bold)
            }
            if (expanded) {
                Column(Modifier.padding(start = 12.dp)) {
                    Text("BiiPod", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                    Text(
                        if (mode == SourceMode.DIRECT) "Trực tiếp" else "Server LAN",
                        color = TextSub,
                        fontSize = 11.sp,
                    )
                }
            }
        }

        Spacer(Modifier.height(10.dp))

        items.forEach { item ->
            RailButton(
                item = item,
                expanded = expanded,
                active = item.key == selected,
                onClick = { onSelect(item.key) },
            )
        }
    }
}

@Composable
private fun RailButton(
    item: NavItem,
    expanded: Boolean,
    active: Boolean,
    onClick: () -> Unit,
) {
    val interaction = remember { MutableInteractionSource() }
    val focused by interaction.collectIsFocusedAsState()

    Surface(
        onClick = onClick,
        interactionSource = interaction,
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(10.dp)),
        colors = ClickableSurfaceDefaults.colors(
            containerColor = if (active) SurfaceElevated else Color.Transparent,
            focusedContainerColor = Color.White,
        ),
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 10.dp)
            .height(46.dp),
    ) {
        Row(
            Modifier.fillMaxSize().padding(horizontal = 12.dp),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                item.glyph,
                modifier = Modifier.width(28.dp),
                textAlign = androidx.compose.ui.text.style.TextAlign.Center,
                fontSize = 18.sp,
                color = if (focused) RailBg else if (active) Accent else TextSub,
            )
            if (expanded) {
                Text(
                    item.label,
                    fontSize = 16.sp,
                    color = if (focused) RailBg else if (active) Accent else TextMain,
                    fontWeight = if (active || focused) FontWeight.SemiBold else FontWeight.Normal,
                    modifier = Modifier.padding(start = 14.dp),
                )
            }
        }
    }
}
