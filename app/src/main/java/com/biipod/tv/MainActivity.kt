package com.biipod.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import com.biipod.tv.ui.theme.Bg
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.BiiPodSettings
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.ChannelTab
import com.biipod.tv.data.ChannelPlaylist
import com.biipod.tv.data.VideoItem
import com.biipod.tv.player.BiiPodPlayerScreen
import com.biipod.tv.ui.components.NavItem
import com.biipod.tv.ui.components.NavRail
import com.biipod.tv.ui.screens.AccountScreen
import com.biipod.tv.ui.screens.ChannelScreen
import com.biipod.tv.ui.screens.SubscriptionsScreen
import com.biipod.tv.ui.screens.HomeScreen
import com.biipod.tv.ui.screens.LibraryScreen
import com.biipod.tv.ui.screens.SearchScreen
import com.biipod.tv.ui.screens.ServerSetupScreen
import com.biipod.tv.ui.screens.SettingsScreen
import com.biipod.tv.ui.screens.UpdateScreen
import com.biipod.tv.ui.theme.BiiPodTheme

private sealed interface Screen {
    data object Home : Screen
    data object Shorts : Screen
    data object Search : Screen
    data object Library : Screen
    data object Account : Screen
    data object Settings : Screen
    data object Update : Screen
    data object ServerSetup : Screen
    /** Kênh đăng ký */
    data object Channels : Screen
    /** Trang một kênh; back = màn hình trước khi mở (không quay lại trình phát để khỏi phát lại từ đầu). */
    data class Channel(
        val id: String, val name: String, val back: Screen,
        val tab: ChannelTab = ChannelTab.ALL, val playlist: ChannelPlaylist? = null,
    ) : Screen
    data class Play(val video: VideoItem, val queue: List<VideoItem> = emptyList()) : Screen
}

private val NAV_ITEMS = listOf(
    NavItem("home", "Trang chủ", "⌂"),
    NavItem("shorts", "Shorts", "▶"),
    NavItem("search", "Tìm kiếm", "⌕"),
    NavItem("channels", "Kênh", "◉"),
    NavItem("library", "Thư viện", "☰"),
    NavItem("account", "Tài khoản", "☺"),
    NavItem("update", "Cập nhật", "↻"),
    NavItem("settings", "Cài đặt", "⚙"),
)

/**
 * Lề an toàn chống overscan: nhiều TV / máy chiếu cắt 3–8% mỗi cạnh nên menu trái và nút góc phải bị mất.
 * Tính theo % kích thước màn hình thật (giống "title safe area" của Android TV), nền phủ kín phần lề.
 */
