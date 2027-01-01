package com.biipod.tv.ui.screens

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.GridItemSpan
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.tv.material3.Border
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.ClickableSurfaceDefaults
import androidx.tv.material3.Surface
import androidx.tv.material3.Text
import coil.compose.AsyncImage
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.ChannelPage
import com.biipod.tv.data.ChannelPlaylist
import com.biipod.tv.data.ChannelTab
import com.biipod.tv.data.SubChannel
import com.biipod.tv.data.VideoItem
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.SurfaceElevated
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import com.biipod.tv.ui.theme.Surface as CardSurface
import kotlinx.coroutines.launch

/**
 * Trang một kênh (port từ /channel của vitube-web): avatar, số người đăng ký, nút Đăng ký,
 * tab Video / Trực tiếp / Shorts, lưới video.
 */
@Composable
fun ChannelScreen(
    channelId: String,
    initialName: String,
    tab: ChannelTab,
    playlist: ChannelPlaylist?,
    onTab: (ChannelTab) -> Unit,
    onPlaylist: (ChannelPlaylist) -> Unit,
    onPick: (VideoItem, List<VideoItem>) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()
    val lib = BiiPodRepository.library(ctx)
    val libState by lib.state.collectAsState()
    var page by remember(channelId) { mutableStateOf<ChannelPage?>(null) }
    var loading by remember(channelId, tab, playlist) { mutableStateOf(true) }
    val firstFocus = remember { FocusRequester() }

    LaunchedEffect(channelId, tab, playlist) {
        val channel = BiiPodRepository.channel(ctx, channelId, tab)
        page = if (playlist == null) channel else try {
            channel.copy(videos = BiiPodRepository.direct.playlistVideos(playlist.url), error = null)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (e: Exception) {
            channel.copy(videos = emptyList(), error = "Không tải được danh sách phát.")
        }
        loading = false
    }
    LaunchedEffect(channelId) { runCatching { firstFocus.requestFocus() } }

    val p = page
    val subscribed = libState.subscriptions.any { it.id == channelId || (p != null && it.id == p.id) }

    LazyVerticalGrid(
        columns = GridCells.Adaptive(164.dp),
        modifier = Modifier.fillMaxSize().background(Bg),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 36.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(18.dp)) {
                Avatar(p?.avatar.orEmpty(), (p?.name ?: initialName), 84)
                Column(Modifier.weight(1f)) {
                    Text(
                        p?.name?.ifBlank { null } ?: initialName.ifBlank { "Kênh" },
                        color = TextMain, fontSize = 26.sp, fontWeight = FontWeight.Bold,
                        maxLines = 1, overflow = TextOverflow.Ellipsis,
                    )
                    val sub = listOfNotNull(p?.handle?.ifBlank { null }, p?.subsText?.ifBlank { null }).joinToString(" · ")
                    if (sub.isNotBlank()) Text(sub, color = TextSub, fontSize = 14.sp, modifier = Modifier.padding(top = 2.dp))
                    p?.description?.ifBlank { null }?.let {
                        Text(it, color = TextSub, fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 4.dp))
                    }
                }
                Button(
                    onClick = {
                        val id = p?.id?.ifBlank { null } ?: channelId
                        scope.launch {
                            lib.toggleSubscription(SubChannel(id = id, name = p?.name?.ifBlank { null } ?: initialName, avatar = p?.avatar.orEmpty(), subsText = p?.subsText.orEmpty()))
                        }
                    },
                    modifier = Modifier.focusRequester(firstFocus),
                    colors = ButtonDefaults.colors(
                        containerColor = if (subscribed) SurfaceElevated else Accent,
                        contentColor = if (subscribed) TextMain else Bg,
                        focusedContainerColor = TextMain,
                        focusedContentColor = Bg,
                    ),
                ) { Text(if (subscribed) "✓ Đã đăng ký" else "+ Đăng ký", fontSize = 14.sp, fontWeight = FontWeight.SemiBold) }
            }
        }

        item(span = { GridItemSpan(maxLineSpan) }) {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.padding(top = 6.dp)) {
                ChannelTab.entries.forEach { t ->
                    val active = t == tab
                    Button(
                        onClick = { onTab(t) },
                        colors = ButtonDefaults.colors(
                            containerColor = if (active) Accent else CardSurface,
                            contentColor = if (active) Bg else TextMain,
                            focusedContainerColor = TextMain,
                            focusedContentColor = Bg,
                        ),
                    ) { Text(t.label, fontSize = 13.sp, fontWeight = if (active) FontWeight.SemiBold else FontWeight.Normal) }
                }
            }
        }

        if (playlist != null) {
            item(span = { GridItemSpan(maxLineSpan) }) {
                Button(onClick = { onTab(ChannelTab.PLAYLISTS) }) {
                    Text("‹  ${playlist.title}", maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
        }
        when {
            loading -> item(span = { GridItemSpan(maxLineSpan) }) {
                Text("Đang tải ${tab.label.lowercase()}…", color = TextSub, fontSize = 15.sp, modifier = Modifier.padding(top = 20.dp))
            }
            playlist == null && tab == ChannelTab.PLAYLISTS && p != null && p.playlists.isNotEmpty() ->
                items(p.playlists, key = { it.url }) { entry ->
                    ChannelCard(name = entry.title, avatar = entry.thumbnail, onClick = { onPlaylist(entry) },
                        subtitle = "Danh sách phát", width = 156)
                }
            p == null || p.videos.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                Text(p?.error ?: "Kênh này chưa có nội dung ở mục ${tab.label}.", color = TextSub, fontSize = 15.sp, modifier = Modifier.padding(top = 20.dp))
            }
            else -> items(p.videos, key = { "${tab.key}_${it.id}" }) { v ->
                VideoCard(item = v, onClick = { onPick(v, p.videos) })
            }
        }
    }
}

