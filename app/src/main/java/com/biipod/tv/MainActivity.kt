package com.biipod.tv

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.BackHandler
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import com.biipod.tv.data.AppSettingsSnapshot
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.BiiPodSettings
import com.biipod.tv.data.SourceMode
import com.biipod.tv.data.VideoItem
import com.biipod.tv.player.BiiPodPlayerScreen
import com.biipod.tv.ui.components.NavItem
import com.biipod.tv.ui.components.NavRail
import com.biipod.tv.ui.screens.AccountScreen
import com.biipod.tv.ui.screens.HomeScreen
import com.biipod.tv.ui.screens.LibraryScreen
import com.biipod.tv.ui.screens.SearchScreen
import com.biipod.tv.ui.screens.ServerSetupScreen
import com.biipod.tv.ui.screens.SettingsScreen
import com.biipod.tv.ui.screens.UpdateScreen
import com.biipod.tv.ui.theme.BiiPodTheme

private sealed interface Screen {
    data object Home : Screen
    data object Search : Screen
    data object Library : Screen
    data object Account : Screen
    data object Settings : Screen
    data object Update : Screen
    data object ServerSetup : Screen
    data class Play(val video: VideoItem, val queue: List<VideoItem> = emptyList()) : Screen
}

private val NAV_ITEMS = listOf(
    NavItem("home", "Trang chủ", "⌂"),
    NavItem("search", "Tìm kiếm", "⌕"),
    NavItem("library", "Thư viện", "☰"),
    NavItem("account", "Tài khoản", "☺"),
    NavItem("update", "Cập nhật", "↻"),
    NavItem("settings", "Cài đặt", "⚙"),
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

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

                val current = screen
                val fullBleed = current is Screen.Play || current is Screen.ServerSetup || current is Screen.Update

                if (fullBleed) {
                    when (current) {
                        is Screen.Play -> BiiPodPlayerScreen(
                            video = current.video,
                            playlistQueue = current.queue,
                            onExit = { screen = previousScreen },
                            onPick = { next, q -> screen = Screen.Play(next, q) },
                        )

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
                                Screen.Search -> "search"
                                Screen.Library -> "library"
                                Screen.Account -> "account"
                                Screen.Settings -> "settings"
                                else -> "home"
                            },
                            mode = settings.mode,
                            onSelect = { key ->
                                when (key) {
                                    "search" -> screen = Screen.Search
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
                                Screen.Home -> HomeScreen(
                                    settings = settings,
                                    onPick = { openVideo(it) },
                                    onSettings = { screen = Screen.Settings },
                                    onOpenAccount = { screen = Screen.Account },
                                )

                                Screen.Search -> SearchScreen(
                                    onPick = { openVideo(it) },
                                    onOpenAccount = { screen = Screen.Account },
                                )

                                Screen.Library -> LibraryScreen(
                                    settings = settings,
                                    onPick = { v, q -> openVideo(v, q) },
                                    onOpenAccount = { screen = Screen.Account },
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

                BackHandler(enabled = current != Screen.Home && current !is Screen.Play && current != Screen.Update) {
                    screen = if (current == Screen.ServerSetup) Screen.Settings else Screen.Home
                }
            }
        }
    }
}