@Composable
private fun TvSafeArea(percent: Int, content: @Composable () -> Unit) {
    BoxWithConstraints(Modifier.fillMaxSize().background(Bg)) {
        val p = percent.coerceIn(0, 10) / 100f
        Box(
            Modifier
                .fillMaxSize()
                .padding(horizontal = maxWidth * p, vertical = maxHeight * p)
        ) { content() }
    }
}

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        androidx.core.view.WindowCompat.getInsetsController(window, window.decorView).apply {
            systemBarsBehavior = androidx.core.view.WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            hide(androidx.core.view.WindowInsetsCompat.Type.systemBars())
        }

        setContent {
            BiiPodTheme {
                val ctx = LocalContext.current
                val settings by BiiPodSettings.observe(ctx).collectAsState(initial = AppSettingsSnapshot())
                var screen by remember { mutableStateOf<Screen>(Screen.Home) }
                var previousScreen by remember { mutableStateOf<Screen>(Screen.Home) }

                LaunchedEffect(settings.mode, settings.serverUrl) {
                    if (settings.mode == SourceMode.SERVER && settings.serverUrl.isNotBlank()) {
                        BiiPodRepository.refreshUser(ctx)
                    }
                }

                fun openVideo(v: VideoItem, queue: List<VideoItem> = emptyList()) {
                    if (screen !is Screen.Play) previousScreen = screen
                    screen = Screen.Play(v, queue)
                }

                fun openUpdate() {
                    if (screen !is Screen.Update) previousScreen = screen
                    screen = Screen.Update
                }

                fun openChannel(id: String, name: String) {
                    if (id.isBlank()) return
                    val back = when (val cur = screen) {
                        is Screen.Play -> previousScreen
                        is Screen.Channel -> cur.back
                        else -> cur
                    }
                    screen = Screen.Channel(id, name, back)
                }

                val current = screen
                val fullBleed = current is Screen.Play || current is Screen.ServerSetup || current is Screen.Update

                if (current is Screen.Play) {
                    // Video luôn tràn màn hình (TV cắt mép video là bình thường); chỉ giao diện mới cần lề an toàn.
                    BiiPodPlayerScreen(
                        video = current.video,
                        playlistQueue = current.queue,
                        onExit = { screen = previousScreen },
                        onPick = { next, q -> screen = Screen.Play(next, q) },
                        onOpenChannel = { id, name -> openChannel(id, name) },
                    )
                } else TvSafeArea(settings.overscanPercent) {
                if (fullBleed) {
                    when (current) {
                        Screen.Update -> UpdateScreen(
                            onClose = { screen = previousScreen },
                        )

                        Screen.ServerSetup -> ServerSetupScreen(
                            settings = settings,
                            onDone = { screen = Screen.Settings },
                        )

                        else -> Unit
                    }
                } else {
                    Row(Modifier.fillMaxSize()) {
                        NavRail(
                            items = NAV_ITEMS,
                            selected = when (current) {
                                Screen.Shorts -> "shorts"
                                Screen.Search -> "search"
                                Screen.Channels, is Screen.Channel -> "channels"
                                Screen.Library -> "library"
                                Screen.Account -> "account"
                                Screen.Settings -> "settings"
                                else -> "home"
                            },
                            mode = settings.mode,
                            onSelect = { key ->
                                when (key) {
                                    "shorts" -> screen = Screen.Shorts
                                    "search" -> screen = Screen.Search
                                    "channels" -> screen = Screen.Channels
                                    "library" -> screen = Screen.Library
                                    "account" -> screen = Screen.Account
                                    "update" -> openUpdate()
                                    "settings" -> screen = Screen.Settings
                                    else -> screen = Screen.Home
                                }
                            },
                        )

                        Box(Modifier.weight(1f).fillMaxSize()) {
                            when (current) {
                                Screen.Home, Screen.Shorts -> androidx.compose.runtime.key(current) {
                                    HomeScreen(
                                        shortsOnly = current == Screen.Shorts,
                                        settings = settings,
                                        onPick = { openVideo(it) },
                                        onSettings = { screen = Screen.Settings },
                                        onOpenAccount = { screen = Screen.Account },
                                    )
                                }

                                Screen.Search -> SearchScreen(
                                    onPick = { openVideo(it) },
                                    onOpenAccount = { screen = Screen.Account },
                                    onOpenChannel = { id, name -> openChannel(id, name) },
                                )

                                Screen.Library -> LibraryScreen(
                                    settings = settings,
                                    onPick = { v, q -> openVideo(v, q) },
                                    onOpenAccount = { screen = Screen.Account },
                                )

                                Screen.Channels -> SubscriptionsScreen(
                                    onOpenChannel = { id, name -> openChannel(id, name) },
                                    onPick = { v, q -> openVideo(v, q) },
                                )

                                is Screen.Channel -> ChannelScreen(
                                    channelId = current.id,
                                    initialName = current.name,
                                    tab = current.tab,
                                    playlist = current.playlist,
                                    onTab = { screen = current.copy(tab = it, playlist = null) },
                                    onPlaylist = { screen = current.copy(playlist = it) },
                                    onPick = { v, q -> openVideo(v, q) },
                                )

                                Screen.Account -> AccountScreen(
                                    settings = settings,
                                )

                                Screen.Settings -> SettingsScreen(
                                    settings = settings,
                                    onCheckUpdate = ::openUpdate,
                                    onOpenServerSetup = { screen = Screen.ServerSetup },
                                    onOpenAccount = { screen = Screen.Account },
                                )

                                else -> Unit
                            }
                        }
                    }
                }
                }

                BackHandler(enabled = current != Screen.Home && current !is Screen.Play && current != Screen.Update) {
                    screen = when (current) {
                        Screen.ServerSetup -> Screen.Settings
                        is Screen.Channel -> if (current.playlist != null) current.copy(playlist = null) else current.back
                        else -> Screen.Home
                    }
                }
            }
        }
    }
}
