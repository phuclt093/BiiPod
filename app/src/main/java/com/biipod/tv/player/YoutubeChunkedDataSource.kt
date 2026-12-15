package com.biipod.tv.player

import android.net.Uri
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.BaseDataSource
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.okhttp.OkHttpDataSource
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Request
import okhttp3.Response
import java.io.IOException
import java.io.InputStream
import java.util.concurrent.TimeUnit
import kotlin.math.min

/**
 * DataSource chia nhỏ từng mảnh ~2 MB (`&range=start-end`) cho URL `googlevideo.com/videoplayback`.
 *
 * Vì sao cực kỳ quan trọng cho YouTube VOD trên Android TV Box:
 * - YouTube bóp băng thông (hoặc cắt ngang) các kết nối progressive liên tục xuống ~40 KB/s,
 *   khiến ExoPlayer phát được 1 khung hình đầu rồi kẹt mãi ở "Đang tải đệm…".
 * - Khi gửi từng chunk 2 MB kèm `&range=` + HTTP/1.1 riêng biệt cho luồng hình và luồng tiếng
 *   (giống cơ chế của NewPipe / SmartTube), YouTube trả full băng thông và tua cực nhanh!
 * - Với URL không phải googlevideo/videoplayback (HLS, DASH, server LAN…), chuyển thẳng qua OkHttpDataSource.
 */
