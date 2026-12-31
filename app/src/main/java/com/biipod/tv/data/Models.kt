package com.biipod.tv.data

import kotlinx.serialization.Serializable

enum class SourceMode(val key: String, val label: String) {
    DIRECT("direct", "Trực tiếp (Không cần PC)"),
    SERVER("server", "Server ViTube / BiiPod");

    companion object {
        fun fromKey(k: String?): SourceMode =
            entries.firstOrNull { it.key.equals(k, ignoreCase = true) } ?: DIRECT
    }
}

enum class SearchProvider(val key: String, val label: String) {
    YOUTUBE("youtube", "YouTube"),
    BILIBILI("bilibili", "Bilibili"),
}

@Serializable
data class Author(
    val name: String = "",
    val id: String = "",
    val avatar: String = "",
)

@Serializable
data class VideoItem(
    val id: String = "",
    val title: String = "",
    val thumbnail: String = "",
    val durationText: String = "",
    val durationSec: Long = 0L,
    val viewsText: String = "",
    val publishedText: String = "",
    val isLive: Boolean = false,
    val author: Author = Author(),
    val watchedMs: Long = 0L,
    val totalMs: Long = 0L,
) {
    val isBilibili: Boolean
        get() = isBiliId(id)

    val watchProgress: Float
        get() = if (totalMs > 10_000L && watchedMs > 0L) {
            (watchedMs.toFloat() / totalMs.toFloat()).coerceIn(0f, 1f)
        } else 0f
}

fun isBiliId(id: String): Boolean = id.startsWith("bili_", ignoreCase = true)

@Serializable
data class Playlist(
    val id: String = "",
    val name: String = "",
    val items: List<VideoItem> = emptyList(),
    val createdAt: Long = 0L,
)

@Serializable
data class AccountProfile(
    val id: String = "guest",
    val name: String = "Khách",
    val identifier: String = "", // Số điện thoại hoặc Email Google
    val provider: String = "guest", // guest | phone | google | qr | server
)

@Serializable
data class StreamFormat(
    val url: String = "",
    val itag: Int = 0,
    val mimeType: String = "",
    val codecs: String = "",
    val bitrate: Int = 0,
    val width: Int? = null,
    val height: Int? = null,
    val fps: Int? = null,
    val label: String = "",
    /** Chỉ luồng âm thanh: ORIGINAL | DUBBED | DESCRIPTIVE | SECONDARY (null = video chỉ có 1 track). */
    val audioTrackType: String? = null,
    /** Mã ngôn ngữ track, ví dụ "vi", "en-US". */
    val audioLang: String? = null,
    val audioTrackName: String? = null,
    /** Server ViTube đánh dấu track gốc (keepOriginalAudio). */
    val audioOriginal: Boolean? = null,
) {
    val isH264: Boolean
        get() = codecs.startsWith("avc", ignoreCase = true) ||
            (codecs.isBlank() && mimeType.contains("mp4", ignoreCase = true))

    val isAac: Boolean
        get() = codecs.startsWith("mp4a", ignoreCase = true) ||
            (codecs.isBlank() && (mimeType.contains("mp4", ignoreCase = true) || mimeType.contains("m4a", ignoreCase = true)))
}

@Serializable
data class StreamsResponse(
    val id: String = "",
    val source: String = "",
    val title: String = "",
    val description: String = "",
    val uploader: String = "",
    val thumbnail: String = "",
    val duration: Long = 0L,
    val isLive: Boolean = false,
    val hls: String? = null,
    val dash: String? = null,
    val referer: String? = null,
    val video: List<StreamFormat> = emptyList(),
    val audio: List<StreamFormat> = emptyList(),
    val muxed: List<StreamFormat> = emptyList(),
    val related: List<VideoItem> = emptyList(),
    val error: String? = null,
    /** ID kênh YouTube (UC…) của người đăng để mở trang kênh / đăng ký. */
    val uploaderId: String = "",
    val uploaderAvatar: String = "",
) {
    fun availableHeights(forceH264: Boolean): List<Int> {
        val pool = if (forceH264) {
            video.filter { it.isH264 }.ifEmpty { video }
        } else video
        val fromAdaptive = pool.mapNotNull { it.height }.filter { it > 0 }
        val fromMuxed = muxed.mapNotNull { it.height }.filter { it > 0 }
        return (fromAdaptive + fromMuxed).distinct().sortedDescending()
    }

    fun pickVideo(maxHeight: Int, forceH264: Boolean): StreamFormat? {
        if (video.isEmpty()) return null
        val codecPool = if (forceH264) {
            video.filter { it.isH264 }.ifEmpty { video }
        } else video
        val underCap = codecPool.filter { (it.height ?: 0) in 1..maxHeight }
        return (underCap.ifEmpty { codecPool })
            .sortedWith(
                compareByDescending<StreamFormat> { it.height ?: 0 }
                    .thenByDescending { if (forceH264 && it.isH264) 1 else 0 }
                    .thenByDescending { it.fps ?: 0 }
                    .thenByDescending { it.bitrate }
            )
            .firstOrNull()
    }

    fun pickAudio(forceH264: Boolean): StreamFormat? {
        if (audio.isEmpty()) return null
        val tracks = preferredAudioTrack(audio)
        val pool = if (forceH264) {
            tracks.filter { it.isAac }.ifEmpty { tracks }
        } else tracks
        val targetBps = 128_000
        return pool.minByOrNull { kotlin.math.abs(it.bitrate - targetBps) } ?: pool.firstOrNull()
    }

    fun pickMuxed(maxHeight: Int): StreamFormat? {
        if (muxed.isEmpty()) return null
        val underCap = muxed.filter { (it.height ?: 0) in 1..maxHeight }
        return (underCap.ifEmpty { muxed }).maxByOrNull { it.height ?: 0 }
    }
}

