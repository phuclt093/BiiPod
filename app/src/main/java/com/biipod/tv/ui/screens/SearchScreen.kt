package com.biipod.tv.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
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
import android.view.KeyEvent as AndroidKey
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.key.KeyEvent
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalSoftwareKeyboardController
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.ChannelItem
import com.biipod.tv.data.QUICK_SEARCH_CHIPS
import com.biipod.tv.data.SearchProvider
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.AccountBadge
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import com.biipod.tv.data.SearchResponse
import com.biipod.tv.data.HOME_FILTER_TOPICS
import kotlinx.coroutines.Job
import kotlinx.coroutines.isActive
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** Kết quả tìm gần nhất, giữ trong bộ nhớ tiến trình (không ghi đĩa) để quay lại không phải tìm lại. */
private enum class SearchKind(val label: String) { VIDEO("▶ Video"), SHORTS("Shorts"), CHANNEL("◉ Kênh") }

private object SearchMemory {
    var provider: SearchProvider = SearchProvider.YOUTUBE
    var query: String = ""
    var results: List<VideoItem> = emptyList()
    var channels: List<ChannelItem> = emptyList()
    var kind = SearchKind.VIDEO
}

/**
 * Tìm kiếm đa nguồn (YouTube & Bilibili) kèm gợi ý tiếng Việt UTF-8 tức thì.
 */
