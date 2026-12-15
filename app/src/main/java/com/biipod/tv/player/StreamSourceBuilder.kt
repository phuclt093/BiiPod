package com.biipod.tv.player

import android.content.Context
import androidx.annotation.OptIn
import androidx.media3.common.MediaItem
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DefaultDataSource
import androidx.media3.datasource.okhttp.OkHttpDataSource
import androidx.media3.exoplayer.dash.DashMediaSource
import androidx.media3.exoplayer.hls.HlsMediaSource
import androidx.media3.exoplayer.source.MediaSource
import androidx.media3.exoplayer.source.MergingMediaSource
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.StreamsResponse

@OptIn(UnstableApi::class)
object StreamSourceBuilder {

    data class BuiltSource(
        val mediaSource: MediaSource,
        val badge: String,
    )

    /**
     * Dựng danh sách nguồn phát kèm dự phòng tự động:
     * - Progressive (Video + Audio ghép / Muxed) đi qua YoutubeChunkedDataSource (chia mảnh 2 MB &range=
     *   + HTTP/1.1) để tránh YouTube bóp tốc độ và hết kẹt "Đang tải đệm…" trên TV Box!
     * - HLS / DASH đi qua OkHttpDataSource chuẩn.
     */
    fun buildCandidates(
        ctx: Context,
        data: StreamsResponse,
        maxHeight: Int,
        forceH264: Boolean,
        audioOnly: Boolean = false,
    ): List<BuiltSource> {
        val customHeaders = buildMap {
            if (!data.referer.isNullOrBlank()) {
                put("Referer", data.referer)
                put("Origin", data.referer.trimEnd('/').substringBefore("/vi"))
                put("User-Agent", "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/128.0.0.0 Safari/537.36")
            }
        }
        val progressiveFactory = if (customHeaders.isNotEmpty()) {
            DefaultDataSource.Factory(
                ctx,
                OkHttpDataSource.Factory(BiiPodRepository.sharedHttp)
                    .setDefaultRequestProperties(customHeaders),
            )
        } else {
            DefaultDataSource.Factory(ctx, YoutubeChunkedDataSource.Factory())
        }
        val hlsDashFactory = DefaultDataSource.Factory(
            ctx,
            OkHttpDataSource.Factory(BiiPodRepository.sharedHttp).apply {
                if (customHeaders.isNotEmpty()) setDefaultRequestProperties(customHeaders)
            },
        )
        val out = mutableListOf<BuiltSource>()

        if (audioOnly && !data.isLive) {
            data.pickAudio(forceH264)?.let { a ->
                val src = ProgressiveMediaSource.Factory(progressiveFactory).createMediaSource(MediaItem.fromUri(a.url))
                out.add(BuiltSource(src, "${data.source} · Chỉ nghe nhạc"))
            }
            if (out.isNotEmpty()) return out
        }

        if (data.isLive && !data.hls.isNullOrBlank()) {
            out.add(
                BuiltSource(
                    HlsMediaSource.Factory(hlsDashFactory).createMediaSource(MediaItem.fromUri(data.hls)),
                    "${data.source} · TRỰC TIẾP HLS",
                )
            )
            return out
        }

        // 1. Luồng ghép Video + Audio theo mức chất lượng đã chọn (chunked 2 MB chống kẹt đệm cho YouTube, Referer chuẩn cho Bilibili)
        val v = data.pickVideo(maxHeight, forceH264)
        val a = data.pickAudio(forceH264)
        if (v != null && a != null) {
            val videoSource = ProgressiveMediaSource.Factory(progressiveFactory).createMediaSource(MediaItem.fromUri(v.url))
            val audioSource = ProgressiveMediaSource.Factory(progressiveFactory).createMediaSource(MediaItem.fromUri(a.url))
            val codecTag = if (v.isH264) "H.264" else "VP9/AV1"
            val qLabel = v.label.ifBlank { "${v.height ?: maxHeight}p" }
            out.add(BuiltSource(MergingMediaSource(videoSource, audioSource), "${data.source} · $qLabel · $codecTag"))
        }

        // 2. Dự phòng HLS nếu có
        if (!data.hls.isNullOrBlank()) {
            out.add(
                BuiltSource(
                    HlsMediaSource.Factory(hlsDashFactory).createMediaSource(MediaItem.fromUri(data.hls)),
                    "${data.source} · HLS",
                )
            )
        }

        // 3. Dự phòng luồng gộp Muxed (cực ổn định trên mọi TV Box)
        data.pickMuxed(maxHeight)?.let { m ->
            val qLabel = m.label.ifBlank { "${m.height ?: 360}p" }
            out.add(
                BuiltSource(
                    ProgressiveMediaSource.Factory(progressiveFactory).createMediaSource(MediaItem.fromUri(m.url)),
                    "${data.source} · $qLabel gộp",
                )
            )
        }

        // 4. Dự phòng DASH
        if (!data.dash.isNullOrBlank()) {
            out.add(
                BuiltSource(
                    DashMediaSource.Factory(hlsDashFactory).createMediaSource(MediaItem.fromUri(data.dash)),
                    "${data.source} · DASH",
                )
            )
        }

        return out
    }
}