/**
 * Video có nhiều track âm thanh (YouTube lồng tiếng tự động: bản gốc tiếng Việt + bản tiếng Anh…).
 * Trước đây chỉ chọn theo bitrate nên hay lấy nhầm bản lồng tiếng tiếng Anh (vd. Conan của POPS).
 * Thứ tự ưu tiên giống keepOriginalAudio của vitube-web: track gốc → tiếng Việt → bỏ lồng tiếng/mô tả.
 */
fun preferredAudioTrack(list: List<StreamFormat>): List<StreamFormat> {
    val tracked = list.filter { it.audioTrackType != null || it.audioLang != null || it.audioOriginal != null }
    if (tracked.isEmpty()) return list
    val untracked = list - tracked.toSet()
    val original = tracked.filter { it.audioOriginal == true || it.audioTrackType.equals("ORIGINAL", ignoreCase = true) }
    if (original.isNotEmpty()) return original + untracked
    val vietnamese = tracked.filter { it.audioLang?.lowercase()?.startsWith("vi") == true }
    if (vietnamese.isNotEmpty()) return vietnamese + untracked
    val notDubbed = list.filter {
        it.audioOriginal != false &&
            !it.audioTrackType.equals("DUBBED", ignoreCase = true) &&
            !it.audioTrackType.equals("DESCRIPTIVE", ignoreCase = true)
    }
    return notDubbed.ifEmpty { list }
}

/** Kênh đã đăng ký (lưu trên TV, giống vitube.subs của web). */
@Serializable
data class SubChannel(
    val id: String = "",
    val name: String = "",
    val avatar: String = "",
    val subsText: String = "",
    val addedAt: Long = 0L,
)

enum class ChannelTab(val key: String, val label: String) {
    ALL("all", "Mới nhất"),
    VIDEOS("videos", "Video"),
    SHORTS("shorts", "Shorts"),
    LIVE("live", "Trực tiếp"),
    PLAYLISTS("playlists", "Danh sách phát"),
}

@Serializable
data class ChannelPlaylist(val url: String, val title: String, val thumbnail: String)

@Serializable
data class ChannelPage(
    val id: String = "",
    val name: String = "",
    val avatar: String = "",
    val banner: String = "",
    val subsText: String = "",
    val description: String = "",
    val handle: String = "",
    val verified: Boolean = false,
    val playlists: List<ChannelPlaylist> = emptyList(),
    val videos: List<VideoItem> = emptyList(),
    val error: String? = null,
)

/** "https://www.youtube.com/channel/UCxxxx" → "UCxxxx"; "/@handle" giữ nguyên "@handle". */
fun channelIdFromUrl(url: String?): String {
    if (url.isNullOrBlank()) return ""
    Regex("/channel/(UC[A-Za-z0-9_-]{10,})").find(url)?.let { return it.groupValues[1] }
    Regex("/(@[^/?#]+)").find(url)?.let { return it.groupValues[1] }
    return ""
}

fun formatSubscribers(count: Long): String {
    if (count <= 0L) return ""
    return when {
        count >= 1_000_000L -> String.format("%.2f Tr người đăng ký", count / 1_000_000.0).replace(".00 ", " ")
        count >= 1_000L -> String.format("%.0f N người đăng ký", count / 1_000.0)
        else -> "$count người đăng ký"
    }
}

@Serializable
data class FeedResponse(
    val videos: List<VideoItem> = emptyList(),
    val label: String = "",
    val error: String? = null,
)

@Serializable
data class SearchResponse(
    val videos: List<VideoItem> = emptyList(),
    val error: String? = null,
    /** Kênh khớp từ khoá (YouTube chỉ trả khi thật sự liên quan; chế độ "Kênh" trả toàn kênh). */
    val channels: List<ChannelItem> = emptyList(),
)

