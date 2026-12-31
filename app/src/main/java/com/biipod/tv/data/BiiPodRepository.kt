package com.biipod.tv.data

import android.content.Context
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.sync.Semaphore
import kotlinx.coroutines.sync.withPermit
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.first
import okhttp3.OkHttpClient

/**
 * Trung tâm điều phối dữ liệu cho BiiPod TV:
 * - Chế độ Trực tiếp (mặc định): NewPipeExtractor chạy thẳng trên TV Box + Thư viện cục bộ.
 * - Chế độ Server: gọi API của server ViTube/BiiPod + đồng bộ tài khoản / thư viện.
 */
object BiiPodRepository {
    val sharedHttp: OkHttpClient by lazy { DirectYouTubeSource.createSharedOkHttp() }
    val direct: DirectYouTubeSource by lazy { DirectYouTubeSource(sharedHttp) }
    val bilibili: BilibiliSource by lazy { BilibiliSource(sharedHttp) }

    @Volatile
    private var localLib: LocalLibrary? = null

    private var serverClient: ServerApiClient? = null
    private var serverBase: String = ""

    private val _user = MutableStateFlow<User?>(null)
    val user: StateFlow<User?> = _user

    fun library(ctx: Context): LocalLibrary {
        localLib?.let { return it }
        return synchronized(this) {
            localLib ?: LocalLibrary(ctx.applicationContext).also { localLib = it }
        }
    }

    private fun serverApi(url: String): ServerApiClient {
        val norm = BiiPodSettings.normalizeServerUrl(url)
        val cur = serverClient
        if (cur != null && serverBase == norm) return cur
        cur?.close()
        return ServerApiClient(norm).also {
            serverClient = it
            serverBase = norm
        }
    }

    suspend fun currentSettings(ctx: Context): AppSettingsSnapshot =
        BiiPodSettings.observe(ctx).first()

    /** Trang kênh: server ViTube nếu đang dùng (lỗi thì về NewPipe trực tiếp), mặc định NewPipe. */
    suspend fun channel(ctx: Context, channelId: String, tab: ChannelTab = ChannelTab.ALL): ChannelPage {
        if (channelId.isBlank()) return ChannelPage(error = "Video này không có thông tin kênh.")
        val cfg = currentSettings(ctx)
        if (tab != ChannelTab.ALL && tab != ChannelTab.PLAYLISTS && cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            val viaServer = runCatching { serverApi(cfg.serverUrl).channel(channelId, tab.key) }.getOrNull()
            if (viaServer != null && viaServer.error == null && viaServer.name.isNotBlank()) return viaServer
        }
        return direct.channel(channelId, tab)
    }

    /**
     * Video mới từ các kênh đã đăng ký (giống trang Kênh đăng ký của web): tối đa 20 kênh, 4 video/kênh,
     * xen kẽ theo vòng để một kênh không chiếm hết. Giới hạn 3 yêu cầu song song cho TV Box yếu.
     */
    suspend fun subscriptionFeed(ctx: Context, subs: List<SubChannel>): List<VideoItem> = coroutineScope {
        val gate = Semaphore(3)
        val perChannel = subs.take(20).map { c ->
            async { gate.withPermit { runCatching { channel(ctx, c.id).videos.take(4) }.getOrDefault(emptyList()) } }
        }.awaitAll()
        val out = mutableListOf<VideoItem>()
        val seen = HashSet<String>()
        for (round in 0 until 4) for (list in perChannel) {
            val v = list.getOrNull(round) ?: continue
            if (seen.add(v.id)) out += v
        }
        out
    }

