package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BIIPOD_TOPICS
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

/**
 * Trang chủ Android TV Box:
 * - Nạp theo đợt 3 hàng (giữ RAM thấp ổn định trên TV Box 1–2GB)
 * - Có hàng "Tiếp tục xem" lấy từ lịch sử cục bộ ngay trên cùng
 * - Thanh lọc chủ đề nhanh + nút Làm mới & Tìm kiếm
 */
@Composable
fun HomeScreen(
    settings: AppSettingsSnapshot,
    onPick: (VideoItem) -> Unit,
    onSearch: () -> Unit,
    onUpdate: () -> Unit,
    onSettings: () -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val libState by BiiPodRepository.library(ctx).state.collectAsState()

    var selectedTopicKey by remember { mutableStateOf("all") }
    var rows by remember { mutableStateOf<List<Pair<String, List<VideoItem>>>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var loadedCount by remember { mutableIntStateOf(0) }
    var loadingMore by remember { mutableStateOf(false) }
    var refreshNonce by remember { mutableIntStateOf(0) }

    val listState = rememberLazyListState()
    val firstFocus = remember { FocusRequester() }
    val batchSize = 3

    suspend fun loadNextBatch(forceRefresh: Boolean = false) {
        if (selectedTopicKey != "all") return
        if (loadedCount >= BIIPOD_TOPICS.size || loadingMore) return
        loadingMore = true

        val slice = BIIPOD_TOPICS.drop(loadedCount).take(batchSize)
        val result = withContext(Dispatchers.IO) {
            slice.map { topic ->
                async {
                    val resp = BiiPodRepository.feed(ctx, topic, forceRefresh)
                    topic.label to resp.videos
                }
            }.awaitAll()
        }

        val nonEmpty = result.filter { it.second.isNotEmpty() }
        rows = rows + nonEmpty
        loadedCount += slice.size
        loadingMore = false
        loading = false

        if (rows.isEmpty() && loadedCount >= BIIPOD_TOPICS.size) {
            error = if (settings.mode == SourceMode.SERVER) {
                "Không lấy được video từ server ${settings.serverUrl}. Kiểm tra lại kết nối hoặc chuyển sang chế độ Trực tiếp."
            } else {
                "Không tải được dữ liệu YouTube. Kiểm tra kết nối Wi-Fi / mạng LAN của TV Box rồi bấm Thử lại."
            }
        }
    }

    LaunchedEffect(settings.mode, settings.serverUrl, selectedTopicKey, refreshNonce) {
        loading = true
        error = null
        rows = emptyList()
        loadedCount = 0
        loadingMore = false

        if (selectedTopicKey == "all") {
            loadNextBatch(forceRefresh = refreshNonce > 0)
        } else {
            val topic = BIIPOD_TOPICS.firstOrNull { it.key == selectedTopicKey } ?: BIIPOD_TOPICS.first()
            val resp = BiiPodRepository.feed(ctx, topic, forceRefresh = refreshNonce > 0)
            rows = if (resp.videos.isNotEmpty()) listOf(topic.label to resp.videos) else emptyList()
            error = if (resp.videos.isEmpty()) (resp.error ?: "Chưa có video cho mục ${topic.label}") else null
            loading = false
        }
    }

    // Tự nạp thêm đợt kế tiếp khi cuộn gần cuối danh sách
    LaunchedEffect(listState, rows.size, selectedTopicKey) {
        if (selectedTopicKey != "all") return@LaunchedEffect
        snapshotFlow { listState.layoutInfo.visibleItemsInfo.lastOrNull()?.index ?: 0 }
            .distinctUntilChanged()
            .collect { last ->
                if (rows.isNotEmpty() && last >= rows.size - 2) {
                    loadNextBatch()
                }
            }
    }

    LaunchedEffect(Unit) { runCatching { firstFocus.requestFocus() } }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
    ) {
        // Thanh tiêu đề + nút nhanh (chừa safe margin overscan cho TV cũ)
        Row(
            Modifier
                .fillMaxWidth()
                .padding(start = 40.dp, end = 48.dp, top = 24.dp, bottom = 10.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("BiiPod", color = Accent, fontSize = 26.sp, fontWeight = FontWeight.Bold)
                Text(
                    if (settings.mode == SourceMode.DIRECT) "Trực tiếp · Không quảng cáo" else "Server · ${settings.serverUrl}",
                    color = TextSub,
                    fontSize = 13.sp,
                )
            }
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                Button(
                    onClick = onSearch,
                    modifier = Modifier.focusRequester(firstFocus),
                    colors = ButtonDefaults.colors(
                        containerColor = Surface,
                        contentColor = TextMain,
                        focusedContainerColor = Accent,
                        focusedContentColor = Color.White,
                    ),
                ) { Text("⌕ Tìm kiếm", fontSize = 14.sp) }

                Button(
                    onClick = { refreshNonce++ },
                    colors = ButtonDefaults.colors(
                        containerColor = Surface,
                        contentColor = TextMain,
                        focusedContainerColor = Accent,
                        focusedContentColor = Color.White,
                    ),
                ) { Text("↻ Làm mới", fontSize = 14.sp) }

                Button(
                    onClick = onUpdate,
                    colors = ButtonDefaults.colors(
                        containerColor = Surface,
                        contentColor = TextMain,
                        focusedContainerColor = Accent,
                        focusedContentColor = Color.White,
                    ),
                ) { Text("🔄 Cập nhật", fontSize = 14.sp) }
            }
        }

        // Thanh chip chủ đề ngang
        LazyRow(
            contentPadding = PaddingValues(horizontal = 40.dp, vertical = 6.dp),
            horizontalArrangement = Arrangement.spacedBy(10.dp),
        ) {
            item {
                TopicChip(
                    label = "Tất cả",
                    selected = selectedTopicKey == "all",
                    onClick = { selectedTopicKey = "all" },
                )
            }
            items(BIIPOD_TOPICS, key = { it.key }) { t ->
                TopicChip(
                    label = t.label,
                    selected = selectedTopicKey == t.key,
                    onClick = { selectedTopicKey = t.key },
                )
            }
        }

        Spacer(Modifier.height(6.dp))

        when {
            loading -> Box(Modifier.fillMaxSize(), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Đang tải video cho bạn…", color = TextMain, fontSize = 18.sp)
                    Spacer(Modifier.height(6.dp))
                    Text("BiiPod tối ưu sẵn H.264 / ${settings.maxHeight}p cho TV Box", color = TextSub, fontSize = 13.sp)
                }
            }

            error != null -> Column(
                Modifier.fillMaxSize().padding(40.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(error!!, color = TextMain, fontSize = 16.sp)
                Spacer(Modifier.height(18.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = { refreshNonce++ }) { Text("Thử lại") }
                    Button(onClick = onSettings) { Text("Mở Cài đặt") }
                }
            }

            else -> LazyColumn(
                state = listState,
                contentPadding = PaddingValues(top = 8.dp, bottom = 44.dp),
                verticalArrangement = Arrangement.spacedBy(26.dp),
            ) {
                // Hàng Tiếp tục xem nếu người dùng đã xem video trước đó
                if (selectedTopicKey == "all" && libState.history.isNotEmpty()) {
                    item(key = "continue_watching") {
                        VideoShelf(
                            title = "Tiếp tục xem",
                            videos = libState.history.take(12),
                            onPick = onPick,
                        )
                    }
                }

                items(rows, key = { it.first }) { (label, videos) ->
                    VideoShelf(title = label, videos = videos, onPick = onPick)
                }

                if (loadingMore) {
                    item(key = "loading_more") {
                        Text(
                            "Đang nạp thêm chủ đề…",
                            color = TextSub,
                            fontSize = 14.sp,
                            modifier = Modifier.padding(start = 36.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun VideoShelf(
    title: String,
    videos: List<VideoItem>,
    onPick: (VideoItem) -> Unit,
) {
    Column {
        Text(
            text = title,
            color = TextMain,
            fontSize = 19.sp,
            fontWeight = FontWeight.SemiBold,
            modifier = Modifier.padding(start = 40.dp, bottom = 6.dp),
        )
        LazyRow(
            contentPadding = PaddingValues(horizontal = 40.dp, vertical = 4.dp),
            horizontalArrangement = Arrangement.spacedBy(14.dp),
        ) {
            items(videos, key = { "${title}_${it.id}" }) { v ->
                VideoCard(item = v, onClick = { onPick(v) })
            }
        }
    }
}

@Composable
private fun TopicChip(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
) {
    Button(
        onClick = onClick,
        colors = ButtonDefaults.colors(
            containerColor = if (selected) Accent else Surface,
            contentColor = Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black,
        ),
    ) {
        Text(label, fontSize = 13.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
    }
}
