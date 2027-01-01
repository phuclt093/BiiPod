package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.ui.graphics.Brush
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.focusGroup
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
import com.biipod.tv.data.HOME_FILTER_TOPICS
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.AccountBadge
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.SurfaceElevated
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.flow.distinctUntilChanged
import kotlinx.coroutines.withContext

/**
 * Trang chủ Android TV tối giản, gọn mắt:
 * - Các tab lọc (Tất cả · Thịnh hành · Âm nhạc · Phim · Bilibili · Trực tiếp)
 * - Nút Tìm kiếm / Cập nhật / Tài khoản nằm gọn trong menu trái (không lặp lại gây rối)
 */
@Composable
fun HomeScreen(
    shortsOnly: Boolean,
    settings: AppSettingsSnapshot,
    onPick: (VideoItem) -> Unit,
    onSettings: () -> Unit,
    onOpenAccount: () -> Unit,
) {
    val ctx = LocalContext.current
    val libState by BiiPodRepository.library(ctx).state.collectAsState()

    var selectedTopicKey by remember { mutableStateOf(if (shortsOnly) "shorts" else "all") }
    var rows by remember { mutableStateOf<List<Pair<String, List<VideoItem>>>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var loadedCount by remember { mutableIntStateOf(0) }
    var loadingMore by remember { mutableStateOf(false) }
    var refreshNonce by remember { mutableIntStateOf(0) }

    val unfinished = remember(libState.history) {
        libState.history.filter { !it.isLive && it.watchProgress > 0f && it.watchProgress < 0.95f }
            .distinctBy { it.id }.take(12)
    }
    val recommendations = remember(rows, libState.history, selectedTopicKey) {
        if (selectedTopicKey != "all") rows else {
            val watched = libState.history.filter { it.watchProgress >= 0.95f }.mapTo(hashSetOf()) { it.id }
            rows.map { (label, videos) -> label to videos.sortedBy { it.id in watched } }
        }
    }
    val listState = key(selectedTopicKey) { rememberLazyListState() }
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

        val nonEmpty = result.map { (label, videos) -> label to videos.distinctBy { it.id } }.filter { it.second.isNotEmpty() }
        rows = rows + nonEmpty
        loadedCount += slice.size
        loadingMore = false
        loading = false

        if (rows.isEmpty() && loadedCount >= BIIPOD_TOPICS.size) {
            error = if (settings.mode == SourceMode.SERVER) {
                "Không lấy được video từ server ${settings.serverUrl}."
            } else {
                "Không tải được video. Kiểm tra kết nối mạng rồi bấm Làm mới."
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
            do {
                loadNextBatch(forceRefresh = refreshNonce > 0)
            } while (rows.isEmpty() && loadedCount < BIIPOD_TOPICS.size)
        } else {
            val topic = HOME_FILTER_TOPICS.firstOrNull { it.key == selectedTopicKey } ?: HOME_FILTER_TOPICS.first()
            val resp = BiiPodRepository.feed(ctx, topic, forceRefresh = refreshNonce > 0)
            rows = if (resp.videos.isNotEmpty()) listOf(topic.label to resp.videos.distinctBy { it.id }) else emptyList()
            error = if (resp.videos.isEmpty()) (resp.error ?: "Chưa có video cho mục ${topic.label}") else null
            loading = false
        }
    }

    LaunchedEffect(listState, rows.size, loadedCount, selectedTopicKey, refreshNonce, settings.mode, settings.serverUrl) {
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
            .background(Brush.verticalGradient(listOf(SurfaceElevated, Bg, Bg)))
    ) {
        // 1 hàng duy nhất ở trên: Logo + 6 bộ lọc tinh gọn + nút ↻ nhỏ gọn
        Row(
            Modifier
                .fillMaxWidth()
                .padding(horizontal = 20.dp, vertical = 8.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Column {
                Text("BiiPod", color = Accent, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                if (settings.seasonal) HolidayLabel()
            }

            if (shortsOnly) {
                Text("Shorts", modifier = Modifier.weight(1f), color = TextMain, fontSize = 20.sp)
            } else LazyRow(
                Modifier.weight(1f),
                contentPadding = PaddingValues(horizontal = 6.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                item {
                    FilterTab(
                        label = "Tất cả",
                        selected = selectedTopicKey == "all",
                        modifier = Modifier.focusRequester(firstFocus),
                        onClick = { selectedTopicKey = "all" },
                    )
                }
                items(HOME_FILTER_TOPICS.filterNot { it.key == "shorts" }, key = { it.key }) { t ->
                    FilterTab(
                        label = t.label,
                        selected = selectedTopicKey == t.key,
                        onClick = { selectedTopicKey = t.key },
                    )
                }
            }

            Button(
                modifier = if (shortsOnly) Modifier.focusRequester(firstFocus) else Modifier,
                onClick = { refreshNonce++ },
                colors = ButtonDefaults.colors(
                    containerColor = Surface,
                    contentColor = TextSub,
                    focusedContainerColor = Accent,
                    focusedContentColor = Bg,
                ),
            ) { Text("↻", fontSize = 15.sp, fontWeight = FontWeight.Bold) }

            AccountBadge(onClick = onOpenAccount, compact = true)
        }

        when {
            loading -> Box(Modifier.fillMaxSize(), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Đang tải video…", color = TextMain, fontSize = 18.sp)
                    Spacer(Modifier.height(6.dp))
                    Text("YouTube & Bilibili · H.264 ${settings.maxHeight}p", color = TextSub, fontSize = 13.sp)
                }
            }

            error != null -> Column(
                Modifier.fillMaxSize().padding(48.dp),
                verticalArrangement = Arrangement.Center,
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(error!!, color = TextMain, fontSize = 16.sp)
                Spacer(Modifier.height(16.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                    Button(onClick = { refreshNonce++ }) { Text("Thử lại") }
                    Button(onClick = onSettings) { Text("Cài đặt") }
                }
            }

            else -> LazyColumn(
                state = listState,
                contentPadding = PaddingValues(top = 8.dp, bottom = 44.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                if (selectedTopicKey == "all" && unfinished.isNotEmpty()) {
                    item(key = "continue_watching") {
                        VideoShelf(
                            title = "Tiếp tục xem",
                            videos = unfinished,
                            large = settings.largeCards,
                            onPick = onPick,
                        )
                    }
                }

                items(recommendations, key = { it.first }) { (label, videos) ->
                    VideoShelf(title = label, videos = videos, large = settings.largeCards, onPick = onPick)
                }

                if (loadingMore) {
                    item(key = "loading_more") {
                        Text(
                            "Đang nạp thêm…",
                            color = TextSub,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(start = 40.dp),
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun VideoShelf(
    large: Boolean,
    title: String,
    videos: List<VideoItem>,
    onPick: (VideoItem) -> Unit,
) {
    BoxWithConstraints(Modifier.fillMaxWidth()) {
        // Chừa một phần ảnh kế tiếp để gợi ý cuộn ngang.
        val available = maxWidth.value - 16f
        val count = (available / (if (large) 238f else 175f)).toInt().coerceIn(2, 8)
        val scrollable = videos.size > count
        val preview = if (scrollable) available * 0.06f else 16f
        val gaps = if (scrollable) count else count - 1
        val cardWidth = ((available - preview - gaps * 8f) / count).toInt().coerceIn(128, 300)
        Column {
            Row(Modifier.fillMaxWidth().padding(horizontal = 20.dp), verticalAlignment = Alignment.CenterVertically) {
                Box(Modifier.size(4.dp, 18.dp).background(Accent, androidx.compose.foundation.shape.CircleShape))
                Spacer(Modifier.width(9.dp))
                Text(
                    text = title,
                    color = TextMain,
                    fontSize = 18.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.weight(1f),
                )
                Text(if (scrollable) "${videos.size} video  ›" else "${videos.size} video",
                    color = TextSub, fontSize = 12.sp)
            }
            LazyRow(
                modifier = Modifier.focusGroup(),
                contentPadding = PaddingValues(horizontal = 16.dp, vertical = 3.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                items(videos, key = { "${title}_${it.id}" }) { v ->
                    VideoCard(item = v, width = cardWidth, onClick = { onPick(v) })
                }
            }
        }
    }
}

@Composable
private fun FilterTab(
    label: String,
    selected: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Button(
        onClick = onClick,
        modifier = modifier,
        colors = ButtonDefaults.colors(
            containerColor = if (selected) Accent else Surface,
            contentColor = if (selected) Bg else TextMain,
            focusedContainerColor = TextMain,
            focusedContentColor = Bg,
        ),
    ) {
        Text(label, maxLines = 1, fontSize = 14.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal)
    }
}
