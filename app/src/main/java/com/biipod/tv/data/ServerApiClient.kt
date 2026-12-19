package com.biipod.tv.data

import android.content.Context
import android.net.wifi.WifiManager
import io.ktor.client.HttpClient
import io.ktor.client.call.body
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.plugins.cookies.AcceptAllCookiesStorage
import io.ktor.client.plugins.cookies.HttpCookies
import io.ktor.client.request.delete
import io.ktor.client.request.get
import io.ktor.client.request.parameter
import io.ktor.client.request.post
import io.ktor.client.request.setBody
import io.ktor.client.statement.bodyAsText
import io.ktor.http.ContentType
import io.ktor.http.contentType
import io.ktor.http.isSuccess
import io.ktor.serialization.kotlinx.json.json
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.withContext
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.InetSocketAddress
import java.net.Socket

/**
 * Client tương thích 100% với server `vitube-web` của LT_Vitube (LAN hoặc HTTPS Cloud).
 */
class ServerApiClient(baseUrl: String) {
    val base: String = BiiPodSettings.normalizeServerUrl(baseUrl)

    private val jsonConfig = Json {
        ignoreUnknownKeys = true
        isLenient = true
        coerceInputValues = true
    }

    private val client = HttpClient(OkHttp) {
        install(ContentNegotiation) { json(jsonConfig) }
        install(HttpCookies) { storage = AcceptAllCookiesStorage() }
        install(HttpTimeout) {
            connectTimeoutMillis = 12_000
            requestTimeoutMillis = 35_000
            socketTimeoutMillis = 30_000
        }
    }

    fun close() = runCatching { client.close() }

    suspend fun ping(): Boolean = runCatching {
        if (base.isBlank()) return false
        val resp = client.get("$base/api/feed") {
            parameter("tab", "trending")
        }
        resp.status.isSuccess()
    }.getOrDefault(false)

    suspend fun feed(tabKey: String): FeedResponse =
        client.get("$base/api/feed") { parameter("tab", tabKey) }.body()

    /** type="channel" → chỉ kênh; mặc định server trả video + kênh liên quan. */
    suspend fun search(query: String, channelsOnly: Boolean = false): SearchResponse =
        client.get("$base/api/search") {
            parameter("q", query)
            if (channelsOnly) parameter("type", "channel")
        }.body()

    /** /api/channel/[id] của vitube-web (tab: videos | live | shorts). */
    suspend fun channel(channelId: String, tab: String): ChannelPage =
        client.get("$base/api/channel/$channelId") { parameter("tab", tab) }.body()

    suspend fun suggest(query: String): List<String> = runCatching {
        val raw = client.get("$base/api/suggest") { parameter("q", query) }.bodyAsText()
        val el = jsonConfig.parseToJsonElement(raw)
        val arr = el.jsonObject["suggestions"]?.jsonArray ?: el.jsonArray
        arr.mapNotNull { runCatching { it.jsonPrimitive.content }.getOrNull() }.take(8)
    }.getOrDefault(emptyList())

    suspend fun streams(
        videoId: String,
        maxHeight: Int,
        forceH264: Boolean,
        fresh: Boolean = false,
    ): StreamsResponse {
        val raw: StreamsResponse = client.get("$base/api/streams/$videoId") {
            if (maxHeight > 0) parameter("maxHeight", maxHeight)
            if (forceH264) parameter("tv", "1")
            if (fresh) parameter("fresh", "1")
        }.body()
        // Chuẩn hoá đường dẫn tương đối (/api/manifest/...) sang tuyệt đối
        return raw.copy(
            dash = raw.dash?.let { if (it.startsWith("/")) "$base$it" else it },
            hls = raw.hls?.let { if (it.startsWith("/")) "$base$it" else it },
            video = raw.video.map { f -> f.copy(url = if (f.url.startsWith("/")) "$base${f.url}" else f.url) },
            audio = raw.audio.map { f -> f.copy(url = if (f.url.startsWith("/")) "$base${f.url}" else f.url) },
            muxed = raw.muxed.map { f -> f.copy(url = if (f.url.startsWith("/")) "$base${f.url}" else f.url) },
        )
    }

    suspend fun related(videoId: String): RelatedResponse =
        client.post("$base/api/related/$videoId") {
            contentType(ContentType.Application.Json)
            setBody("{}")
        }.body()

    suspend fun me(): AuthResponse = client.get("$base/api/auth/me").body()

    @Serializable
    private data class LoginBody(val email: String, val password: String)

    suspend fun login(email: String, password: String): AuthResponse =
        client.post("$base/api/auth/login") {
            contentType(ContentType.Application.Json)
            setBody(LoginBody(email, password))
        }.body()