    suspend fun feed(ctx: Context, topic: Topic, forceRefresh: Boolean = false): FeedResponse {
        val cfg = currentSettings(ctx)
        if (topic.key == "shorts") {
            val result = direct.shorts(topic.query)
            return FeedResponse(videos = result.videos, label = topic.label, error = result.error)
        }
        if (topic.isBilibili) {
            return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
                runCatching { serverApi(cfg.serverUrl).biliHome() }
                    .getOrElse { bilibili.home(forceRefresh) }
            } else {
                bilibili.home(forceRefresh)
            }
        }
        return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            runCatching { serverApi(cfg.serverUrl).feed(topic.key) }
                .getOrElse { FeedResponse(error = "Không kết nối được server: ${it.message}") }
        } else {
            direct.feed(topic, forceRefresh)
        }
    }

    suspend fun search(
        ctx: Context,
        query: String,
        provider: SearchProvider = SearchProvider.YOUTUBE,
        channelsOnly: Boolean = false,
        shortsOnly: Boolean = false,
    ): SearchResponse {
        library(ctx).addSearchQuery(query)
        if (shortsOnly && provider == SearchProvider.YOUTUBE) return direct.shorts(query)
        val cfg = currentSettings(ctx)
        if (provider == SearchProvider.BILIBILI) {
            return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
                runCatching { serverApi(cfg.serverUrl).biliSearch(query) }
                    .getOrElse { bilibili.search(query) }
            } else {
                bilibili.search(query)
            }
        }
        return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            runCatching { serverApi(cfg.serverUrl).search(query, channelsOnly) }
                .getOrElse { SearchResponse(error = "Lỗi tìm kiếm server: ${it.message}") }
        } else {
            direct.search(query, channelsOnly)
        }
    }

    suspend fun suggest(ctx: Context, query: String): List<String> {
        val cfg = currentSettings(ctx)
        return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            serverApi(cfg.serverUrl).suggest(query).ifEmpty { direct.suggest(query) }
        } else {
            direct.suggest(query)
        }
    }

    suspend fun streams(ctx: Context, videoId: String, fresh: Boolean = false): StreamsResponse {
        val cfg = currentSettings(ctx)
        if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            return runCatching {
                serverApi(cfg.serverUrl).streams(videoId, cfg.maxHeight, cfg.forceH264, fresh)
            }.getOrElse {
                StreamsResponse(id = videoId, error = "Không gọi được server: ${it.message}")
            }
        }
        return if (isBiliId(videoId)) {
            bilibili.streams(videoId, fresh)
        } else {
            direct.streams(videoId, fresh)
        }
    }

    suspend fun related(ctx: Context, videoId: String, fallbackFromStream: List<VideoItem>): List<VideoItem> {
        if (fallbackFromStream.isNotEmpty()) return fallbackFromStream
        val cfg = currentSettings(ctx)
        return if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank()) {
            runCatching { serverApi(cfg.serverUrl).related(videoId).videos }.getOrDefault(emptyList())
        } else {
            emptyList()
        }
    }

    suspend fun recordWatch(ctx: Context, video: VideoItem, watchedMs: Long = 0L, totalMs: Long = 0L) {
        library(ctx).recordWatch(video, watchedMs, totalMs)
        val cfg = currentSettings(ctx)
        if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank() && _user.value != null) {
            serverApi(cfg.serverUrl).libraryUpsert("history", video)
        }
    }

    suspend fun toggleLater(ctx: Context, video: VideoItem): Boolean {
        val added = library(ctx).toggleLater(video)
        val cfg = currentSettings(ctx)
        if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank() && _user.value != null) {
            if (added) serverApi(cfg.serverUrl).libraryUpsert("later", video)
            else serverApi(cfg.serverUrl).libraryRemove("later", video.id)
        }
        return added
    }

    suspend fun toggleLiked(ctx: Context, video: VideoItem): Boolean {
        val added = library(ctx).toggleLiked(video)
        val cfg = currentSettings(ctx)
        if (cfg.mode == SourceMode.SERVER && cfg.serverUrl.isNotBlank() && _user.value != null) {
            if (added) serverApi(cfg.serverUrl).libraryUpsert("liked", video)
            else serverApi(cfg.serverUrl).libraryRemove("liked", video.id)
        }
        return added
    }

    suspend fun serverLibrary(ctx: Context, listKey: String): List<VideoItem> {
        val cfg = currentSettings(ctx)
        if (cfg.mode != SourceMode.SERVER || cfg.serverUrl.isBlank() || _user.value == null) return emptyList()
        return runCatching { serverApi(cfg.serverUrl).library(listKey).items }.getOrDefault(emptyList())
    }

    suspend fun refreshUser(ctx: Context) {
        val cfg = currentSettings(ctx)
        if (cfg.mode != SourceMode.SERVER || cfg.serverUrl.isBlank()) {
            _user.value = null
            return
        }
        _user.value = runCatching { serverApi(cfg.serverUrl).me().user }.getOrNull()
    }

    suspend fun loginServer(ctx: Context, email: String, password: String): AuthResponse {
        val cfg = currentSettings(ctx)
        if (cfg.serverUrl.isBlank()) return AuthResponse(error = "Chưa cấu hình địa chỉ server")
        val res = runCatching { serverApi(cfg.serverUrl).login(email, password) }
            .getOrElse { return AuthResponse(error = "Không kết nối được tới server") }
        if (res.user != null) _user.value = res.user
        return res
    }

    suspend fun logoutServer(ctx: Context) {
        val cfg = currentSettings(ctx)
        if (cfg.serverUrl.isNotBlank()) serverApi(cfg.serverUrl).logout()
        _user.value = null
    }

    suspend fun testServer(url: String): Boolean {
        val tmp = ServerApiClient(url)
        val ok = tmp.ping()
        tmp.close()
        return ok
    }

    suspend fun qrStartOnServer(ctx: Context): QrStartResponse {
        val cfg = currentSettings(ctx)
        if (cfg.serverUrl.isBlank()) return QrStartResponse(error = "Chưa cấu hình server")
        return runCatching { serverApi(cfg.serverUrl).qrStart() }
            .getOrElse { QrStartResponse(error = it.message ?: "Không tạo được mã QR") }
    }

    suspend fun qrPollOnServer(ctx: Context, pollToken: String): QrPollResponse {
        val cfg = currentSettings(ctx)
        if (cfg.serverUrl.isBlank()) return QrPollResponse(status = "expired")
        val res = runCatching { serverApi(cfg.serverUrl).qrPoll(pollToken) }
            .getOrElse { QrPollResponse(status = "pending") }
        if (res.status == "approved" && res.user != null) {
            _user.value = res.user
            library(ctx).signInProfile(
                name = res.user.name.ifBlank { res.user.email },
                identifier = res.user.email,
                provider = "google",
            )
        }
        return res
    }
}
