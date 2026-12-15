package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.launch

private val LIBRARY_TABS = listOf(
    "history" to "Đã xem",
    "later" to "Xem sau",
    "liked" to "Đã thích",
)

/**
 * Thư viện cục bộ trên TV Box (hoạt động ngay không cần đăng nhập) + tự gộp dữ liệu
 * từ server ViTube nếu người dùng đang ở chế độ Server và đã đăng nhập.
 */
@Composable
fun LibraryScreen(
    settings: AppSettingsSnapshot,
    onPick: (VideoItem) -> Unit,
    onOpenServerSetup: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val localState by BiiPodRepository.library(ctx).state.collectAsState()
    val user by BiiPodRepository.user.collectAsState()

    var activeTab by remember { mutableStateOf("history") }
    var serverItems by remember { mutableStateOf<List<VideoItem>>(emptyList()) }

    LaunchedEffect(activeTab, user, settings.mode, settings.serverUrl) {
        serverItems = if (settings.mode == SourceMode.SERVER && user != null) {
            BiiPodRepository.serverLibrary(ctx, activeTab)
        } else {
            emptyList()
        }
    }

    val localItems = when (activeTab) {
        "later" -> localState.later
        "liked" -> localState.liked
        else -> localState.history
    }

    val mergedItems = remember(localItems, serverItems) {
        (localItems + serverItems).distinctBy { it.id }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(horizontal = 36.dp, vertical = 24.dp)
    ) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("Thư viện", color = TextMain, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Text(
                    when {
                        user != null -> "Đã đồng bộ tài khoản: ${user!!.name.ifBlank { user!!.email }}"
                        settings.mode == SourceMode.SERVER -> "Đang lưu trên TV Box (đăng nhập server để đồng bộ PC)"
                        else -> "Lưu ngay trên TV Box · Tự nhớ vị trí xem dở"
                    },
                    color = TextSub,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(top = 4.dp),
                )
            }

            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (settings.mode == SourceMode.SERVER && user == null) {
                    Button(onClick = onOpenServerSetup) { Text("Đăng nhập Server") }
                }
                if (localItems.isNotEmpty()) {
                    Button(
                        onClick = { scope.launch { BiiPodRepository.library(ctx).clearList(activeTab) } },
                        colors = ButtonDefaults.colors(
                            containerColor = Surface,
                            contentColor = TextMain,
                            focusedContainerColor = Accent,
                            focusedContentColor = Color.White,
                        ),
                    ) { Text("Xóa mục này") }
                }
            }
        }

        Spacer(Modifier.height(18.dp))

        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
            items(LIBRARY_TABS) { (key, label) ->
                val count = when (key) {
                    "later" -> localState.later.size
                    "liked" -> localState.liked.size
                    else -> localState.history.size
                }
                val selected = key == activeTab
                Button(
                    onClick = { activeTab = key },
                    colors = ButtonDefaults.colors(
                        containerColor = if (selected) Accent else Surface,
                        contentColor = Color.White,
                        focusedContainerColor = Color.White,
                        focusedContentColor = Color.Black,
                    ),
                ) {
                    Text(if (count > 0) "$label ($count)" else label, fontSize = 14.sp)
                }
            }
        }

        Spacer(Modifier.height(22.dp))

        if (mergedItems.isEmpty()) {
            Box(Modifier.fillMaxSize(), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Danh sách này đang trống", color = TextMain, fontSize = 18.sp)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        "Khi đang xem video, bấm phím Lên trên remote để lưu Xem sau hoặc Thích.",
                        color = TextSub,
                        fontSize = 14.sp,
                    )
                }
            }
        } else {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(250.dp),
                contentPadding = PaddingValues(bottom = 36.dp),
                horizontalArrangement = Arrangement.spacedBy(18.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
            ) {
                items(mergedItems, key = { it.id }) { v ->
                    VideoCard(item = v, onClick = { onPick(v) })
                }
            }
        }
    }
}