    suspend fun logout() {
        runCatching { client.post("$base/api/auth/logout") }
    }

    @Serializable
    private data class QrActionBody(val action: String, val poll: String = "")

    suspend fun qrStart(): QrStartResponse =
        client.post("$base/api/auth/qr") {
            contentType(ContentType.Application.Json)
            setBody(QrActionBody(action = "start"))
        }.body()

    suspend fun qrPoll(pollToken: String): QrPollResponse =
        client.post("$base/api/auth/qr") {
            contentType(ContentType.Application.Json)
            setBody(QrActionBody(action = "poll", poll = pollToken))
        }.body()

    suspend fun biliHome(): FeedResponse {
        val raw = client.get("$base/api/bili/home").bodyAsText()
        val obj = jsonConfig.parseToJsonElement(raw).jsonObject
        val items = obj["items"]?.let { jsonConfig.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(VideoItem.serializer()), it) }
            .orEmpty()
        return FeedResponse(videos = items, label = "Bilibili")
    }

    suspend fun biliSearch(query: String): SearchResponse {
        val raw = client.get("$base/api/bili/search") { parameter("q", query) }.bodyAsText()
        val obj = jsonConfig.parseToJsonElement(raw).jsonObject
        val items = obj["items"]?.let { jsonConfig.decodeFromJsonElement(kotlinx.serialization.builtins.ListSerializer(VideoItem.serializer()), it) }
            .orEmpty()
        return SearchResponse(videos = items)
    }

    suspend fun library(listKey: String): LibraryResponse =
        client.get("$base/api/library") { parameter("list", listKey) }.body()

    @Serializable
    private data class LibraryUpsertBody(val list: String, val item: VideoItem)

    suspend fun libraryUpsert(listKey: String, item: VideoItem) {
        runCatching {
            client.post("$base/api/library") {
                contentType(ContentType.Application.Json)
                setBody(LibraryUpsertBody(listKey, item))
            }
        }
    }

    suspend fun libraryRemove(listKey: String, videoId: String) {
        runCatching {
            client.delete("$base/api/library") {
                parameter("list", listKey)
                parameter("videoId", videoId)
            }
        }
    }

    companion object {
        /**
         * Quét nhanh cổng 3000 trong cùng lớp mạng LAN (/24) của TV Box để tìm server ViTube/BiiPod
         * mà người dùng không cần gõ địa chỉ IP bằng điều khiển từ xa.
         */
        suspend fun discoverLanServers(ctx: Context): List<String> = withContext(Dispatchers.IO) {
            val prefix = findLanPrefix(ctx) ?: return@withContext emptyList()
            val found = mutableListOf<String>()
            // Quét theo lô 32 IP song song với timeout ngắn 220ms -> xong cả /24 trong ~1.8 giây!
            val hosts = (1..254).map { "$prefix.$it" }
            for (batch in hosts.chunked(32)) {
                val hits = coroutineScope {
                    batch.map { ip ->
                        async {
                            if (isPortOpen(ip, 3000, 220)) "http://$ip:3000" else null
                        }
                    }.awaitAll().filterNotNull()
                }
                found.addAll(hits)
                if (found.size >= 3) break
            }
            found
        }

        private fun isPortOpen(ip: String, port: Int, timeoutMs: Int): Boolean {
            return try {
                Socket().use { sock ->
                    sock.connect(InetSocketAddress(ip, port), timeoutMs)
                    true
                }
            } catch (_: Throwable) {
                false
            }
        }

        private fun findLanPrefix(ctx: Context): String? {
            // Ưu tiên đọc từ NetworkInterface (chạy được cả Ethernet lẫn Wi-Fi trên TV Box)
            runCatching {
                val ifaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
                while (ifaces.hasMoreElements()) {
                    val iface = ifaces.nextElement()
                    if (!iface.isUp || iface.isLoopback) continue
                    val addrs = iface.inetAddresses
                    while (addrs.hasMoreElements()) {
                        val addr = addrs.nextElement()
                        if (addr is Inet4Address && addr.isSiteLocalAddress) {
                            val parts = addr.hostAddress?.split(".")
                            if (parts != null && parts.size == 4) {
                                return "${parts[0]}.${parts[1]}.${parts[2]}"
                            }
                        }
                    }
                }
            }
            // Dự phòng đọc WifiManager
            @Suppress("DEPRECATION")
            return runCatching {
                val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
                val ip = wm?.connectionInfo?.ipAddress ?: 0
                if (ip == 0) null
                else "${ip and 0xff}.${(ip shr 8) and 0xff}.${(ip shr 16) and 0xff}"
            }.getOrNull()
        }
    }
}
