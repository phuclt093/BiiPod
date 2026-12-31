package com.biipod.tv.data

import android.util.LruCache
import org.schabi.newpipe.extractor.playlist.PlaylistInfo
import org.schabi.newpipe.extractor.playlist.PlaylistInfoItem
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.channel.ChannelInfo
import org.schabi.newpipe.extractor.channel.ChannelInfoItem
import org.schabi.newpipe.extractor.channel.tabs.ChannelTabInfo
import org.schabi.newpipe.extractor.channel.tabs.ChannelTabs
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.exceptions.ReCaptchaException
import org.schabi.newpipe.extractor.kiosk.KioskInfo
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.search.SearchInfo
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import org.schabi.newpipe.extractor.stream.StreamType
import java.io.IOException
import java.net.URLEncoder
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern

/**
 * Nguồn YouTube trực tiếp trên Android TV Box dùng NewPipeExtractor —
 * xem ngay không quảng cáo mà không cần mở máy tính chạy server trung gian!
 */
class DirectYouTubeSource(val httpClient: OkHttpClient) {

    private data class CacheEntry<T>(val value: T, val expiresAtMs: Long)

    private val streamCache = LruCache<String, CacheEntry<StreamsResponse>>(36)
    private val feedCache = LruCache<String, CacheEntry<List<VideoItem>>>(24)
    private val channelCache = LruCache<String, CacheEntry<ChannelPage>>(32)
    private val json = Json { ignoreUnknownKeys = true }

    @Volatile
    private var initialized = false

    private fun ensureInit() {
        if (initialized) return
        synchronized(this) {
            if (!initialized) {
                NewPipe.init(
                    OkHttpNewPipeDownloader(httpClient),
                    Localization("vi", "VN"),
                    ContentCountry("VN"),
                )
                initialized = true
            }
        }
    }

    fun clearCache() {
        streamCache.evictAll()
        feedCache.evictAll()
        channelCache.evictAll()
    }

    suspend fun feed(topic: Topic, forceRefresh: Boolean = false): FeedResponse =
        withContext(Dispatchers.IO) {
            ensureInit()
            val now = System.currentTimeMillis()
            if (!forceRefresh) {
                feedCache.get(topic.key)?.takeIf { it.expiresAtMs > now }?.let {
                    return@withContext FeedResponse(videos = it.value, label = topic.label)
                }
            }

            val items: List<VideoItem> = try {
                val list = if (topic.isTrending) {
                    val kioskList = ServiceList.YouTube.kioskList
                    val defaultExtractor = kioskList.defaultKioskExtractor
                    val kioskInfo = KioskInfo.getInfo(ServiceList.YouTube, defaultExtractor.url)
                    kioskInfo.relatedItems.filterIsInstance<StreamInfoItem>().mapNotNull(::mapStreamItem)
                } else {
                    emptyList()
                }
                list.ifEmpty { searchInternal(topic.query) }
            } catch (_: Throwable) {
                runCatching { searchInternal(topic.query) }.getOrDefault(emptyList())
            }

            if (items.isNotEmpty()) {
                feedCache.put(topic.key, CacheEntry(items, now + 5 * 60_000L))
            }
            FeedResponse(
                videos = items,
                label = topic.label,
                error = if (items.isEmpty()) "Không tải được mục ${topic.label}" else null,
            )
        }

    /**
     * Màn Tìm kiếm. channelsOnly=false dùng bộ lọc mặc định của YouTube (giống ô tìm trên youtube.com):
     * trả video kèm kênh khi thật sự liên quan (thử "pops anime": 14 video + 2 kênh).
     * channelsOnly=true dùng bộ lọc "channels" (20 kênh). Trang chủ vẫn dùng searchInternal (chỉ video).
     */
    suspend fun search(query: String, channelsOnly: Boolean = false): SearchResponse = withContext(Dispatchers.IO) {
        try {
            ensureInit()
            val filters = if (channelsOnly) listOf("channels") else emptyList()
            val qh = ServiceList.YouTube.searchQHFactory.fromQuery(query, filters, "")
            val items = SearchInfo.getInfo(ServiceList.YouTube, qh).relatedItems
            val channels = items.filterIsInstance<ChannelInfoItem>().mapNotNull { c ->
                val id = channelIdFromUrl(c.url).ifBlank { return@mapNotNull null }
                ChannelItem(
                    id = id,
                    name = c.name.orEmpty(),
                    avatar = c.thumbnails.maxByOrNull { it.width }?.url.orEmpty(),
                    subsText = formatSubscribers(c.subscriberCount),
                    verified = c.isVerified,
                )
            }.distinctBy { it.id }
            val videos = items.filterIsInstance<StreamInfoItem>()
                .mapNotNull(::mapStreamItem)
                .distinctBy { it.id }
                .take(30)
            SearchResponse(videos = videos, channels = channels)
        } catch (e: Throwable) {
            SearchResponse(videos = emptyList(), error = e.message ?: "Lỗi tìm kiếm YouTube")
        }
    }

