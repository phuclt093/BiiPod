package com.biipod.tv.data

import android.content.Context
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import java.io.File
import java.util.UUID

@Serializable
data class LocalLibraryState(
    val history: List<VideoItem> = emptyList(),
    val later: List<VideoItem> = emptyList(),
    val liked: List<VideoItem> = emptyList(),
    val playlists: List<Playlist> = emptyList(),
    val recentSearches: List<String> = emptyList(),
    val activeAccount: AccountProfile = AccountProfile(),
    val savedAccounts: List<AccountProfile> = emptyList(),
    val subscriptions: List<SubChannel> = emptyList(),
)

/**
 * Thư viện cục bộ trên Android TV Box:
 * - Đã xem (kèm vị trí tua tiếp), Xem sau, Đã thích
 * - Danh sách phát (Playlist): tạo mới, thêm/xóa video, phát cả danh sách
 * - Hồ sơ tài khoản (Số điện thoại / Google Email / Quét QR)
 */
class LocalLibrary(context: Context) {
    private val file = File(context.applicationContext.filesDir, "biipod_library.json")
    private val mutex = Mutex()
    private val json = Json {
        ignoreUnknownKeys = true
        encodeDefaults = true
    }

    private val _state = MutableStateFlow(loadInitial())
    val state: StateFlow<LocalLibraryState> = _state

    private fun loadInitial(): LocalLibraryState {
        return runCatching {
            if (!file.isFile) return LocalLibraryState()
            json.decodeFromString<LocalLibraryState>(file.readText(Charsets.UTF_8))
        }.getOrDefault(LocalLibraryState())
    }

    private suspend fun update(transform: (LocalLibraryState) -> LocalLibraryState) {
        mutex.withLock {
            val next = transform(_state.value)
            _state.value = next
            withContext(Dispatchers.IO) {
                runCatching {
                    val tmp = File(file.parentFile, "${file.name}.tmp")
                    tmp.writeText(json.encodeToString(next), Charsets.UTF_8)
                    tmp.renameTo(file)
                }
            }
        }
    }

    fun getSavedPositionMs(videoId: String): Long {
        val hit = _state.value.history.firstOrNull { it.id == videoId } ?: return 0L
        if (hit.isLive || hit.totalMs <= 20_000L) return 0L
        if (hit.watchedMs >= (hit.totalMs * 0.92).toLong()) return 0L
        return hit.watchedMs.coerceAtLeast(0L)
    }

    fun isInLater(videoId: String): Boolean = _state.value.later.any { it.id == videoId }
    fun isLiked(videoId: String): Boolean = _state.value.liked.any { it.id == videoId }

    suspend fun recordWatch(video: VideoItem, watchedMs: Long = 0L, totalMs: Long = 0L) {
        if (video.id.isBlank()) return
        update { cur ->
            val existing = cur.history.firstOrNull { it.id == video.id }
            val merged = video.copy(
                watchedMs = if (watchedMs > 0L) watchedMs else (existing?.watchedMs ?: video.watchedMs),
                totalMs = if (totalMs > 0L) totalMs else (existing?.totalMs ?: video.totalMs),
            )
            val rest = cur.history.filterNot { it.id == video.id }
            cur.copy(history = (listOf(merged) + rest).take(80))
        }
    }

    suspend fun toggleLater(video: VideoItem): Boolean {
        var added = false
        update { cur ->
            if (cur.later.any { it.id == video.id }) {
                added = false
                cur.copy(later = cur.later.filterNot { it.id == video.id })
            } else {
                added = true
                cur.copy(later = (listOf(video) + cur.later).take(80))
            }
        }
        return added
    }

    suspend fun toggleLiked(video: VideoItem): Boolean {
        var added = false
        update { cur ->
            if (cur.liked.any { it.id == video.id }) {
                added = false
                cur.copy(liked = cur.liked.filterNot { it.id == video.id })
            } else {
                added = true
                cur.copy(liked = (listOf(video) + cur.liked).take(80))
            }
        }
        return added
    }

    // ---- Kênh đăng ký ----