/**
 * Kênh đăng ký (port từ /subscriptions của web): hàng avatar các kênh + video mới gom từ các kênh.
 */
@Composable
fun SubscriptionsScreen(
    onOpenChannel: (String, String) -> Unit,
    onPick: (VideoItem, List<VideoItem>) -> Unit,
) {
    val ctx = LocalContext.current
    val libState by BiiPodRepository.library(ctx).state.collectAsState()
    val subs = remember(libState.subscriptions) { libState.subscriptions.sortedBy { it.name.lowercase() } }
    var videos by remember { mutableStateOf<List<VideoItem>>(emptyList()) }
    var loading by remember { mutableStateOf(false) }
    val firstFocus = remember { FocusRequester() }

    LaunchedEffect(subs.map { it.id }) {
        if (subs.isEmpty()) { videos = emptyList(); return@LaunchedEffect }
        loading = true
        videos = runCatching { BiiPodRepository.subscriptionFeed(ctx, subs) }.getOrDefault(emptyList())
        loading = false
    }
    LaunchedEffect(subs.isNotEmpty()) { if (subs.isNotEmpty()) runCatching { firstFocus.requestFocus() } }

    LazyVerticalGrid(
        columns = GridCells.Adaptive(164.dp),
        modifier = Modifier.fillMaxSize().background(Bg),
        contentPadding = PaddingValues(start = 16.dp, end = 16.dp, top = 14.dp, bottom = 36.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalArrangement = Arrangement.spacedBy(12.dp),
    ) {
        item(span = { GridItemSpan(maxLineSpan) }) {
            Column {
                Text("Kênh đăng ký", color = TextMain, fontSize = 24.sp, fontWeight = FontWeight.Bold)
                Text(
                    if (subs.isEmpty()) "Chưa đăng ký kênh nào." else "${subs.size} kênh · video mới nhất gom về đây",
                    color = TextSub, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp),
                )
            }
        }

        if (subs.isNotEmpty()) item(span = { GridItemSpan(maxLineSpan) }) {
            LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(vertical = 6.dp)) {
                items(subs, key = { it.id }) { c ->
                    ChannelChip(
                        channel = c,
                        modifier = if (c.id == subs.first().id) Modifier.focusRequester(firstFocus) else Modifier,
                        onClick = { onOpenChannel(c.id, c.name) },
                    )
                }
            }
        }

        when {
            subs.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                Text(
                    "Khi xem video, mở bảng ⚙ rồi chọn \"+ Đăng ký kênh\" (hoặc \"◉ Xem kênh\" → \"+ Đăng ký\"). Video mới của các kênh đó sẽ gom về đây.",
                    color = TextSub, fontSize = 15.sp, lineHeight = 22.sp, modifier = Modifier.padding(top = 16.dp).widthIn(max = 720.dp),
                )
            }
            loading && videos.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                Text("Đang gom video mới từ ${subs.size.coerceAtMost(20)} kênh…", color = TextSub, fontSize = 15.sp, modifier = Modifier.padding(top = 16.dp))
            }
            videos.isEmpty() -> item(span = { GridItemSpan(maxLineSpan) }) {
                Text("Chưa tải được video mới. Kiểm tra mạng rồi mở lại mục này.", color = TextSub, fontSize = 15.sp, modifier = Modifier.padding(top = 16.dp))
            }
            else -> items(videos, key = { it.id }) { v ->
                VideoCard(item = v, onClick = { onPick(v, videos) })
            }
        }
    }
}