    // NewPipe chưa hỗ trợ bộ lọc tìm Shorts. Chỉ lấy thẻ Shorts từ trang kết quả.
    suspend fun shorts(query: String): SearchResponse = withContext(Dispatchers.IO) {
        try {
            val q = URLEncoder.encode(query, "UTF-8")
            val request = okhttp3.Request.Builder()
                .url("https://www.youtube.com/results?search_query=$q&sp=EgIQCQ%3D%3D&hl=vi&gl=VN")
                .build()
            val html = httpClient.newCall(request).execute().use {
                if (!it.isSuccessful) throw IOException("YouTube HTTP ${it.code}")
                it.body?.string().orEmpty()
            }
            val raw = html.substringAfter("var ytInitialData = ", "").substringBefore(";</script>")
            val contents = org.json.JSONObject(raw).getJSONObject("contents")
                .getJSONObject("twoColumnSearchResultsRenderer").getJSONObject("primaryContents")
            val videos = linkedMapOf<String, VideoItem>()
            fun visit(node: Any?) {
                if (videos.size >= 30) return
                when (node) {
                    is org.json.JSONArray -> for (i in 0 until node.length()) visit(node.opt(i))
                    is org.json.JSONObject -> {
                        val card = node.optJSONObject("shortsLockupViewModel")
                        if (card == null) {
                            node.keys().forEach { visit(node.opt(it)) }
                            return
                        }
                        val reel = card.optJSONObject("onTap")?.optJSONObject("innertubeCommand")
                            ?.optJSONObject("reelWatchEndpoint") ?: return
                        val id = reel.optString("videoId")
                        if (!id.matches(Regex("[A-Za-z0-9_-]{11}"))) return
                        val meta = card.optJSONObject("overlayMetadata")
                        val title = meta?.optJSONObject("primaryText")?.optString("content").orEmpty()
                        videos[id] = VideoItem(
                            id = id, title = title.ifBlank { card.optString("accessibilityText", "Shorts") },
                            thumbnail = "https://i.ytimg.com/vi/$id/hqdefault.jpg",
                            durationText = "Shorts",
                        )
                    }
                }
            }
            visit(contents)
            SearchResponse(videos = videos.values.toList())
        } catch (e: Exception) {
            if (e is kotlinx.coroutines.CancellationException) throw e
            SearchResponse(videos = emptyList(), error = "Không tải được YouTube Shorts")
        }
    }

    private fun searchInternal(query: String): List<VideoItem> {
        val qh = ServiceList.YouTube.searchQHFactory.fromQuery(query, listOf("videos"), "")
        val info = SearchInfo.getInfo(ServiceList.YouTube, qh)
        return info.relatedItems
            .filterIsInstance<StreamInfoItem>()
            .mapNotNull(::mapStreamItem)
            .distinctBy { it.id }
            .take(30)
    }

