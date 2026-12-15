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

@Serializable
data class LocalLibraryState(
    val history: List<VideoItem> = emptyList(),
    val later: List<VideoItem> = emptyList(),
    val liked: List<VideoItem> = emptyList(),
    val recentSearches: List<String> = emptyList(),
)

/**
 * Thư viện cục bộ ngay trên Android TV Box (Đã xem + vị trí tua tiếp, Xem sau, Đã thích, Lịch sử tìm kiếm).
 * Hoạt động tức thì không cần đăng nhập hay server ngoài.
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
        // Nếu đã xem gần hết (>92%) thì phát lại từ đầu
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

    suspend fun removeFromList(listKey: String, videoId: String) {
        update { cur ->
            when (listKey) {
                "history" -> cur.copy(history = cur.history.filterNot { it.id == videoId })
                "later" -> cur.copy(later = cur.later.filterNot { it.id == videoId })
                "liked" -> cur.copy(liked = cur.liked.filterNot { it.id == videoId })
                else -> cur
            }
        }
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