@Composable
private fun ChannelChip(channel: SubChannel, onClick: () -> Unit, modifier: Modifier = Modifier) =
    ChannelCard(name = channel.name, avatar = channel.avatar, onClick = onClick, modifier = modifier)

/** Thẻ kênh (avatar tròn + tên + số người đăng ký) dùng ở Kênh đăng ký và kết quả Tìm kiếm. */
@Composable
fun ChannelCard(
    name: String,
    avatar: String,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
    subtitle: String = "",
    verified: Boolean = false,
    width: Int = 112,
) {
    Surface(
        onClick = onClick,
        modifier = modifier.width(width.dp),
        shape = ClickableSurfaceDefaults.shape(RoundedCornerShape(14.dp)),
        scale = ClickableSurfaceDefaults.scale(focusedScale = 1.06f),
        border = ClickableSurfaceDefaults.border(
            border = Border.None,
            focusedBorder = Border(BorderStroke(2.dp, Accent), shape = RoundedCornerShape(14.dp)),
        ),
        colors = ClickableSurfaceDefaults.colors(containerColor = Color.Transparent, focusedContainerColor = SurfaceElevated),
    ) {
        Column(Modifier.fillMaxWidth().padding(8.dp), horizontalAlignment = Alignment.CenterHorizontally) {
            Avatar(avatar, name, if (width >= 150) 84 else 64)
            Text(
                if (verified) "$name ✓" else name, color = TextMain, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis,
                textAlign = TextAlign.Center, lineHeight = 15.sp, modifier = Modifier.padding(top = 6.dp),
            )
            if (subtitle.isNotBlank()) {
                Text(subtitle, color = TextSub, fontSize = 10.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, textAlign = TextAlign.Center)
            }
        }
    }
}

@Composable
private fun Avatar(url: String, name: String, sizeDp: Int) {
    Box(
        Modifier.size(sizeDp.dp).clip(CircleShape).background(SurfaceElevated),
        contentAlignment = Alignment.Center,
    ) {
        Text(name.firstOrNull()?.uppercaseChar()?.toString() ?: "◉", color = OkGreen, fontSize = (sizeDp / 2.6).sp, fontWeight = FontWeight.Bold)
        if (url.isNotBlank()) {
            AsyncImage(model = url, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
        }
    }
}
