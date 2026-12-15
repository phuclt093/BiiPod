package com.biipod.tv.player

import android.app.Activity
import android.view.WindowManager
import androidx.activity.compose.BackHandler
import androidx.annotation.OptIn
import androidx.compose.foundation.background
import androidx.compose.foundation.focusable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.key.*
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.PlaybackException
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.PlayerView
import androidx.tv.material3.Button
import androidx.tv.material3.ButtonDefaults
import androidx.tv.material3.Text
import com.biipod.tv.data.BiiPodRepository
import com.biipod.tv.data.BiiPodSettings
import com.biipod.tv.data.StreamsResponse
import com.biipod.tv.data.VideoItem
import com.biipod.tv.data.formatMs
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.LiveRed
import com.biipod.tv.ui.theme.OkGreen
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private val SPEEDS = listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f)

/**
 * Trình phát BiiPod TV kiểu YouTube TV thống nhất, gọn gàng:
 * - Thanh công cụ nằm chung ngay trong khung HUD đáy cùng thanh tiến trình (không tách thành menu riêng phía trên).
 * - Thông báo "Đang tải đệm…" nằm gọn ở góc trên bên phải để không cản tầm nhìn video.
 * - Điều khiển Remote TV trực quan:
 *     Khi ẩn HUD:
 *       OK / Enter   : Phát / Tạm dừng & hiện HUD
 *       Trái / Phải  : Tua nhanh -10s / +10s
 *       Lên          : Hiện thanh điều khiển & công cụ
 *       Xuống        : Mở hàng Video liên quan
 *       Back         : Thoát trình phát
 *     Khi đang hiện HUD:
 *       Trái / Phải  : Chọn giữa các nút công cụ (Phát/Dừng, Chất lượng, Tốc độ, Chỉ nghe, Xem sau, Thích, Tải lại)
 *       OK           : Kích hoạt nút đang chọn
 *       Xuống        : Chuyển xuống hàng Video liên quan
 *       Lên / Back   : Ẩn HUD (hoặc đóng bảng chọn chất lượng)
 */
