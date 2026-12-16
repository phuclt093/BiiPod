package com.biipod.tv.data

import android.util.LruCache
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import kotlinx.serialization.json.longOrNull
import okhttp3.OkHttpClient
import okhttp3.Request
import java.net.URLEncoder

/**
 * Nguồn Bilibili.tv (quốc tế — hỗ trợ tiếng Việt vi_VN) chạy trực tiếp trên Android TV Box:
 * - Không cần PC / server trung gian
 * - Hỗ trợ cả Video UGC (bili_v_<aid>) và Anime / Phim bộ (bili_p_<season>_<ep>)
 * - Trích xuất luồng Video H.264 + Audio AAC từ Akamai CDN để phát mượt bằng Media3 ExoPlayer
 */
class BilibiliSource(private val httpClient: OkHttpClient) {

    private data class CacheEntry<T>(val value: T, val expiresAtMs: Long)

    private val feedCache = LruCache<String, CacheEntry<List<VideoItem>>>(12)
    private val streamCache = LruCache<String, CacheEntry<StreamsResponse>>(24)
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    companion object {
        private const val API = "https://api.bilibili.tv/intl/gateway"
        const val REFERER = "https://www.bilibili.tv/vi/"
        private const val ORIGIN = "https://www.bilibili.tv"
        private const val UA =
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36"

        private val HOME_KEYWORDS = listOf(
            "anime", "hoạt hình trung quốc", "tu tiên", "hành động",
            "anime vietsub", "one piece", "naruto", "hài hước anime", "review anime", "nhạc anime",
        )
        private val HTML_TAG_RE = Regex("<[^>]+>")
        private val PATH_ID_RE = Regex("/(video|play)/(\\d+)(?:/(\\d+))?")
    }

    fun clearCache() {
        feedCache.evictAll()
        streamCache.evictAll()
    }

    private fun biliGet(path: String, params: Map<String, String> = emptyMap()): JsonObject? {
        val sb = StringBuilder(API).append(path)
            .append(if (path.contains('?')) '&' else '?')
            .append("s_locale=vi_VN&platform=web")
        for ((k, v) in params) {
            sb.append('&').append(k).append('=').append(URLEncoder.encode(v, "UTF-8"))
        }
        val req = Request.Builder()
            .url(sb.toString())
            .header("User-Agent", UA)
            .header("Accept", "application/json")
            .header("Referer", REFERER)
            .header("Origin", ORIGIN)
            .build()

        return runCatching {
            httpClient.newCall(req).execute().use { resp ->
                if (!resp.isSuccessful) return@use null
                val raw = resp.body?.string().orEmpty().trimStart('\uFEFF').trim()
                if (raw.isBlank()) return@use null
                val obj = json.parseToJsonElement(raw).jsonObject
                val code = obj["code"]?.jsonPrimitive?.intOrNull
                if (code != null && code != 0) return@use null
                obj
            }
        }.getOrNull()
    }

    suspend fun home(forceRefresh: Boolean = false): FeedResponse = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        if (!forceRefresh) {
            feedCache.get("home")?.takeIf { it.expiresAtMs > now }?.let {
                return@withContext FeedResponse(videos = it.value, label = "Bilibili · Anime & Phim")
            }
        }

        val pickedKeywords = if (forceRefresh) HOME_KEYWORDS.shuffled().take(4) else HOME_KEYWORDS.take(4)
        val lists = coroutineScope {
            val timelineJob = async {
                val obj = biliGet("/web/v2/home/timeline")
                if (obj != null) collectItems(obj["data"] ?: obj, 20) else emptyList()
            }
            val searchJobs = pickedKeywords.map { kw ->
                async { searchInternal(kw, 12) }
            }
            listOf(timelineJob.await()) + searchJobs.awaitAll()
        }

        // Trộn xen kẽ để phong phú nội dung
        val out = mutableListOf<VideoItem>()
        val seen = HashSet<String>()
        var idx = 0
        while (out.size < 36) {
            var any = false
            for (l in lists) {
                val item = l.getOrNull(idx) ?: continue
                any = true
                if (seen.add(item.id)) out.add(item)
                if (out.size >= 36) break
            }
            if (!any) break
            idx++
        }