@UnstableApi
class YoutubeChunkedDataSource(
    private val client: OkHttpClient,
    private val fallback: DataSource,
) : BaseDataSource(/* isNetwork = */ true) {

    class Factory : DataSource.Factory {
        private val streamClient: OkHttpClient = OkHttpClient.Builder()
            .protocols(listOf(Protocol.HTTP_1_1))
            .connectTimeout(12, TimeUnit.SECONDS)
            .readTimeout(15, TimeUnit.SECONDS)
            .writeTimeout(12, TimeUnit.SECONDS)
            .followRedirects(true)
            .followSslRedirects(true)
            .build()

        private val fallbackFactory = OkHttpDataSource.Factory(streamClient)

        override fun createDataSource(): DataSource =
            YoutubeChunkedDataSource(streamClient, fallbackFactory.createDataSource())
    }

    private var usingFallback = false
    private var baseDataSpec: DataSpec? = null
    private var currentUri: Uri? = null
    private var currentPosition: Long = 0L
    private var totalLength: Long = C.LENGTH_UNSET.toLong()
    private var bytesRemainingInSpec: Long = C.LENGTH_UNSET.toLong()

    private var activeResponse: Response? = null
    private var activeStream: InputStream? = null
    private var currentChunkRemaining: Long = 0L
    private var requestNumber: Int = 0
    private var opened = false

    private fun shouldChunk(uri: Uri): Boolean {
        val host = uri.host?.lowercase().orEmpty()
        val path = uri.path?.lowercase().orEmpty()
        if (!host.contains("googlevideo.com") || !path.contains("videoplayback")) return false
        if (path.endsWith(".m3u8") || path.endsWith(".mpd")) return false
        return true
    }

    override fun open(dataSpec: DataSpec): Long {
        if (!shouldChunk(dataSpec.uri)) {
            usingFallback = true
            return fallback.open(dataSpec)
        }

        usingFallback = false
        baseDataSpec = dataSpec
        currentUri = dataSpec.uri
        currentPosition = dataSpec.position
        bytesRemainingInSpec = dataSpec.length
        totalLength = parseClen(dataSpec.uri)
        requestNumber = 0

        transferInitializing(dataSpec)
        openNextChunk()
        opened = true
        transferStarted(dataSpec)

        return when {
            bytesRemainingInSpec != C.LENGTH_UNSET.toLong() -> bytesRemainingInSpec
            totalLength != C.LENGTH_UNSET.toLong() -> (totalLength - currentPosition).coerceAtLeast(0L)
            else -> C.LENGTH_UNSET.toLong()
        }
    }

    private fun parseClen(uri: Uri): Long {
        return uri.getQueryParameter("clen")?.toLongOrNull()?.takeIf { it > 0L }
            ?: C.LENGTH_UNSET.toLong()
    }

    private fun buildChunkUrl(uri: Uri, start: Long, endInclusive: Long): String {
        val raw = uri.toString()
        // Xóa tham số range/rn cũ nếu có để gắn chính xác mảnh mới
        val cleaned = raw
            .replace(Regex("[&?]range=[^&]*"), "")
            .replace(Regex("[&?]rn=[^&]*"), "")
        val sep = if (cleaned.contains('?')) '&' else '?'
        requestNumber++
        return "${cleaned}${sep}range=${start}-${endInclusive}&rn=${requestNumber}"
    }

    private fun openNextChunk(): Boolean {
        closeCurrentResponse()

        if (bytesRemainingInSpec == 0L) return false
        if (totalLength != C.LENGTH_UNSET.toLong() && currentPosition >= totalLength) return false

        val spec = baseDataSpec ?: return false
        val uri = currentUri ?: return false

        var chunkLen = CHUNK_SIZE_BYTES
        if (bytesRemainingInSpec != C.LENGTH_UNSET.toLong()) {
            chunkLen = min(chunkLen, bytesRemainingInSpec)
        }
        if (totalLength != C.LENGTH_UNSET.toLong()) {
            val left = totalLength - currentPosition
            if (left <= 0L) return false
            chunkLen = min(chunkLen, left)
        }

        val endInclusive = currentPosition + chunkLen - 1L
        val chunkUrl = buildChunkUrl(uri, currentPosition, endInclusive)

        val req = Request.Builder()
            .url(chunkUrl)
            .header("Accept-Encoding", "identity")
            .header("Connection", "keep-alive")
            .build()

        val resp = client.newCall(req).execute()
        if (!resp.isSuccessful) {
            val code = resp.code
            resp.close()
            if (code == 416) return false
            throw IOException("YouTube HTTP $code khi tải chunk range=$currentPosition-$endInclusive")
        }

        val body = resp.body ?: run {
            resp.close()
            throw IOException("Phản hồi chunk trống")
        }

        val contentLen = body.contentLength()
        if (contentLen == 0L) {
            resp.close()
            return false
        }

        activeResponse = resp
        activeStream = body.byteStream()
        currentChunkRemaining = if (contentLen > 0L) contentLen else chunkLen
        return true
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (usingFallback) return fallback.read(buffer, offset, length)
        if (length == 0) return 0
        if (bytesRemainingInSpec == 0L) return C.RESULT_END_OF_INPUT

        while (true) {
            if (activeStream == null || currentChunkRemaining <= 0L) {
                if (!openNextChunk()) return C.RESULT_END_OF_INPUT
            }

            val stream = activeStream ?: return C.RESULT_END_OF_INPUT
            val maxToRead = buildMaxRead(length)
            val bytesRead = stream.read(buffer, offset, maxToRead)
            if (bytesRead == -1) {
                // Hết mảnh hiện tại → mở mảnh kế tiếp nếu chưa tới cuối file
                closeCurrentResponse()
                if (totalLength != C.LENGTH_UNSET.toLong() && currentPosition >= totalLength) {
                    return C.RESULT_END_OF_INPUT
                }
                if (bytesRemainingInSpec == 0L) return C.RESULT_END_OF_INPUT
                continue
            }

            currentPosition += bytesRead
            if (currentChunkRemaining > 0L) currentChunkRemaining -= bytesRead
            if (bytesRemainingInSpec != C.LENGTH_UNSET.toLong()) {
                bytesRemainingInSpec = (bytesRemainingInSpec - bytesRead).coerceAtLeast(0L)
            }
            bytesTransferred(bytesRead)
            return bytesRead
        }
    }

    private fun buildMaxRead(requested: Int): Int {
        var max = requested
        if (bytesRemainingInSpec != C.LENGTH_UNSET.toLong()) {
            max = min(max.toLong(), bytesRemainingInSpec).toInt()
        }
        return max.coerceAtLeast(1)
    }

    override fun getUri(): Uri? = if (usingFallback) fallback.uri else currentUri

    override fun close() {
        if (usingFallback) {
            usingFallback = false
            fallback.close()
            return
        }
        closeCurrentResponse()
        currentUri = null
        baseDataSpec = null
        if (opened) {
            opened = false
            transferEnded()
        }
    }

    private fun closeCurrentResponse() {
        runCatching { activeStream?.close() }
        runCatching { activeResponse?.close() }
        activeStream = null
        activeResponse = null
        currentChunkRemaining = 0L
    }

    companion object {
        // 2 MB mỗi mảnh: vừa vượt qua bộ bóp tốc độ của YouTube, vừa tua siêu nhanh trên TV Box
        private const val CHUNK_SIZE_BYTES = 2L * 1024L * 1024L
    }
}