@OptIn(UnstableApi::class)
@Composable
fun BiiPodPlayerScreen(
    video: VideoItem,
    onExit: () -> Unit,
    onPick: (VideoItem) -> Unit,
) {
    val ctx = LocalContext.current
    val scope = rememberCoroutineScope()

    var status by remember(video.id) { mutableStateOf("Đang lấy luồng…") }
    var errorText by remember(video.id) { mutableStateOf<String?>(null) }
    var badge by remember(video.id) { mutableStateOf("") }
    var streamData by remember(video.id) { mutableStateOf<StreamsResponse?>(null) }
    var related by remember(video.id) { mutableStateOf<List<VideoItem>>(emptyList()) }
    var candidates by remember(video.id) { mutableStateOf<List<StreamSourceBuilder.BuiltSource>>(emptyList()) }
    var candidateIdx by remember(video.id) { mutableIntStateOf(0) }
    var pendingResumeMs by remember(video.id) { mutableLongStateOf(0L) }

    var activeHeight by remember(video.id) { mutableIntStateOf(720) }
    var forceH264 by remember(video.id) { mutableStateOf(true) }
    var autoPlayNext by remember(video.id) { mutableStateOf(true) }
    var speed by remember(video.id) { mutableFloatStateOf(1.0f) }
    var audioOnly by remember(video.id) { mutableStateOf(false) }
    var retryNonce by remember(video.id) { mutableIntStateOf(0) }

    var showControls by remember { mutableStateOf(true) }
    var showQualityRow by remember { mutableStateOf(false) }
    var showRelated by remember { mutableStateOf(false) }
    var hudTick by remember { mutableIntStateOf(0) }

    var isPlaying by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(true) }
    var ended by remember(video.id) { mutableStateOf(false) }
    var countdown by remember(video.id) { mutableIntStateOf(0) }

    var positionMs by remember(video.id) { mutableLongStateOf(0L) }
    var bufferedMs by remember(video.id) { mutableLongStateOf(0L) }
    var durationMs by remember(video.id) { mutableLongStateOf(video.durationSec * 1000L) }
    var seekFlash by remember { mutableStateOf("") }

    val libState by BiiPodRepository.library(ctx).state.collectAsState()
    val inLater = libState.later.any { it.id == video.id }
    val isLiked = libState.liked.any { it.id == video.id }

    val rootFocus = remember { FocusRequester() }
    val playBtnFocus = remember { FocusRequester() }
    val qualityFocus = remember { FocusRequester() }
    val relatedFocus = remember { FocusRequester() }
    var autoRetriedStall by remember(video.id) { mutableStateOf(false) }

    BackHandler {
        when {
            showQualityRow -> showQualityRow = false
            showRelated -> showRelated = false
            showControls && isPlaying && errorText == null -> showControls = false
            else -> onExit()
        }
    }

    // Giữ màn hình TV luôn sáng khi đang xem video
    DisposableEffect(Unit) {
        val window = (ctx as? Activity)?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose {
            window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        }
    }

    val exo = remember {
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(
                /* minBufferMs = */ 15_000,
                /* maxBufferMs = */ 35_000,
                /* bufferForPlaybackMs = */ 1_500,
                /* bufferForPlaybackAfterRebufferMs = */ 3_000,
            )
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        ExoPlayer.Builder(ctx)
            .setLoadControl(loadControl)
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
    }

    fun playCandidateAt(list: List<StreamSourceBuilder.BuiltSource>, idx: Int, seekToMs: Long, isLive: Boolean) {
        val chosen = list.getOrNull(idx)
        if (chosen == null) {
            errorText = "Không có luồng nào phát được cho video này."
            status = ""
            return
        }
        candidateIdx = idx
        badge = chosen.badge
        status = if (idx > 0) "Chuyển luồng dự phòng (${idx + 1}/${list.size})…" else "Đang tải đệm…"
        errorText = null
        exo.setMediaSource(chosen.mediaSource)
        if (seekToMs > 3_000L && !isLive) {
            exo.seekTo(seekToMs)
        }
        exo.playbackParameters = PlaybackParameters(speed)
        exo.prepare()
        exo.playWhenReady = true
    }

    fun applyMediaSource(data: StreamsResponse, height: Int, h264: Boolean, audioMode: Boolean, seekToMs: Long) {
        val list = StreamSourceBuilder.buildCandidates(ctx, data, height, h264, audioMode)
        candidates = list
        pendingResumeMs = seekToMs
        if (list.isEmpty()) {
            errorText = "Không có luồng nào phát được cho video này (video=${data.video.size}, audio=${data.audio.size}, muxed=${data.muxed.size})."
            status = ""
            return
        }
        playCandidateAt(list, 0, seekToMs, data.isLive)
    }

    DisposableEffect(exo) {
        val listener = object : Player.Listener {
            override fun onIsPlayingChanged(playing: Boolean) {
                isPlaying = playing
                if (playing) status = ""
            }

            override fun onPlaybackStateChanged(state: Int) {
                isBuffering = state == Player.STATE_BUFFERING
                ended = state == Player.STATE_ENDED
                if (state == Player.STATE_READY) {
                    status = ""
                    if (exo.duration > 0L) durationMs = exo.duration
                }
            }

            override fun onPlayerError(error: PlaybackException) {
                val nextIdx = candidateIdx + 1
                if (nextIdx < candidates.size) {
                    val curPos = exo.currentPosition.coerceAtLeast(pendingResumeMs)
                    playCandidateAt(candidates, nextIdx, curPos, streamData?.isLive == true)
                } else {
                    val causeMsg = error.cause?.let { " · ${it.javaClass.simpleName}: ${it.message}" }.orEmpty()
                    errorText = "Lỗi phát (${error.errorCodeName}): ${error.message ?: "Không giải mã được luồng"}$causeMsg"
                    status = ""
                }
            }
        }
        exo.addListener(listener)
        onDispose {
            val pos = exo.currentPosition
            val dur = exo.duration.coerceAtLeast(durationMs)
            exo.removeListener(listener)
            exo.release()
            scope.launch {
                BiiPodRepository.recordWatch(ctx, video, watchedMs = pos, totalMs = dur)
            }
        }
    }

    // Nạp luồng video
    LaunchedEffect(video.id, retryNonce) {
        errorText = null
        status = if (retryNonce > 0) "Đang làm mới nguồn…" else "Đang lấy luồng…"
        ended = false
        countdown = 0
        showRelated = false
        showQualityRow = false

        val cfg = BiiPodSettings.observe(ctx).first()
        activeHeight = cfg.maxHeight
        forceH264 = cfg.forceH264
        autoPlayNext = cfg.autoPlayNext
        speed = cfg.playbackSpeed
        audioOnly = cfg.audioOnlyDefault

        val resumePos = BiiPodRepository.library(ctx).getSavedPositionMs(video.id)
        val data = BiiPodRepository.streams(ctx, video.id, fresh = retryNonce > 0)
        streamData = data

        if (data.error != null) {
            errorText = data.error
            status = ""
            return@LaunchedEffect
        }

        if (data.duration > 0L) durationMs = data.duration * 1000L

        val enriched = video.copy(
            title = video.title.ifBlank { data.title },
            thumbnail = video.thumbnail.ifBlank { data.thumbnail },
            durationSec = if (data.duration > 0L) data.duration else video.durationSec,
            isLive = data.isLive || video.isLive,
        )
        BiiPodRepository.recordWatch(ctx, enriched, watchedMs = resumePos, totalMs = durationMs)

        applyMediaSource(data, activeHeight, forceH264, audioOnly, resumePos)

        related = BiiPodRepository.related(ctx, video.id, data.related)
    }

    // Cập nhật thanh tiến trình mỗi 500ms & lưu tiến độ xem mỗi 5 giây
    LaunchedEffect(video.id) {
        var ticks = 0
        while (true) {
            delay(500)
            positionMs = exo.currentPosition.coerceAtLeast(0L)
            bufferedMs = exo.bufferedPosition.coerceAtLeast(0L)
            if (exo.duration > 0L) durationMs = exo.duration
            ticks++
            if (ticks % 10 == 0 && isPlaying && positionMs > 3_000L) {
                BiiPodRepository.recordWatch(ctx, video, watchedMs = positionMs, totalMs = durationMs)
            }
        }
    }

    // Đếm ngược 8 giây chuyển video kế tiếp khi phát hết
    LaunchedEffect(ended, related, autoPlayNext) {
        val next = related.firstOrNull()
        if (!ended || !autoPlayNext || next == null) {
            countdown = 0
            return@LaunchedEffect
        }
        countdown = 8
        while (countdown > 0) {
            delay(1000)
            countdown -= 1
        }
        onPick(next)
    }

    // Watchdog chống treo "Đang tải đệm…" (9 giây)
    LaunchedEffect(isBuffering, candidateIdx, video.id, errorText) {
        if (!isBuffering || errorText != null || candidates.isEmpty()) return@LaunchedEffect
        val startPos = exo.currentPosition
        delay(9_000)
        if (isBuffering && errorText == null && kotlin.math.abs(exo.currentPosition - startPos) < 500L) {
            val nextIdx = candidateIdx + 1
            if (nextIdx < candidates.size) {
                val curPos = exo.currentPosition.coerceAtLeast(pendingResumeMs)
                playCandidateAt(candidates, nextIdx, curPos, streamData?.isLive == true)
            } else if (!autoRetriedStall) {
                autoRetriedStall = true
                retryNonce++
            }
        }
    }

    // Tự ẩn HUD sau 4.5 giây không thao tác khi đang phát (reset mỗi lần bấm nút trên remote)
    LaunchedEffect(showControls, isPlaying, showRelated, showQualityRow, hudTick) {
        if (showControls && isPlaying && !showRelated && !showQualityRow) {
            delay(4500)
            showControls = false
        }
    }

    // Xóa flash +10s / -10s sau 900ms
    LaunchedEffect(seekFlash) {
        if (seekFlash.isNotEmpty()) {
            delay(900)
            seekFlash = ""
        }
    }

    // Quản lý focus remote gọn gàng theo chế độ hiển thị
    LaunchedEffect(showControls, showQualityRow, showRelated, related.size) {
        when {
            showRelated && related.isNotEmpty() -> {
                delay(60)
                runCatching { relatedFocus.requestFocus() }
            }
            showControls && showQualityRow -> {
                delay(50)
                runCatching { qualityFocus.requestFocus() }
            }
            showControls -> {
                delay(50)
                runCatching { playBtnFocus.requestFocus() }
            }
            else -> {
                runCatching { rootFocus.requestFocus() }
            }
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocus)
            .focusable()
            .onPreviewKeyEvent { event ->
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                hudTick++

                // Đang đếm ngược: OK chuyển ngay, phím khác hủy
                if (countdown > 0) {
                    val next = related.firstOrNull()
                    countdown = 0
                    ended = false
                    if ((event.key == Key.DirectionCenter || event.key == Key.Enter) && next != null) {
                        onPick(next)
                    }
                    return@onPreviewKeyEvent true
                }

                // Phím Media chuyên dụng luôn hoạt động bất kể trạng thái HUD
                when (event.key) {
                    Key.MediaPlayPause -> {
                        if (exo.isPlaying) exo.pause() else exo.play()
                        showControls = true
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaPlay -> { exo.play(); showControls = true; return@onPreviewKeyEvent true }
                    Key.MediaPause -> { exo.pause(); showControls = true; return@onPreviewKeyEvent true }
                    Key.MediaFastForward -> { exo.seekForward(); seekFlash = "+10s ▶▶"; return@onPreviewKeyEvent true }
                    Key.MediaRewind -> { exo.seekBack(); seekFlash = "◀◀ -10s"; return@onPreviewKeyEvent true }
                    else -> {}
                }

                if (event.key == Key.Back) {
                    when {
                        showQualityRow -> showQualityRow = false
                        showRelated -> showRelated = false
                        showControls && isPlaying && errorText == null -> showControls = false
                        else -> onExit()
                    }
                    return@onPreviewKeyEvent true
                }

                // Đang mở hàng Video liên quan
                if (showRelated) {
                    if (event.key == Key.DirectionUp) {
                        showRelated = false
                        showControls = true
                        return@onPreviewKeyEvent true
                    }
                    return@onPreviewKeyEvent false
                }

                // Đang hiện HUD thống nhất (thanh công cụ + tiến trình)
                if (showControls) {
                    when (event.key) {
                        Key.DirectionDown -> {
                            if (showQualityRow) {
                                showQualityRow = false
                            } else if (related.isNotEmpty()) {
                                showRelated = true
                            }
                            return@onPreviewKeyEvent true
                        }
                        Key.DirectionUp -> {
                            if (showQualityRow) {
                                showQualityRow = false
                            } else if (isPlaying) {
                                showControls = false
                            }
                            return@onPreviewKeyEvent true
                        }
                        else -> return@onPreviewKeyEvent false // Để D-Pad Trái/Phải/OK chọn các nút trên thanh công cụ!
                    }
                }

                // HUD đang ẩn: thao tác nhanh kiểu YouTube TV
                when (event.key) {
                    Key.DirectionCenter, Key.Enter, Key.Spacebar -> {
                        if (errorText != null) {
                            retryNonce++
                        } else {
                            if (exo.isPlaying) exo.pause() else exo.play()
                            showControls = true
                        }
                        true
                    }
                    Key.DirectionUp -> {
                        showControls = true
                        true
                    }
                    Key.DirectionDown -> {
                        if (related.isNotEmpty()) {
                            showRelated = true
                        } else {
                            showControls = true
                        }
                        true
                    }
                    Key.DirectionRight -> {
                        exo.seekForward()
                        seekFlash = "+10s ▶▶"
                        true
                    }
                    Key.DirectionLeft -> {
                        exo.seekBack()
                        seekFlash = "◀◀ -10s"
                        true
                    }
                    else -> false
                }
            }
    ) {
        // 1. Khung hình ExoPlayer (hoặc nền Chỉ nghe nhạc)
        if (!audioOnly) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { c ->
                    PlayerView(c).apply {
                        player = exo
                        useController = false
                        setShutterBackgroundColor(android.graphics.Color.BLACK)
                    }
                }
            )
        } else {
            Box(
                Modifier
                    .fillMaxSize()
                    .background(Bg),
                contentAlignment = Alignment.Center,
            ) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("♫", fontSize = 56.sp, color = Accent)
                    Spacer(Modifier.height(14.dp))
                    Text("Chế độ Chỉ nghe nhạc", color = TextMain, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                    Spacer(Modifier.height(6.dp))
                    Text(
                        video.title.ifBlank { streamData?.title.orEmpty() },
                        color = TextSub,
                        fontSize = 16.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 64.dp),
                    )
                }
            }
        }

        // 2. Góc trên bên phải: Thông báo nhỏ gọn "Đang tải đệm…" / "+10s" — KHÔNG che giữa khung hình!
        val cornerStatus = when {
            seekFlash.isNotEmpty() -> seekFlash
            (status.isNotEmpty() || isBuffering) && errorText == null && countdown == 0 ->
                status.ifEmpty { "Đang tải đệm…" }
            else -> ""
        }
        if (cornerStatus.isNotEmpty()) {
            Text(
                text = cornerStatus,
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 26.dp, end = 48.dp)
                    .background(
                        if (seekFlash.isNotEmpty()) Accent else Color(0xBF0D0E14),
                        RoundedCornerShape(999.dp),
                    )
                    .padding(horizontal = 14.dp, vertical = 7.dp),
            )
        }

        // 3. Hiển thị lỗi + Thử lại 1 bấm OK
        errorText?.let { msg ->
            Column(
                Modifier
                    .align(Alignment.Center)
                    .padding(48.dp)
                    .background(Color(0xE613151F), RoundedCornerShape(16.dp))
                    .padding(28.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Không phát được video", color = Accent, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(10.dp))
                Text(msg, color = TextMain, fontSize = 15.sp)
                Spacer(Modifier.height(14.dp))
                Text("Bấm OK để thử lại nguồn mới · Bấm Back để quay lại", color = TextSub, fontSize = 13.sp)
            }
        }

        // 4. Hộp đếm ngược chuyển video kế tiếp
        if (countdown > 0) {
            Column(
                Modifier
                    .align(Alignment.Center)
                    .background(Color(0xEE13151F), RoundedCornerShape(16.dp))
                    .padding(32.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Video kế tiếp sau ${countdown}s", color = Accent, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(10.dp))
                Text(
                    related.firstOrNull()?.title.orEmpty(),
                    color = TextMain,
                    fontSize = 16.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(14.dp))
                Text("Bấm OK để xem ngay · Bấm phím khác để ở lại", color = TextSub, fontSize = 13.sp)
            }
        }

        // 5. Hàng Video liên quan trượt từ đáy (Bấm phím Xuống)
        if (showRelated) {
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .background(Color(0xF20D0E14))
                    .padding(top = 18.dp, bottom = 24.dp),
            ) {
                Text(
                    "Video liên quan  ·  Trái/Phải chọn · OK xem · Lên về thanh điều khiển",
                    color = TextMain,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 48.dp, end = 48.dp, bottom = 10.dp),
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 48.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    itemsIndexed(related, key = { _, v -> v.id }) { idx, v ->
                        VideoCard(
                            item = v,
                            focusRequester = if (idx == 0) relatedFocus else null,
                            onClick = {
                                showRelated = false
                                onPick(v)
                            },
                            width = 224,
                        )
                    }
                }
            }
        }

        // 6. KHỐI ĐIỀU KHIỂN THỐNG NHẤT KIỂU YOUTUBE TV (Tiêu đề + Thanh tiến trình + Thanh công cụ gọn chung 1 khung đáy)
        if (showControls && !showRelated) {
            val isLive = video.isLive || streamData?.isLive == true
            val progress = if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
            val bufProgress = if (durationMs > 0L) (bufferedMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
            val heights = streamData?.availableHeights(forceH264).orEmpty().ifEmpty { listOf(360, 480, 720, 1080) }

            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC0D0E14), Color(0xF20D0E14)))
                    )
                    .padding(start = 48.dp, end = 48.dp, top = 36.dp, bottom = 24.dp),
            ) {
                // Dòng tiêu đề + kênh + huy hiệu nguồn phát
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(end = 16.dp)) {
                        Text(
                            text = video.title.ifBlank { streamData?.title.orEmpty() },
                            color = TextMain,
                            fontSize = 19.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val channel = video.author.name.ifBlank { streamData?.uploader.orEmpty() }
                        if (channel.isNotBlank()) {
                            Text(channel, color = TextSub, fontSize = 13.sp, modifier = Modifier.padding(top = 2.dp))
                        }
                    }
                    if (badge.isNotEmpty()) {
                        Text(
                            text = badge,
                            color = TextSub,
                            fontSize = 12.sp,
                            modifier = Modifier
                                .background(Color(0x991A1D29), RoundedCornerShape(999.dp))
                                .padding(horizontal = 12.dp, vertical = 5.dp),
                        )
                    }
                }

                Spacer(Modifier.height(12.dp))

                // Thanh tiến trình + thời gian
                Box(
                    Modifier
                        .fillMaxWidth()
                        .height(6.dp)
                        .clip(RoundedCornerShape(999.dp))
                        .background(Color(0x44FFFFFF))
                ) {
                    if (!isLive) {
                        Box(Modifier.fillMaxHeight().fillMaxWidth(bufProgress).background(Color(0x66FFFFFF)))
                        Box(Modifier.fillMaxHeight().fillMaxWidth(progress).background(Accent))
                    } else {
                        Box(Modifier.fillMaxSize().background(LiveRed))
                    }
                }

                Spacer(Modifier.height(6.dp))

                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        if (isLive) "● TRỰC TIẾP" else "${formatMs(positionMs)} / ${formatMs(durationMs)}",
                        color = TextMain,
                        fontSize = 13.sp,
                        fontWeight = FontWeight.Medium,
                    )
                    Text(
                        if (related.isNotEmpty()) "▼ Video liên quan · ▲ Ẩn thanh điều khiển" else "▲ Ẩn thanh điều khiển · Back thoát",
                        color = TextSub,
                        fontSize = 12.sp,
                    )
                }

                // Dãy chọn chất lượng mở ngay tại chỗ khi bấm nút Chất lượng
                if (showQualityRow && !isLive) {
                    Spacer(Modifier.height(10.dp))
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        item {
                            Text("Chất lượng:", color = TextSub, fontSize = 13.sp, modifier = Modifier.padding(end = 4.dp))
                        }
                        itemsIndexed(heights) { idx, h ->
                            HudPill(
                                label = if (h == 2160) "4K" else "${h}p",
                                active = h == activeHeight && !audioOnly,
                                modifier = if (idx == 0) Modifier.focusRequester(qualityFocus) else Modifier,
                                onClick = {
                                    activeHeight = h
                                    audioOnly = false
                                    showQualityRow = false
                                    val curPos = exo.currentPosition
                                    scope.launch { BiiPodSettings.setMaxHeight(ctx, h) }
                                    streamData?.let { applyMediaSource(it, h, forceH264, false, curPos) }
                                },
                            )
                        }
                    }
                }

                Spacer(Modifier.height(12.dp))

                // Hàng công cụ gọn ngay dưới thanh tiến trình (giống YouTube TV)
                LazyRow(
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    item {
                        HudPill(
                            label = if (isPlaying) "❚❚ Tạm dừng" else "▶ Phát",
                            active = !isPlaying,
                            modifier = Modifier.focusRequester(playBtnFocus),
                            onClick = {
                                if (exo.isPlaying) exo.pause() else exo.play()
                            },
                        )
                    }
                    if (!isLive) {
                        item {
                            HudPill(
                                label = "◀ -10s",
                                active = false,
                                onClick = { exo.seekBack(); seekFlash = "◀◀ -10s" },
                            )
                        }
                        item {
                            HudPill(
                                label = "+10s ▶",
                                active = false,
                                onClick = { exo.seekForward(); seekFlash = "+10s ▶▶" },
                            )
                        }
                        item {
                            HudPill(
                                label = "⚙ ${if (activeHeight == 2160) "4K" else "${activeHeight}p"}",
                                active = showQualityRow,
                                onClick = { showQualityRow = !showQualityRow },
                            )
                        }
                        item {
                            val nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.size]
                            HudPill(
                                label = "${speed}x",
                                active = speed != 1.0f,
                                onClick = {
                                    speed = nextSpeed
                                    exo.playbackParameters = PlaybackParameters(nextSpeed)
                                    scope.launch { BiiPodSettings.setPlaybackSpeed(ctx, nextSpeed) }
                                },
                            )
                        }
                        item {
                            HudPill(
                                label = if (audioOnly) "♫ Chỉ nghe: BẬT" else "♫ Chỉ nghe",
                                active = audioOnly,
                                onClick = {
                                    val nextAudio = !audioOnly
                                    audioOnly = nextAudio
                                    val curPos = exo.currentPosition
                                    streamData?.let { applyMediaSource(it, activeHeight, forceH264, nextAudio, curPos) }
                                },
                            )
                        }
                    }
                    item {
                        HudPill(
                            label = if (inLater) "✓ Xem sau" else "+ Xem sau",
                            active = inLater,
                            onClick = { scope.launch { BiiPodRepository.toggleLater(ctx, video) } },
                        )
                    }
                    item {
                        HudPill(
                            label = if (isLiked) "♥ Đã thích" else "♡ Thích",
                            active = isLiked,
                            onClick = { scope.launch { BiiPodRepository.toggleLiked(ctx, video) } },
                        )
                    }
                    item {
                        HudPill(
                            label = "↻ Tải lại",
                            active = false,
                            onClick = { retryNonce++ },
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun HudPill(
    label: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Button(
        onClick = onClick,
        modifier = modifier,
        colors = ButtonDefaults.colors(
            containerColor = if (active) Accent else Surface,
            contentColor = Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black,
        ),
    ) {
        Text(label, fontSize = 13.sp, fontWeight = FontWeight.Medium)
    }
}
