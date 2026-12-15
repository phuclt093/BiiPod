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
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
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
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.QUICK_SEARCH_CHIPS
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.BorderSubtle
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/**
 * Màn hình Tìm kiếm tối ưu cho Remote TV:
 * - Gợi ý từ khóa tiếng Việt tức thì (bấm D-Pad chọn ngay không phải gõ hết)
 * - Lịch sử tìm kiếm gần đây & từ khóa phổ biến chọn bằng 1 bấm
 */
@Composable
fun SearchScreen(onPick: (VideoItem) -> Unit) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val libState by BiiPodRepository.library(ctx).state.collectAsState()

    var query by remember { mutableStateOf("") }
    var suggestions by remember { mutableStateOf<List<String>>(emptyList()) }
    var results by remember { mutableStateOf<List<VideoItem>>(emptyList()) }
    var searching by remember { mutableStateOf(false) }
    var message by remember { mutableStateOf<String?>(null) }
    var fieldFocused by remember { mutableStateOf(false) }

    val focus = remember { FocusRequester() }
    LaunchedEffect(Unit) { runCatching { focus.requestFocus() } }

    // Gợi ý từ khóa UTF-8 sau khi dừng gõ 280ms
    LaunchedEffect(query) {
        val q = query.trim()
        if (q.length < 2) {
            suggestions = emptyList()
            return@LaunchedEffect
        }
        delay(280)
        suggestions = BiiPodRepository.suggest(ctx, q)
    }

    fun executeSearch(keyword: String) {
        val q = keyword.trim()
        if (q.isEmpty() || searching) return
        query = q
        searching = true
        message = null
        scope.launch {
            val resp = BiiPodRepository.search(ctx, q)
            results = resp.videos
            if (resp.error != null) {
                message = resp.error
            } else if (results.isEmpty()) {
                message = "Không tìm thấy kết quả cho \"$q\""
            }
            searching = false
        }
    }

    Column(
        Modifier
            .fillMaxSize()
            .background(Bg)
            .padding(horizontal = 36.dp, vertical = 24.dp)
    ) {
        Text("Tìm kiếm", color = TextMain, fontSize = 24.sp, fontWeight = FontWeight.Bold)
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
                    Text("Nhập tên bài hát, phim, kênh… (bấm OK mở bàn phím)", color = TextSub, fontSize = 16.sp)
                }
                BasicTextField(
                    value = query,
                    onValueChange = { query = it },
                    singleLine = true,
                    textStyle = TextStyle(color = TextMain, fontSize = 18.sp),
                    cursorBrush = SolidColor(Accent),
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search),
                    keyboardActions = KeyboardActions(onSearch = { executeSearch(query) }),
                    modifier = Modifier
                        .fillMaxWidth()
                        .focusRequester(focus)
                        .onFocusChanged { fieldFocused = it.isFocused },
                )
            }

            Button(
                onClick = { executeSearch(query) },
                colors = ButtonDefaults.colors(
                    containerColor = Accent,
                    contentColor = Color.White,
                    focusedContainerColor = Color.White,
                    focusedContentColor = Color.Black,
                ),
            ) {
                Text(if (searching) "Đang tìm…" else "Tìm ngay", fontSize = 15.sp, fontWeight = FontWeight.SemiBold)
            }
        }

        // Gợi ý tức thì khi đang nhập
        if (suggestions.isNotEmpty()) {
            Spacer(Modifier.height(12.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(suggestions) { sug ->
                    Button(
                        onClick = { executeSearch(sug) },
                        colors = ButtonDefaults.colors(
                            containerColor = Surface,
                            contentColor = TextMain,
                            focusedContainerColor = Accent,
                            focusedContentColor = Color.White,
                        ),
                    ) { Text("⌕ $sug", fontSize = 13.sp) }
                }
            }
        }

        // Lịch sử tìm kiếm & từ khóa nhanh khi chưa có kết quả
        if (results.isEmpty() && !searching) {
            if (libState.recentSearches.isNotEmpty()) {
                Spacer(Modifier.height(18.dp))
                Text("Tìm gần đây", color = TextSub, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                Spacer(Modifier.height(8.dp))
                LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(libState.recentSearches) { kw ->
                        Button(
                            onClick = { executeSearch(kw) },
                            colors = ButtonDefaults.colors(
                                containerColor = Surface,
                                contentColor = TextMain,
                                focusedContainerColor = Accent,
                                focusedContentColor = Color.White,
                            ),
                        ) { Text("↺ $kw", fontSize = 13.sp) }
                    }
                }
            }

            Spacer(Modifier.height(18.dp))
            Text("Gợi ý phổ biến trên TV", color = TextSub, fontSize = 14.sp, fontWeight = FontWeight.Medium)
            Spacer(Modifier.height(8.dp))
            LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                items(QUICK_SEARCH_CHIPS) { kw ->
                    Button(
                        onClick = { executeSearch(kw) },
                        colors = ButtonDefaults.colors(
                            containerColor = Surface,
                            contentColor = TextMain,
                            focusedContainerColor = Accent,
                            focusedContentColor = Color.White,
                        ),
                    ) { Text(kw, fontSize = 13.sp) }
                }
            }
        }

        Spacer(Modifier.height(18.dp))

        message?.let {
            Text(it, color = Accent, fontSize = 16.sp)
            Spacer(Modifier.height(12.dp))
        }

        if (results.isNotEmpty()) {
            LazyVerticalGrid(
                columns = GridCells.Adaptive(minSize = 250.dp),
                horizontalArrangement = Arrangement.spacedBy(18.dp),
                verticalArrangement = Arrangement.spacedBy(22.dp),
                contentPadding = PaddingValues(bottom = 36.dp),
            ) {
                items(results, key = { it.id }) { v ->
                    VideoCard(item = v, onClick = { onPick(v) })
                }
            }
        }
    }
}
