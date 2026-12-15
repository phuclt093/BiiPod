package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.Playlist
import com.biipod.tv.data.QUICK_PLAYLIST_NAMES
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.launch

private val LIBRARY_TABS = listOf(
    "playlists" to "Danh sách phát",
    "history" to "Đã xem",
    "later" to "Xem sau",
    "liked" to "Đã thích",
)

/**
 * Thư viện TV Box đầy đủ: Danh sách phát (tạo/xóa/phát liên tục), Đã xem, Xem sau, Đã thích.
 */
@Composable
fun LibraryScreen(
    settings: AppSettingsSnapshot,
    onPick: (VideoItem, List<VideoItem>) -> Unit,
    onOpenAccount: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val localState by BiiPodRepository.library(ctx).state.collectAsState()
    val serverUser by BiiPodRepository.user.collectAsState()

    var activeTab by remember { mutableStateOf("playlists") }
    var selectedPlaylistId by remember { mutableStateOf<String?>(null) }
    var showCreateBox by remember { mutableStateOf(false) }
    var newPlaylistName by remember { mutableStateOf("") }
    var toast by remember { mutableStateOf("") }
    var serverItems by remember { mutableStateOf<List<VideoItem>>(emptyList()) }

    LaunchedEffect(activeTab, serverUser, settings.mode, settings.serverUrl) {
        serverItems = if (activeTab != "playlists" && settings.mode == SourceMode.SERVER && serverUser != null) {
            BiiPodRepository.serverLibrary(ctx, activeTab)
        } else {
            emptyList()
        }
    }

    val selectedPlaylist: Playlist? = localState.playlists.firstOrNull { it.id == selectedPlaylistId }
        ?: localState.playlists.firstOrNull()

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(horizontal = 44.dp, vertical = 24.dp)
    ) {
        Row(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column {
                Text("Thư viện", color = TextMain, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                val accName = serverUser?.name?.ifBlank { serverUser?.email } ?: localState.activeAccount.name
                Text(
                    "Tài khoản: $accName · ${localState.playlists.size} danh sách phát",
                    color = TextSub,
                    fontSize = 13.sp,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                if (activeTab == "playlists") {
                    Button(
                        onClick = { showCreateBox = !showCreateBox },
                        colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                    ) { Text(if (showCreateBox) "Đóng" else "+ Tạo danh sách phát", fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
                } else {
                    val curLocal = when (activeTab) {
                        "later" -> localState.later
                        "liked" -> localState.liked
                        else -> localState.history
                    }
                    if (curLocal.isNotEmpty()) {
                        Button(
                            onClick = { scope.launch { BiiPodRepository.library(ctx).clearList(activeTab) } },
                            colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Xóa mục này", fontSize = 13.sp) }
                    }
                }
                if (localState.activeAccount.provider == "guest" && serverUser == null) {
                    Button(
                        onClick = onOpenAccount,
                        colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                    ) { Text("Đăng nhập", fontSize = 13.sp) }
                }
            }
        }

        if (toast.isNotEmpty()) {
            Text(toast, color = OkGreen, fontSize = 13.sp, modifier = Modifier.padding(top = 6.dp))
        }

        Spacer(Modifier.height(14.dp))

        // 4 tab chính
        LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
            items(LIBRARY_TABS) { (key, label) ->
                val count = when (key) {
                    "playlists" -> localState.playlists.size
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
                ) { Text(if (count > 0) "$label ($count)" else label, fontSize = 13.sp) }
            }
        }

        // Hộp tạo Danh sách phát mới (có tên gợi ý bấm 1 chạm cho remote!)
        if (activeTab == "playlists" && showCreateBox) {
            Spacer(Modifier.height(14.dp))
            Column(
                Modifier
                    .fillMaxWidth()
                    .background(Surface, RoundedCornerShape(12.dp))
                    .padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    Box(
                        Modifier
                            .weight(1f)
                            .background(Bg, RoundedCornerShape(8.dp))
                            .border(1.dp, BorderSubtle, RoundedCornerShape(8.dp))
                            .padding(horizontal = 14.dp, vertical = 12.dp),
                    ) {
                        if (newPlaylistName.isEmpty()) {
                            Text("Nhập tên danh sách phát (hoặc chọn nhanh bên dưới)…", color = TextSub, fontSize = 14.sp)
                        }
                        BasicTextField(
                            value = newPlaylistName,
                            onValueChange = { newPlaylistName = it },
                            singleLine = true,
                            textStyle = TextStyle(color = TextMain, fontSize = 15.sp),
                            cursorBrush = SolidColor(Accent),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done),
                            keyboardActions = KeyboardActions(onDone = {
                                if (newPlaylistName.isNotBlank()) {
                                    scope.launch {
                                        val pl = BiiPodRepository.library(ctx).createPlaylist(newPlaylistName)
                                        selectedPlaylistId = pl.id
                                        newPlaylistName = ""
                                        showCreateBox = false
                                        toast = "✓ Đã tạo danh sách: ${pl.name}"
                                    }
                                }
                            }),
                            modifier = Modifier.fillMaxWidth(),
                        )
                    }
                    Button(
                        onClick = {
                            if (newPlaylistName.isBlank()) return@Button
                            scope.launch {
                                val pl = BiiPodRepository.library(ctx).createPlaylist(newPlaylistName)
                                selectedPlaylistId = pl.id
                                newPlaylistName = ""
                                showCreateBox = false
                                toast = "✓ Đã tạo danh sách: ${pl.name}"
                            }
                        },
                        colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                    ) { Text("Tạo ngay", fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
                }
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(QUICK_PLAYLIST_NAMES) { preset ->
                        Button(
                            onClick = {
                                scope.launch {
                                    val pl = BiiPodRepository.library(ctx).createPlaylist(preset)
                                    selectedPlaylistId = pl.id
                                    showCreateBox = false
                                    toast = "✓ Đã tạo danh sách: ${pl.name}"
                                }
                            },
                            colors = ButtonDefaults.colors(containerColor = Bg, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("+ $preset", fontSize = 12.sp) }
                    }
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        if (activeTab == "playlists") {
            if (localState.playlists.isEmpty()) {
                Box(Modifier.fillMaxSize(), Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Chưa có danh sách phát nào", color = TextMain, fontSize = 18.sp)
                        Text("Bấm '+ Tạo danh sách phát' hoặc bấm '+ List' khi đang xem video để lưu.", color = TextSub, fontSize = 14.sp)
                        Button(
                            onClick = { showCreateBox = true },
                            colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                        ) { Text("+ Tạo danh sách phát đầu tiên") }
                    }
                }
            } else {
                // Hàng chọn từng Playlist
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(localState.playlists, key = { it.id }) { pl ->
                        val active = pl.id == selectedPlaylist?.id
                        Button(
                            onClick = { selectedPlaylistId = pl.id },
                            colors = ButtonDefaults.colors(
                                containerColor = if (active) Color(0xFF2B3044) else Surface,
                                contentColor = TextMain,
                                focusedContainerColor = Accent,
                                focusedContentColor = Color.White,
                            ),
                        ) { Text("${pl.name} (${pl.items.size})", fontSize = 13.sp) }
                    }
                }

                selectedPlaylist?.let { pl ->
                    Spacer(Modifier.height(12.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        if (pl.items.isNotEmpty()) {
                            Button(
                                onClick = { onPick(pl.items.first(), pl.items) },
                                colors = ButtonDefaults.colors(containerColor = Accent, contentColor = Color.White, focusedContainerColor = Color.White, focusedContentColor = Color.Black),
                            ) { Text("▶ Phát tất cả (${pl.items.size} video)", fontSize = 13.sp, fontWeight = FontWeight.SemiBold) }
                        }
                        Button(
                            onClick = {
                                scope.launch {
                                    BiiPodRepository.library(ctx).deletePlaylist(pl.id)
                                    selectedPlaylistId = null
                                    toast = "Đã xóa danh sách: ${pl.name}"
                                }
                            },
                            colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextSub, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("Xóa danh sách", fontSize = 13.sp) }
                    }

                    Spacer(Modifier.height(14.dp))
                    if (pl.items.isEmpty()) {
                        Text("Danh sách \"${pl.name}\" chưa có video. Khi xem video, bấm '+ List' để thêm vào đây!", color = TextSub, fontSize = 14.sp)
                    } else {
                        LazyVerticalGrid(
                            columns = GridCells.Adaptive(248.dp),
                            contentPadding = PaddingValues(bottom = 36.dp),
                            horizontalArrangement = Arrangement.spacedBy(14.dp),
                            verticalArrangement = Arrangement.spacedBy(16.dp),
                        ) {
                            items(pl.items, key = { "${pl.id}_${it.id}" }) { v ->
                                VideoCard(item = v, onClick = { onPick(v, pl.items) })
                            }
                        }
                    }
                }
            }
        } else {
            val localItems = when (activeTab) {
                "later" -> localState.later
                "liked" -> localState.liked
                else -> localState.history
            }
            val merged = remember(localItems, serverItems) { (localItems + serverItems).distinctBy { it.id } }

            if (merged.isEmpty()) {
                Box(Modifier.fillMaxSize(), Alignment.Center) {
                    Text("Danh sách này đang trống.", color = TextSub, fontSize = 16.sp)
                }
            } else {
                LazyVerticalGrid(
                    columns = GridCells.Adaptive(248.dp),
                    contentPadding = PaddingValues(bottom = 36.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    items(merged, key = { it.id }) { v ->
                        VideoCard(item = v, onClick = { onPick(v, merged) })
                    }
                }
            }
        }
    }
}