    /**
     * Gợi ý tìm kiếm UTF-8 chuẩn tiếng Việt (client=firefox để tránh vỡ dấu ISO-8859-1).
     */
    suspend fun suggest(query: String): List<String> = withContext(Dispatchers.IO) {
        val clean = query.trim()
        if (clean.length < 2) return@withContext emptyList()
        runCatching {
            val encoded = URLEncoder.encode(clean, "UTF-8")
            val req = okhttp3.Request.Builder()
                .url("https://suggestqueries.google.com/complete/search?client=firefox&ds=yt&hl=vi&oe=utf-8&q=$encoded")
                .header("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0")
                .build()
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use emptyList()
                val raw = resp.body?.bytes()?.toString(Charsets.UTF_8) ?: return@use emptyList()
                val arr = json.parseToJsonElement(raw).jsonArray
                if (arr.size < 2) return@use emptyList()
                arr[1].jsonArray
                    .mapNotNull { runCatching { it.jsonPrimitive.content }.getOrNull() }
                    .filter { it.isNotBlank() && !it.contains('\uFFFD') }
                    .take(8)
            }
        }.getOrDefault(emptyList())
    }

    suspend fun streams(
        videoId: String,
        fresh: Boolean = false,
    ): StreamsResponse = withContext(Dispatchers.IO) {
        ensureInit()
        val now = System.currentTimeMillis()
        if (!fresh) {
            streamCache.get(videoId)?.takeIf { it.expiresAtMs > now }?.let {
                return@withContext it.value
            }
        }

        try {
            val watchUrl = "https://www.youtube.com/watch?v=$videoId"
            val info = StreamInfo.getInfo(ServiceList.YouTube, watchUrl)

            val isLive = info.streamType == StreamType.LIVE_STREAM ||
                info.streamType == StreamType.AUDIO_LIVE_STREAM

            val hlsFromList = info.videoStreams
                .firstOrNull { it.deliveryMethod == DeliveryMethod.HLS && it.isUrl && it.content.isNotBlank() }
                ?.content
            val hls = info.hlsUrl?.takeIf { it.isNotBlank() } ?: hlsFromList
            val dash = info.dashMpdUrl?.takeIf { it.isNotBlank() }

            val videoFormats = info.videoOnlyStreams
                .filter { it.isUrl && it.content.isNotBlank() && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
                .map { s ->
                    val h = s.height.takeIf { it > 0 } ?: parseHeight(s.getResolution())
                    val fps = s.fps.takeIf { it > 0 }
                    StreamFormat(
                        url = s.content,
                        itag = s.itag,
                        mimeType = s.format?.mimeType.orEmpty(),
                        codecs = s.codec.orEmpty(),
                        bitrate = s.bitrate,
                        width = s.width.takeIf { it > 0 },
                        height = h,
                        fps = fps,
                        label = buildString {
                            if (h != null && h > 0) append("${h}p") else append(s.getResolution().orEmpty())
                            if (fps != null && fps > 31) append(fps)
                        },
                    )
                }

            val audioFormats = info.audioStreams
                .filter { it.isUrl && it.content.isNotBlank() && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
                .map { a ->
                    StreamFormat(
                        url = a.content,
                        itag = a.itag,
                        mimeType = a.format?.mimeType.orEmpty(),
                        codecs = a.codec.orEmpty(),
                        bitrate = if (a.bitrate > 0) a.bitrate else a.averageBitrate * 1000,
                        label = "${a.averageBitrate}kbps",
                        // Video lồng tiếng tự động có nhiều track cùng bitrate: giữ thông tin để chọn track gốc.
                        audioTrackType = runCatching { a.audioTrackType?.name }.getOrNull(),
                        audioLang = runCatching { a.audioLocale?.toLanguageTag() }.getOrNull()
                            ?: runCatching { a.audioTrackId?.substringBefore('.') }.getOrNull()?.takeIf { it.isNotBlank() },
                        audioTrackName = runCatching { a.audioTrackName }.getOrNull(),
                    )
                }

            val muxedFormats = info.videoStreams
                .filter { it.isUrl && it.content.isNotBlank() && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
                .map { m ->
                    val h = m.height.takeIf { it > 0 } ?: parseHeight(m.getResolution())
                    StreamFormat(
                        url = m.content,
                        itag = m.itag,
                        mimeType = m.format?.mimeType.orEmpty(),
                        codecs = m.codec.orEmpty(),
                        bitrate = m.bitrate,
                        width = m.width.takeIf { it > 0 },
                        height = h,
                        fps = m.fps.takeIf { it > 0 },
                        label = if (h != null && h > 0) "${h}p" else m.getResolution().orEmpty(),
                    )
                }

            val related = info.relatedItems
                .filterIsInstance<StreamInfoItem>()
                .mapNotNull(::mapStreamItem)
                .distinctBy { it.id }
                .take(24)

            val thumb = info.thumbnails.maxByOrNull { it.width }?.url
                ?: "https://i.ytimg.com/vi/$videoId/hqdefault.jpg"

            val result = StreamsResponse(
                id = videoId,
                source = "BiiPod Direct",
                title = info.name.orEmpty(),
                description = info.description?.content.orEmpty(),
                uploader = info.uploaderName.orEmpty(),
                thumbnail = thumb,
                duration = info.duration.coerceAtLeast(0L),
                isLive = isLive,
                hls = hls,
                dash = dash,
                video = videoFormats,
                audio = audioFormats,
                muxed = muxedFormats,
                related = related,
                uploaderId = channelIdFromUrl(info.uploaderUrl),
                uploaderAvatar = info.uploaderAvatars.maxByOrNull { it.width }?.url.orEmpty(),
            )

            // Không cache video trực tiếp vì URL HLS hết hạn nhanh
            if (!isLive && (result.hls != null || result.video.isNotEmpty() || result.muxed.isNotEmpty())) {
                streamCache.put(videoId, CacheEntry(result, now + 15 * 60_000L))
            }
            result
        } catch (e: Throwable) {
            StreamsResponse(
                id = videoId,
                source = "BiiPod Direct",
                error = "Lỗi trích xuất (${e.javaClass.simpleName}): ${e.message ?: "Lỗi mạng"}",
            )
        }
    }

    private fun mapStreamItem(item: StreamInfoItem): VideoItem? {
        val id = extractVideoId(item.url) ?: return null
        val live = item.streamType == StreamType.LIVE_STREAM ||
            item.streamType == StreamType.AUDIO_LIVE_STREAM
        val thumb = item.thumbnails.lastOrNull()?.url?.takeIf { it.isNotBlank() }
            ?: "https://i.ytimg.com/vi/$id/hqdefault.jpg"
        return VideoItem(
            id = id,
            title = item.name.orEmpty(),
            thumbnail = thumb,
            durationText = if (live) "" else formatDuration(item.duration),
            durationSec = item.duration.coerceAtLeast(0L),
            viewsText = formatViewCount(item.viewCount),
            publishedText = item.textualUploadDate.orEmpty(),
            isLive = live,
            author = Author(
                name = item.uploaderName.orEmpty(),
                id = channelIdFromUrl(item.uploaderUrl),
                avatar = item.uploaderAvatars.lastOrNull()?.url.orEmpty(),
            ),
        )
    }

    suspend fun playlistVideos(url: String): List<VideoItem> = withContext(Dispatchers.IO) {
        ensureInit()
        PlaylistInfo.getInfo(ServiceList.YouTube, url).relatedItems
            .mapNotNull(::mapStreamItem).distinctBy { it.id }
    }

    suspend fun channel(channelId: String, tab: ChannelTab = ChannelTab.VIDEOS): ChannelPage = withContext(Dispatchers.IO) {
        ensureInit()
        val key = "$channelId|${tab.key}"
        val now = System.currentTimeMillis()
        channelCache.get(key)?.takeIf { it.expiresAtMs > now }?.let { return@withContext it.value }
        try {
            val url = when {
                channelId.startsWith("@") -> "https://www.youtube.com/$channelId"
                channelId.startsWith("http", ignoreCase = true) -> channelId
                else -> "https://www.youtube.com/channel/$channelId"
            }
            val info = ChannelInfo.getInfo(ServiceList.YouTube, url)
            val filter = when (tab) {
                ChannelTab.ALL, ChannelTab.VIDEOS -> ChannelTabs.VIDEOS
                ChannelTab.LIVE -> ChannelTabs.LIVESTREAMS
                ChannelTab.SHORTS -> ChannelTabs.SHORTS
                ChannelTab.PLAYLISTS -> ChannelTabs.PLAYLISTS
            }
            var playlists = emptyList<ChannelPlaylist>()
            var tabError: String? = null
            val videos = runCatching {
                // YouTube's uploads playlist combines videos, Shorts and broadcasts in publish order.
                val uploads = if (tab == ChannelTab.ALL && info.id.startsWith("UC")) {
                    runCatching {
                        playlistVideos("https://www.youtube.com/playlist?list=UU${info.id.drop(2)}")
                    }.getOrNull()
                } else null
                val streams = uploads?.takeIf { it.isNotEmpty() } ?: run {
                    val handler = info.tabs.firstOrNull { it.contentFilters.contains(filter) }
                        ?: return@runCatching emptyList<VideoItem>()
                    val items = ChannelTabInfo.getInfo(ServiceList.YouTube, handler).relatedItems
                    if (tab == ChannelTab.PLAYLISTS) {
                        playlists = items.filterIsInstance<PlaylistInfoItem>()
                            .distinctBy { it.url }
                            .map { ChannelPlaylist(it.url, it.name.orEmpty(), it.thumbnails.lastOrNull()?.url.orEmpty()) }
                    }
                    items.filterIsInstance<StreamInfoItem>().mapNotNull(::mapStreamItem)
                }
                streams
                    .map { v ->
                        // Item trong tab kênh thường thiếu tên/ID người đăng: điền từ kênh.
                        if (v.author.id.isBlank() || v.author.name.isBlank()) v.copy(author = v.author.copy(
                            id = v.author.id.ifBlank { info.id.orEmpty() },
                            name = v.author.name.ifBlank { info.name.orEmpty() },
                        )) else v
                    }
                    .distinctBy { it.id }
            }.getOrElse { e -> tabError = "Không tải được mục ${tab.label}: ${e.message}"; emptyList() }
            val page = ChannelPage(
                id = info.id.orEmpty().ifBlank { channelId },
                name = info.name.orEmpty(),
                avatar = info.avatars.maxByOrNull { it.width }?.url.orEmpty(),
                banner = info.banners.maxByOrNull { it.width }?.url.orEmpty(),
                subsText = formatSubscribers(info.subscriberCount),
                description = info.description.orEmpty(),
                videos = videos,
                playlists = playlists,
                error = tabError?.takeIf { videos.isEmpty() },
            )
            if (tabError == null) channelCache.put(key, CacheEntry(page, now + 10 * 60_000L))
            page
        } catch (e: Throwable) {
            ChannelPage(id = channelId, error = "Không mở được kênh (${e.javaClass.simpleName}): ${e.message ?: "lỗi mạng"}")
        }
    }

    private fun parseHeight(resolution: String?): Int? {
        if (resolution.isNullOrBlank()) return null
        val m = HEIGHT_RE.matcher(resolution)
        return if (m.find()) m.group(1)?.toIntOrNull() else null
    }

    companion object {
        private val VIDEO_ID_RE = Pattern.compile("(?:v=|/shorts/|youtu\\.be/|/live/)([A-Za-z0-9_-]{11})")
        private val HEIGHT_RE = Pattern.compile("(\\d{3,4})p")

        fun extractVideoId(url: String?): String? {
            if (url.isNullOrBlank()) return null
            val m = VIDEO_ID_RE.matcher(url)
            return if (m.find()) m.group(1) else null
        }

        fun createSharedOkHttp(): OkHttpClient = OkHttpClient.Builder()
            .connectTimeout(15, TimeUnit.SECONDS)
            .readTimeout(25, TimeUnit.SECONDS)
            .writeTimeout(15, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()
    }
}

private class OkHttpNewPipeDownloader(private val client: OkHttpClient) : Downloader() {
    @Throws(IOException::class, ReCaptchaException::class)
    override fun execute(request: Request): Response {
        val method = request.httpMethod()
        val body = request.dataToSend()?.toRequestBody(null)
            ?: if (method.equals("POST", ignoreCase = true)) ByteArray(0).toRequestBody(null) else null

        val builder = okhttp3.Request.Builder()
            .url(request.url())
            .method(method, body)

        var hasUa = false
        for ((name, values) in request.headers()) {
            if (name.equals("User-Agent", ignoreCase = true)) hasUa = true
            builder.removeHeader(name)
            for (v in values) builder.addHeader(name, v)
        }
        if (!hasUa) {
            builder.header(
                "User-Agent",
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:132.0) Gecko/20100101 Firefox/132.0"
            )
        }

        client.newCall(builder.build()).execute().use { resp ->
            if (resp.code == 429) {
                throw ReCaptchaException("YouTube yêu cầu xác minh (429)", request.url())
            }
            val bodyStr = resp.body?.string().orEmpty()
            return Response(
                resp.code,
                resp.message,
                resp.headers.toMultimap(),
                bodyStr,
                resp.request.url.toString(),
            )
        }
    }
}