/** Kênh trong kết quả tìm kiếm — cùng dạng mapChannel của vitube-web. */
@Serializable
data class ChannelItem(
    val id: String = "",
    val name: String = "",
    val avatar: String = "",
    val subsText: String = "",
    val verified: Boolean = false,
)

@Serializable
data class RelatedResponse(
    val videos: List<VideoItem> = emptyList(),
)

@Serializable
data class User(
    val id: String = "",
    val email: String = "",
    val name: String = "",
)

@Serializable
data class AuthResponse(
    val user: User? = null,
    val error: String? = null,
)

@Serializable
data class LibraryResponse(
    val items: List<VideoItem> = emptyList(),
)

@Serializable
data class QrStartResponse(
    val code: String = "",
    val poll: String = "",
    val url: String = "",
    val expiresIn: Int = 120,
    val error: String? = null,
)

@Serializable
data class QrPollResponse(
    val status: String = "", // pending | approved | expired
    val user: User? = null,
    val error: String? = null,
)

data class Topic(
    val key: String,
    val label: String,
    val query: String,
    val isTrending: Boolean = false,
    val isBilibili: Boolean = false,
)

/**
 * Các bộ lọc tinh gọn trên thanh Trang chủ (bỏ rối rắm 14 chip dài) —
 * phần "Tất cả" vẫn nạp đầy đủ các hàng nội dung đa dạng bên dưới.
 */
val HOME_FILTER_TOPICS: List<Topic> = listOf(
    Topic("trending", "Thịnh hành", "thịnh hành việt nam mới nhất", isTrending = true),
    Topic("shorts", "Shorts", "giải trí việt nam"),
    Topic("music", "Âm nhạc", "nhạc trẻ hay mới nhất việt nam"),
    Topic("movies", "Phim", "phim hay thuyết minh review phim"),
    Topic("bilibili", "Bilibili", "anime hoạt hình trung quốc", isBilibili = true),
    Topic("live", "Trực tiếp", "trực tiếp live việt nam"),
)

val BIIPOD_TOPICS: List<Topic> = listOf(
    Topic("trending", "Thịnh hành Việt Nam", "thịnh hành việt nam mới nhất", isTrending = true),
    Topic("bilibili", "Bilibili · Anime & Phim", "anime hoạt hình trung quốc", isBilibili = true),
    Topic("music", "Âm nhạc", "nhạc trẻ hay mới nhất việt nam"),
    Topic("movies", "Phim & Hoạt hình", "phim hay thuyết minh review phim"),
    Topic("sports", "Thể thao & Bóng đá", "bóng đá highlights thể thao mới nhất"),
    Topic("news", "Tin tức hôm nay", "tin tức thời sự việt nam mới nhất hôm nay"),
    Topic("comedy", "Hài kịch & Giải trí", "hài kịch giải trí việt nam"),
    Topic("kids", "Thiếu nhi", "hoạt hình thiếu nhi việt nam"),
    Topic("gaming", "Trò chơi", "gameplay game hay việt nam"),
    Topic("live", "Trực tiếp", "trực tiếp live việt nam"),
)

val QUICK_SEARCH_CHIPS: List<String> = listOf(
    "Nhạc trẻ mới nhất",
    "Nhạc Bolero",
    "Phim thuyết minh",
    "Anime Bilibili",
    "Tin tức hôm nay",
    "Bóng đá highlights",
    "Hoạt hình thiếu nhi",
    "Nhạc Lofi chill",
)

val QUICK_PLAYLIST_NAMES: List<String> = listOf(
    "Nhạc hay mỗi ngày",
    "Phim cuối tuần",
    "Anime Bilibili",
    "Thiếu nhi",
    "Tin tức & Podcast",
    "Tập thể dục",
)

fun formatDuration(seconds: Long): String {
    if (seconds <= 0L) return ""
    val h = seconds / 3600
    val m = (seconds % 3600) / 60
    val s = seconds % 60
    return if (h > 0) "%d:%02d:%02d".format(h, m, s) else "%d:%02d".format(m, s)
}

fun formatMs(ms: Long): String {
    if (ms <= 0L) return "0:00"
    return formatDuration(ms / 1000L)
}

fun formatViewCount(count: Long): String {
    if (count <= 0L) return ""
    return when {
        count >= 1_000_000_000L -> String.format("%.1f T lượt xem", count / 1_000_000_000.0)
        count >= 1_000_000L -> String.format("%.1f Tr lượt xem", count / 1_000_000.0)
        count >= 1_000L -> String.format("%.0f N lượt xem", count / 1_000.0)
        else -> "$count lượt xem"
    }
}