@Composable
fun SearchScreen(
    onPick: (VideoItem) -> Unit,
    onOpenAccount: () -> Unit,
    onOpenChannel: (String, String) -> Unit = { _, _ -> },
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val libState by BiiPodRepository.library(ctx).state.collectAsState()

    // Khôi phục lần tìm trước: mở kênh / video từ kết quả rồi Back sẽ thấy lại đúng kết quả cũ.
    val saved = SearchMemory
    var provider by remember { mutableStateOf(saved.provider) }
    // TextFieldValue (không chỉ String) để biết vị trí con trỏ khi quyết định D-pad trái/phải thoát khỏi ô.
    var field by remember { mutableStateOf(TextFieldValue(saved.query, TextRange(saved.query.length))) }
    val query = field.text
    var suggestions by remember { mutableStateOf<List<String>>(emptyList()) }
    var results by remember { mutableStateOf(saved.results) }
    var channels by remember { mutableStateOf(saved.channels) }
    var kind by remember { mutableStateOf(saved.kind) }
    var searchJob by remember { mutableStateOf<Job?>(null) }
    var searching by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var fieldFocused by remember { mutableStateOf(false) }
    var lastSearched by remember { mutableStateOf<String?>(saved.query.ifBlank { null }) }
    SideEffect {
        saved.provider = provider; saved.query = lastSearched.orEmpty()
        saved.results = results; saved.channels = channels; saved.kind = kind
    }

    val focus = remember { FocusRequester() }
    val searchButtonFocus = remember { FocusRequester() }
    val focusManager = LocalFocusManager.current
    val keyboard = LocalSoftwareKeyboardController.current
    // Focus sẵn vào ô nhập nhưng KHÔNG bật bàn phím (showKeyboardOnFocus = false): bấm OK mới gõ.
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    LaunchedEffect(query) {
        val q = query.trim()
        if (q.length < 2 || q == lastSearched) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(280)
        suggestions = runCatching { BiiPodRepository.suggest(ctx, q) }.getOrDefault(emptyList())
    }

    fun executeSearch(keyword: String, targetProvider: SearchProvider = provider) {
        val q = keyword.trim()
        searchJob?.cancel()
        results = emptyList()
        channels = emptyList()
        if (q.isEmpty() && kind == SearchKind.CHANNEL) {
            searching = false
            message = "Nhập tên kênh cần tìm."
            lastSearched = null
            return
        }
        lastSearched = q
        field = TextFieldValue(q, TextRange(q.length))
        suggestions = emptyList()
        provider = targetProvider
        // Bilibili không có tìm kênh: luôn về chế độ Video.
        if (targetProvider == SearchProvider.BILIBILI) kind = SearchKind.VIDEO
        val wantChannels = kind == SearchKind.CHANNEL
        val wantShorts = kind == SearchKind.SHORTS
        searching = true
        message = null
        keyboard?.hide()
        searchJob = scope.launch {
            try {
                val resp = if (q.isBlank()) {
                    val key = when {
                        targetProvider == SearchProvider.BILIBILI -> "bilibili"
                        wantShorts -> "shorts"
                        else -> "trending"
                    }
                    val feed = BiiPodRepository.feed(ctx, HOME_FILTER_TOPICS.first { it.key == key })
                    SearchResponse(videos = feed.videos, error = feed.error)
                } else BiiPodRepository.search(ctx, q, targetProvider, wantChannels, wantShorts)
                if (!isActive) return@launch
                results = if (wantChannels) emptyList() else resp.videos
                channels = resp.channels
                if (resp.error != null) {
                    message = resp.error
                } else if (results.isEmpty() && channels.isEmpty()) {
                    message = "Không tìm thấy ${if (wantChannels) "kênh" else "kết quả"} trên ${targetProvider.label} cho \"$q\""
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                if (!isActive) return@launch
                results = emptyList()
                channels = emptyList()
                message = "Lỗi tìm kiếm: ${e.message ?: e.javaClass.simpleName}"
            } finally {
                // Luôn mở khoá: trước đây lỗi bất ngờ làm nút kẹt "Đang tìm…" và chặn mọi lần tìm sau.
                if (isActive) searching = false
            }
        }
    }

    /**
     * D-pad trong ô nhập. Compose 1.7 chỉ tự chuyển focus khi phím đến từ thiết bị D-pad "thật"
     * (bỏ qua thiết bị ảo và sự kiện source = KEYBOARD), nên remote IR/Bluetooth của nhiều TV box
     * bị kẹt trong ô: trái/phải chỉ dời con trỏ, lên/xuống không làm gì. Tự xử lý mọi nguồn phím.
     */
    fun onFieldKey(e: KeyEvent): Boolean {
        val down = e.type == KeyEventType.KeyDown
        val sel = field.selection
        return when (e.nativeKeyEvent.keyCode) {
            AndroidKey.KEYCODE_DPAD_UP -> { if (down) focusManager.moveFocus(FocusDirection.Up); true }
            AndroidKey.KEYCODE_DPAD_DOWN -> {
                if (down) { keyboard?.hide(); focusManager.moveFocus(FocusDirection.Down) }
                true
            }
            // Trái/phải: dời con trỏ như thường; đến mép chữ mới thoát ra menu / nút Tìm.
            AndroidKey.KEYCODE_DPAD_LEFT ->
                if (sel.collapsed && sel.start == 0) { if (down) focusManager.moveFocus(FocusDirection.Left); true } else false
            AndroidKey.KEYCODE_DPAD_RIGHT ->
                if (sel.collapsed && sel.end >= field.text.length) { if (down) runCatching { searchButtonFocus.requestFocus() }; true } else false
            AndroidKey.KEYCODE_DPAD_CENTER -> { if (down) keyboard?.show(); true }
            // Remote gửi ENTER cho nút OK: ô trống thì mở bàn phím; có chữ thì để ImeAction.Search chạy.
            AndroidKey.KEYCODE_ENTER, AndroidKey.KEYCODE_NUMPAD_ENTER ->
                if (query.isBlank()) { if (down) keyboard?.show(); true } else false
            // Back khi bàn phím đã ẩn: rời ô sang nút Tìm (Back lần nữa mới về Trang chủ qua BackHandler).
            // Bàn phím đang mở thì IME tự nuốt Back để đóng bàn phím, sự kiện không tới đây.
            AndroidKey.KEYCODE_BACK, AndroidKey.KEYCODE_ESCAPE -> {
                if (!down) { keyboard?.hide(); runCatching { searchButtonFocus.requestFocus() } }
                true
            }
            else -> false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(horizontal = 16.dp, vertical = 14.dp)
    ) {
        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Tìm kiếm", color = TextMain, fontSize = 24.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.width(8.dp))
            SearchProvider.entries.forEach { p ->
                val active = p == provider
                Button(
                    onClick = {
                        if (p == SearchProvider.BILIBILI) kind = SearchKind.VIDEO
                        provider = p
                        if (query.isNotBlank() || lastSearched != null || results.isNotEmpty()) executeSearch(query, p)
                    },
                    colors = ButtonDefaults.colors(
                        containerColor = if (active) Accent else Surface,
                        contentColor = if (active) Bg else TextMain,
                        focusedContainerColor = TextMain,
                        focusedContentColor = Bg,
                    ),
                ) { Text(p.label, fontSize = 13.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal) }
            }
            if (provider == SearchProvider.YOUTUBE) {
                Text("│", color = TextSub, fontSize = 16.sp)
                SearchKind.entries.forEach { option ->
                    val active = kind == option
                    Button(
                        onClick = {
                            kind = option
                            if (query.isNotBlank() || lastSearched != null || results.isNotEmpty()) executeSearch(query, provider)
                        },
                        colors = ButtonDefaults.colors(
                            containerColor = if (active) Accent else Surface,
                            contentColor = if (active) Bg else TextMain,
                            focusedContainerColor = TextMain,
                            focusedContentColor = Bg,
                        ),
                    ) { Text(option.label, fontSize = 13.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal) }
                }
            }
            Spacer(Modifier.weight(1f))
            AccountBadge(onClick = onOpenAccount)
        }

        Spacer(Modifier.height(14.dp))

        Row(
            Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Box(
                Modifier
                    .weight(1f)
                    .background(Surface, RoundedCornerShape(10.dp))
                    .border(
                        width = if (fieldFocused) 2.dp else 1.dp,
                        color = if (fieldFocused) Accent else BorderSubtle,
                        shape = RoundedCornerShape(10.dp),
                    )
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                contentAlignment = Alignment.CenterStart,
            ) {
                if (query.isEmpty()) {
                    Text(
                        if (provider == SearchProvider.BILIBILI) "Tìm anime, phim, video trên Bilibili…"
                        else "Nhập tên bài hát, phim, kênh…",
                        color = TextSub,
                        fontSize = 16.sp,
                    )
                }
                BasicTextField(
                    value = field,
                    onValueChange = { field = it },
                    singleLine = true,
                    textStyle = TextStyle(color = TextMain, fontSize = 18.sp),
                    cursorBrush = SolidColor(Accent),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search, showKeyboardOnFocus = false),
                    keyboardActions = KeyboardActions(onSearch = { executeSearch(query) }),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focus)
                        .onFocusChanged { fieldFocused = it.isFocused }
                        // Đặt ngoài cùng để nhận phím trước bộ xử lý D-pad nội bộ của BasicTextField.
                        .onPreviewKeyEvent(::onFieldKey),
                )
            }

            Button(
                onClick = { executeSearch(query) },
                modifier = Modifier.focusRequester(searchButtonFocus),
                colors = ButtonDefaults.colors(
                    containerColor = Accent,
                    contentColor = Color.White,
                    focusedContainerColor = TextMain,
                    focusedContentColor = Bg,
                ),
            ) {
                Text(if (searching) "Đang tìm…" else "Tìm", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        if (suggestions.isNotEmpty()) {
            Spacer(Modifier.height(10.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(suggestions) { sug ->
                    Button(
                        onClick = { executeSearch(sug) },
                        colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                    ) { Text(sug, fontSize = 13.sp) }
                }
            }
        }

        if (results.isEmpty() && channels.isEmpty() && !searching) {
            if (libState.recentSearches.isNotEmpty()) {
                Spacer(Modifier.height(16.dp))
                Text("Tìm gần đây", color = TextSub, fontSize = 13.sp)
                Spacer(Modifier.height(8.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    items(libState.recentSearches) { kw ->
                        Button(
                            onClick = { executeSearch(kw) },
                            colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                        ) { Text("↺ $kw", fontSize = 13.sp) }
                    }
                }
            }

            Spacer(Modifier.height(16.dp))
            Text("Gợi ý nhanh", color = TextSub, fontSize = 13.sp)
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                items(QUICK_SEARCH_CHIPS) { kw ->
                    Button(
                        onClick = { executeSearch(kw) },
                        colors = ButtonDefaults.colors(containerColor = Surface, contentColor = TextMain, focusedContainerColor = Accent, focusedContentColor = Color.White),
                    ) { Text(kw, fontSize = 13.sp) }
                }
            }
        }

        Spacer(Modifier.height(16.dp))

        message?.let {
            Text(it, color = Accent, fontSize = 15.sp)
            Spacer(Modifier.height(10.dp))
        }

        if (kind == SearchKind.CHANNEL && channels.isNotEmpty()) {
            // Chế độ "Kênh": lưới thẻ kênh, bấm để mở trang kênh.
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 168.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 36.dp),
            ) {
                items(channels, key = { it.id }) { c ->
                    ChannelCard(
                        name = c.name, avatar = c.avatar, subtitle = c.subsText, verified = c.verified, width = 168,
                        onClick = { onOpenChannel(c.id, c.name) },
                    )
                }
            }
        } else if (results.isNotEmpty() || channels.isNotEmpty()) {
            if (lastSearched.isNullOrBlank()) {
                Text("Gợi ý cho bạn", color = TextMain, fontSize = 18.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
            }
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 164.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
                contentPadding = PaddingValues(bottom = 36.dp),
            ) {
                // Giống YouTube: kênh khớp từ khoá hiện thành hàng riêng ở đầu kết quả.
                if (channels.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
                    Column {
                        Text("Kênh", color = TextSub, fontSize = 13.sp)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(12.dp), contentPadding = PaddingValues(vertical = 6.dp)) {
                            items(channels.take(6), key = { it.id }) { c ->
                                ChannelCard(
                                    name = c.name, avatar = c.avatar, subtitle = c.subsText, verified = c.verified, width = 140,
                                    onClick = { onOpenChannel(c.id, c.name) },
                                )
                            }
                        }
                    }
                }
                items(results, key = { it.id }) { v ->
                    VideoCard(item = v, onClick = { onPick(v) })
                }
            }
        }
    }
}