    fun isSubscribed(channelId: String): Boolean =
        channelId.isNotBlank() && _state.value.subscriptions.any { it.id == channelId }

    /** Bật/tắt đăng ký; trả về true nếu sau thao tác là đang đăng ký. */
    suspend fun toggleSubscription(channel: SubChannel): Boolean {
        if (channel.id.isBlank()) return false
        var subscribed = false
        update { cur ->
            if (cur.subscriptions.any { it.id == channel.id }) {
                subscribed = false
                cur.copy(subscriptions = cur.subscriptions.filterNot { it.id == channel.id })
            } else {
                subscribed = true
                cur.copy(subscriptions = (cur.subscriptions + channel.copy(addedAt = System.currentTimeMillis())).take(300))
            }
        }
        return subscribed
    }

    // ---- Quản lý Danh sách phát (Playlist) ----

    suspend fun createPlaylist(name: String, initialVideo: VideoItem? = null): Playlist {
        val clean = name.trim().ifBlank { "Danh sách mới" }
        val pl = Playlist(
            id = "pl_" + UUID.randomUUID().toString().take(8),
            name = clean,
            items = if (initialVideo != null) listOf(initialVideo) else emptyList(),
            createdAt = System.currentTimeMillis(),
        )
        update { cur ->
            cur.copy(playlists = listOf(pl) + cur.playlists)
        }
        return pl
    }

    suspend fun deletePlaylist(playlistId: String) {
        update { cur ->
            cur.copy(playlists = cur.playlists.filterNot { it.id == playlistId })
        }
    }

    suspend fun toggleVideoInPlaylist(playlistId: String, video: VideoItem): Boolean {
        var added = false
        update { cur ->
            val next = cur.playlists.map { pl ->
                if (pl.id != playlistId) pl
                else if (pl.items.any { it.id == video.id }) {
                    added = false
                    pl.copy(items = pl.items.filterNot { it.id == video.id })
                } else {
                    added = true
                    pl.copy(items = pl.items + video)
                }
            }
            cur.copy(playlists = next)
        }
        return added
    }

    suspend fun removeVideoFromPlaylist(playlistId: String, videoId: String) {
        update { cur ->
            cur.copy(
                playlists = cur.playlists.map { pl ->
                    if (pl.id != playlistId) pl
                    else pl.copy(items = pl.items.filterNot { it.id == videoId })
                }
            )
        }
    }

    // ---- Tài khoản / Hồ sơ (Số điện thoại, Email Google, Quét QR) ----

    suspend fun signInProfile(name: String, identifier: String, provider: String): AccountProfile {
        val cleanId = identifier.trim()
        val cleanName = name.trim().ifBlank { cleanId.substringBefore('@').ifBlank { "Thành viên BiiPod" } }
        val key = "${provider}_${cleanId.lowercase()}"
        val profile = AccountProfile(
            id = key,
            name = cleanName,
            identifier = cleanId,
            provider = provider,
        )
        update { cur ->
            val others = cur.savedAccounts.filterNot { it.id == profile.id }
            cur.copy(
                activeAccount = profile,
                savedAccounts = (listOf(profile) + others).take(6),
            )
        }
        return profile
    }

    suspend fun switchAccount(profile: AccountProfile) {
        update { cur -> cur.copy(activeAccount = profile) }
    }

    suspend fun signOutToGuest() {
        update { cur -> cur.copy(activeAccount = AccountProfile()) }
    }

    suspend fun clearList(listKey: String) {
        update { cur ->
            when (listKey) {
                "history" -> cur.copy(history = emptyList())
                "later" -> cur.copy(later = emptyList())
                "liked" -> cur.copy(liked = emptyList())
                else -> cur
            }
        }
    }

    suspend fun addSearchQuery(query: String) {
        val clean = query.trim()
        if (clean.isEmpty()) return
        update { cur ->
            val rest = cur.recentSearches.filterNot { it.equals(clean, ignoreCase = true) }
            cur.copy(recentSearches = (listOf(clean) + rest).take(12))
        }
    }
}