        if (out.isNotEmpty()) {
            feedCache.put("home", CacheEntry(out, now + 8 * 60_000L))
        }
        FeedResponse(
            videos = out,
            label = "Bilibili · Anime & Phim",
            error = if (out.isEmpty()) "Không tải được danh sách từ Bilibili.tv" else null,
        )
    }

    suspend fun search(query: String): SearchResponse = withContext(Dispatchers.IO) {
        val items = searchInternal(query, 30)
        SearchResponse(
            videos = items,
            error = if (items.isEmpty()) "Không thấy kết quả Bilibili cho \"$query\"" else null,
        )
    }

    private fun searchInternal(query: String, limit: Int): List<VideoItem> {
        val clean = query.trim()
        if (clean.isEmpty()) return emptyList()
        val obj = biliGet("/web/v2/search_v2", mapOf("keyword" to clean, "pn" to "1", "ps" to limit.toString()))
            ?: biliGet("/web/v2/search_result", mapOf("keyword" to clean, "pn" to "1", "ps" to limit.toString()))
            ?: return emptyList()
        return collectItems(obj["data"] ?: obj, limit)
    }

    suspend fun streams(biliId: String, fresh: Boolean = false): StreamsResponse = withContext(Dispatchers.IO) {
        val now = System.currentTimeMillis()
        if (!fresh) {
            streamCache.get(biliId)?.takeIf { it.expiresAtMs > now }?.let {
                return@withContext it.value
            }
        }

        val params = mutableMapOf(
            "qn" to "64",
            "type" to "0",
            "device" to "wap",
            "tf" to "0",
        )

        var resolvedTitle = ""
        if (biliId.startsWith("bili_v_")) {
            params["aid"] = biliId.removePrefix("bili_v_")
        } else if (biliId.startsWith("bili_p_")) {
            val parts = biliId.removePrefix("bili_p_").split("_")
            val seasonId = parts.getOrNull(0).orEmpty()
            var epId = parts.getOrNull(1).orEmpty()
            if (epId.isBlank() && seasonId.isNotBlank()) {
                val epInfo = resolveFirstEpisode(seasonId)
                epId = epInfo.first
                resolvedTitle = epInfo.second
            }
            if (epId.isBlank()) {
                return@withContext StreamsResponse(
                    id = biliId,
                    source = "Bilibili",
                    error = "Không tìm thấy tập phát được cho phim Bilibili này (có thể cần VIP hoặc bị khóa vùng).",
                )
            }
            params["ep_id"] = epId
        } else {
            return@withContext StreamsResponse(id = biliId, source = "Bilibili", error = "Mã video Bilibili không hợp lệ.")
        }

        val obj = biliGet("/web/playurl", params)
            ?: return@withContext StreamsResponse(
                id = biliId,
                source = "Bilibili",
                error = "Bilibili.tv không trả về luồng phát (video có thể yêu cầu VIP hoặc khóa khu vực).",
            )

        val playurl = obj["data"]?.jsonObject?.get("playurl")?.jsonObject
            ?: return@withContext StreamsResponse(
                id = biliId,
                source = "Bilibili",
                error = "Không tìm thấy dữ liệu playurl từ Bilibili.tv.",
            )

        val durationMs = playurl["duration"]?.jsonPrimitive?.longOrNull ?: 0L
        val videoList = mutableListOf<StreamFormat>()
        val audioList = mutableListOf<StreamFormat>()

        playurl["video"]?.jsonArray?.forEach { elem ->
            val vObj = elem.jsonObject
            val res = vObj["video_resource"]?.jsonObject ?: return@forEach
            val url = res["url"]?.jsonPrimitive?.content.orEmpty()
                .ifBlank { res["backup_url"]?.jsonArray?.firstOrNull()?.jsonPrimitive?.content.orEmpty() }
            if (url.isBlank()) return@forEach

            val info = vObj["stream_info"]?.jsonObject
            val q = res["quality"]?.jsonPrimitive?.intOrNull ?: info?.get("quality")?.jsonPrimitive?.intOrNull ?: 32
            val desc = info?.get("desc_words")?.jsonPrimitive?.content.orEmpty()
            val height = parseBiliHeight(desc, q)
            val codecId = res["codec_id"]?.jsonPrimitive?.intOrNull ?: 7
            val codecStr = when (codecId) {
                7 -> "avc1"
                12 -> "hev1"
                13 -> "av01"
                else -> "avc1"
            }
            videoList.add(
                StreamFormat(
                    url = url,
                    itag = q,
                    mimeType = "video/mp4",
                    codecs = codecStr,
                    bitrate = res["bandwidth"]?.jsonPrimitive?.intOrNull ?: 0,
                    height = height,
                    label = desc.ifBlank { "${height}p" },
                )
            )
        }

        playurl["audio_resource"]?.jsonArray?.forEach { elem ->
            val aObj = elem.jsonObject
            val url = aObj["url"]?.jsonPrimitive?.content.orEmpty()
                .ifBlank { aObj["backup_url"]?.jsonArray?.firstOrNull()?.jsonPrimitive?.content.orEmpty() }
            if (url.isBlank()) return@forEach
            audioList.add(
                StreamFormat(
                    url = url,
                    itag = aObj["quality"]?.jsonPrimitive?.intOrNull ?: 30232,
                    mimeType = "audio/mp4",
                    codecs = "mp4a",
                    bitrate = aObj["bandwidth"]?.jsonPrimitive?.intOrNull ?: 128_000,
                    label = "AAC",
                )
            )
        }

        if (videoList.isEmpty()) {
            return@withContext StreamsResponse(
                id = biliId,
                source = "Bilibili",
                error = "Video Bilibili này không có luồng miễn phí khả dụng.",
            )
        }

        val related = feedCache.get("home")?.value?.filterNot { it.id == biliId }?.take(16).orEmpty()

        val result = StreamsResponse(
            id = biliId,
            source = "Bilibili",
            title = resolvedTitle,
            duration = durationMs / 1000L,
            isLive = false,
            referer = REFERER,
            video = videoList,
            audio = audioList,
            related = related,
        )
        streamCache.put(biliId, CacheEntry(result, now + 10 * 60_000L))
        result
    }

    private fun resolveFirstEpisode(seasonId: String): Pair<String, String> {
        val obj = biliGet("/web/v2/ogv/play/episodes", mapOf("season_id" to seasonId))
            ?: biliGet("/web/v2/ogv/view/app/season", mapOf("season_id" to seasonId))
            ?: return "" to ""
        val stack = ArrayDeque<JsonElement>()
        stack.add(obj)
        var guard = 0
        while (stack.isNotEmpty() && guard++ < 5000) {
            val cur = stack.removeLast()
            when (cur) {
                is JsonObject -> {
                    val ep = strField(cur, "episode_id", "ep_id")
                    if (ep.isNotBlank() && ep.all(Char::isDigit)) {
                        val title = strField(cur, "long_title_display", "title_display", "title")
                        return ep to cleanHtml(title)
                    }
                    cur.values.forEach { stack.add(it) }
                }
                is JsonArray -> {
                    for (i in cur.size - 1 downTo 0) stack.add(cur[i])
                }
                else -> {}
            }
        }
        return "" to ""
    }

    private fun parseBiliHeight(desc: String, quality: Int): Int {
        val m = Regex("(\\d{3,4})").find(desc)
        m?.groupValues?.getOrNull(1)?.toIntOrNull()?.let { if (it in 144..2160) return it }
        return when {
            quality >= 112 -> 1080
            quality >= 80 -> 1080
            quality >= 64 -> 720
            quality >= 32 -> 480
            quality >= 16 -> 360
            else -> 240
        }
    }

    private fun collectItems(root: JsonElement, limit: Int): List<VideoItem> {
        val out = mutableListOf<VideoItem>()
        val seen = HashSet<String>()
        val stack = ArrayDeque<JsonElement>()
        stack.add(root)
        var guard = 0
        while (stack.isNotEmpty() && out.size < limit && guard++ < 25000) {
            val cur = stack.removeLast()
            when (cur) {
                is JsonObject -> {
                    val item = mapJsonToItem(cur)
                    if (item != null && seen.add(item.id)) {
                        out.add(item)
                    } else {
                        cur.values.forEach { if (it is JsonObject || it is JsonArray) stack.add(it) }
                    }
                }
                is JsonArray -> {
                    for (i in cur.size - 1 downTo 0) {
                        val child = cur[i]
                        if (child is JsonObject || child is JsonArray) stack.add(child)
                    }
                }
                else -> {}
            }
        }
        return out
    }

    private fun mapJsonToItem(n: JsonObject): VideoItem? {
        val title = cleanHtml(strField(n, "title", "title_display", "long_title_display", "name"))
        val coverRaw = strField(n, "cover", "horizontal_cover", "vertical_cover", "pic", "thumbnail")
        val cover = normalizeImg(coverRaw)
        if (title.isBlank() || cover.isBlank()) return null

        val season = digitsField(n, "season_id")
        val ep = digitsField(n, "episode_id", "ep_id")
        val aid = digitsField(n, "aid", "av_id")

        var id = when {
            season.isNotEmpty() && ep.isNotEmpty() -> "bili_p_${season}_${ep}"
            season.isNotEmpty() -> "bili_p_$season"
            aid.isNotEmpty() -> "bili_v_$aid"
            else -> ""
        }
        if (id.isEmpty()) {
            val link = strField(n, "url", "link", "jump_url")
            val m = PATH_ID_RE.find(link)
            if (m != null) {
                val kind = m.groupValues[1]
                val a = m.groupValues[2]
                val b = m.groupValues[3]
                id = if (kind == "video") "bili_v_$a" else if (b.isNotEmpty()) "bili_p_${a}_${b}" else "bili_p_$a"
            }
        }
        if (id.isEmpty()) return null

        val author = cleanHtml(strField(n, "author", "author_name", "uploader", "up_name")).ifBlank { "Bilibili" }
        val views = cleanHtml(strField(n, "view", "index_show", "styles", "play"))
        val durText = strField(n, "duration", "duration_text", "duration_display")

        return VideoItem(
            id = id,
            title = title,
            thumbnail = cover,
            durationText = durText,
            viewsText = views,
            author = Author(name = author),
        )
    }

    private fun strField(obj: JsonObject, vararg keys: String): String {
        for (k in keys) {
            val prim = obj[k] as? JsonPrimitive ?: continue
            val v = prim.content.trim()
            if (v.isNotEmpty() && v != "null") return v
        }
        return ""
    }

    private fun digitsField(obj: JsonObject, vararg keys: String): String {
        val v = strField(obj, *keys)
        return if (v.isNotEmpty() && v.all(Char::isDigit)) v else ""
    }

    private fun normalizeImg(raw: String): String {
        if (raw.isBlank()) return ""
        return when {
            raw.startsWith("//") -> "https:$raw"
            raw.startsWith("http://") -> "https://" + raw.removePrefix("http://")
            else -> raw
        }
    }

    private fun cleanHtml(s: String): String = HTML_TAG_RE.replace(s, "").trim()
}
