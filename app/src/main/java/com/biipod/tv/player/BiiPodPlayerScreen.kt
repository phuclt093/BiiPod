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
import androidx.compose.foundation.shape.CircleShape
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
import com.biipod.tv.data.SubChannel
import com.biipod.tv.data.VideoItem
import com.biipod.tv.data.formatMs
import com.biipod.tv.ui.components.VideoCard
import com.biipod.tv.ui.theme.Accent
import com.biipod.tv.ui.theme.Bg
import com.biipod.tv.ui.theme.LiveRed
import com.biipod.tv.ui.theme.Surface
import com.biipod.tv.ui.theme.TextMain
import com.biipod.tv.ui.theme.TextSub
import kotlinx.coroutines.async
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

private val SPEEDS = listOf(0.75f, 1.0f, 1.25f, 1.5f, 2.0f)

private enum class HudSubPanel { NONE, SETTINGS, PLAYLIST }

/**
 * Trình phát BiiPod TV siêu gọn kiểu YouTube TV:
 * - Chỉ 5 nút tinh gọn ngay dưới thanh tiến trình: [❚❚] [⚙ 720p] [♡] [＋ List] [▼ Tiếp theo]
 * - Tùy chỉnh (Chất lượng / Tốc độ / Chỉ nghe / Tải lại) và Danh sách phát mở gọn ngay tại chỗ.
 * - Thông báo "Đang tải đệm…" & "+10s/-10s" đặt ở góc trên bên phải cho thoáng tầm nhìn.
 */
@OptIn(UnstableApi::class)
@Composable
fun BiiPodPlayerScreen(
    video: VideoItem,
    playlistQueue: List<VideoItem> = emptyList(),
    compact: Boolean,
    onMinimize: () -> Unit,
    onExpand: () -> Unit,
    onExit: () -> Unit,
    onPick: (VideoItem, List<VideoItem>) -> Unit,
    onOpenChannel: (String, String) -> Unit = { _, _ -> },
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

    var zoom by remember(video.id) { mutableStateOf(false) }
    var lastSeekAt by remember { mutableLongStateOf(0L) }
    var showControls by remember { mutableStateOf(true) }
    var subPanel by remember { mutableStateOf(HudSubPanel.NONE) }
    var showRelated by remember { mutableStateOf(false) }
    var hudTick by remember { mutableIntStateOf(0) }
    var cornerNotice by remember { mutableStateOf("") }

    // Thanh tiến trình khi tua nhanh/lùi lúc ẩn HUD để người xem thấy rõ đang tua tới mốc nào
    var showSeekBar by remember { mutableStateOf(false) }
    var seekDeltaSec by remember { mutableIntStateOf(0) }
    var seekTick by remember { mutableIntStateOf(0) }

    var isPlaying by remember { mutableStateOf(false) }
    var isBuffering by remember { mutableStateOf(true) }
    var ended by remember(video.id) { mutableStateOf(false) }
    var countdown by remember(video.id) { mutableIntStateOf(0) }

    var positionMs by remember(video.id) { mutableLongStateOf(0L) }
    var bufferedMs by remember(video.id) { mutableLongStateOf(0L) }
    var durationMs by remember(video.id) { mutableLongStateOf(video.durationSec * 1000L) }

    val libState by BiiPodRepository.library(ctx).state.collectAsState()
    val inLater = libState.later.any { it.id == video.id }
    val isLiked = libState.liked.any { it.id == video.id }

    // Danh sách tiếp theo: ưu tiên hàng đợi Playlist nếu đang phát theo Playlist, sau đó mới tới Video liên quan
    val upNextList = remember(playlistQueue, related, video.id) {
        if (playlistQueue.size > 1) {
            val idx = playlistQueue.indexOfFirst { it.id == video.id }
            val after = if (idx >= 0) playlistQueue.drop(idx + 1) else playlistQueue.filterNot { it.id == video.id }
            (after + related).distinctBy { it.id }
        } else {
            related
        }
    }

    val rootFocus = remember { FocusRequester() }
    val playBtnFocus = remember { FocusRequester() }
    val subPanelFocus = remember { FocusRequester() }
    val relatedFocus = remember { FocusRequester() }
    var autoRetriedStall by remember(video.id) { mutableStateOf(false) }

    BackHandler(enabled = !compact) {
        when {
            subPanel != HudSubPanel.NONE -> subPanel = HudSubPanel.NONE
            showRelated -> showRelated = false
            showControls && isPlaying && errorText == null -> showControls = false
            else -> onExit()
        }
    }

    DisposableEffect(Unit) {
        val window = (ctx as? Activity)?.window
        window?.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        onDispose { window?.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) }
    }

    val exo = remember {
        val loadControl = DefaultLoadControl.Builder()
            .setBufferDurationsMs(15_000, 35_000, 750, 3_000)
            .setPrioritizeTimeOverSizeThresholds(true)
            .build()

        ExoPlayer.Builder(ctx)
            .setLoadControl(loadControl)
            .setSeekBackIncrementMs(10_000)
            .setSeekForwardIncrementMs(10_000)
            .build()
    }

    fun performSeek(deltaMs: Long) {
        if (video.isLive || streamData?.isLive == true) return
        val maxPos = if (durationMs > 0L) durationMs else Long.MAX_VALUE
        val target = (exo.currentPosition + deltaMs).coerceIn(0L, maxPos)
        exo.seekTo(target)
        positionMs = target
        val stepSec = (deltaMs / 1000L).toInt()
        seekDeltaSec = if (seekDeltaSec == 0 || (seekDeltaSec > 0) == (stepSec > 0)) {
            seekDeltaSec + stepSec
        } else {
            stepSec
        }
        showSeekBar = true
        seekTick++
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
        status = if (idx > 0) "Luồng dự phòng (${idx + 1}/${list.size})…" else "Đang tải đệm…"
        errorText = null
        exo.setMediaSource(chosen.mediaSource)
        if (seekToMs > 3_000L && !isLive) exo.seekTo(seekToMs)
        exo.playbackParameters = PlaybackParameters(speed)
        exo.prepare()
        exo.playWhenReady = true
    }

    fun applyMediaSource(data: StreamsResponse, height: Int, h264: Boolean, audioMode: Boolean, seekToMs: Long) {
        val list = StreamSourceBuilder.buildCandidates(ctx, data, height, h264, audioMode)
        candidates = list
        pendingResumeMs = seekToMs
        if (list.isEmpty()) {
            errorText = "Không có luồng nào phát được cho video này."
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
                    val causeMsg = error.cause?.let { " · ${it.javaClass.simpleName}" }.orEmpty()
                    errorText = "Lỗi phát (${error.errorCodeName})$causeMsg"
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
            scope.launch { BiiPodRepository.recordWatch(ctx, video, watchedMs = pos, totalMs = dur) }
        }
    }

    LaunchedEffect(video.id, retryNonce) {
        errorText = null
        status = if (retryNonce > 0) "Đang làm mới nguồn…" else "Đang lấy luồng…"
        ended = false
        countdown = 0
        showRelated = false
        subPanel = HudSubPanel.NONE

        val source = async { BiiPodRepository.streams(ctx, video.id, fresh = retryNonce > 0) }
        val cfg = BiiPodSettings.observe(ctx).first()
        activeHeight = cfg.maxHeight
        forceH264 = cfg.forceH264
        autoPlayNext = cfg.autoPlayNext
        speed = cfg.playbackSpeed
        audioOnly = cfg.audioOnlyDefault

        val resumePos = BiiPodRepository.library(ctx).getSavedPositionMs(video.id)
        val data = source.await()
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
        applyMediaSource(data, activeHeight, forceH264, audioOnly, resumePos)
        BiiPodRepository.recordWatch(ctx, enriched, watchedMs = resumePos, totalMs = durationMs)
        related = BiiPodRepository.related(ctx, video.id, data.related)
    }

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

    // Resolve only the next item near the end. The repository caches URLs, not media.
    val nextItem = upNextList.firstOrNull()
    val nearEnd = durationMs - positionMs in 1L..20_000L && positionMs > 5_000L
    var warmedId by remember(video.id) { mutableStateOf<String?>(null) }
    LaunchedEffect(video.id, nextItem?.id, autoPlayNext, nearEnd, isPlaying) {
        val next = nextItem ?: return@LaunchedEffect
        if (!autoPlayNext || !isPlaying || !nearEnd || next.isLive || video.isLive ||
            streamData?.isLive == true || warmedId == next.id) return@LaunchedEffect
        val network = ctx.getSystemService(android.content.Context.CONNECTIVITY_SERVICE) as android.net.ConnectivityManager
        if (network.isActiveNetworkMetered || BiiPodSettings.observe(ctx).first().serverUrl.isNotBlank()) return@LaunchedEffect
        warmedId = next.id
        try {
            BiiPodRepository.streams(ctx, next.id)
        } catch (e: kotlinx.coroutines.CancellationException) {
            throw e
        } catch (_: Exception) {
            // Playback will request the source normally if warming failed.
        }
    }

    LaunchedEffect(ended, upNextList, autoPlayNext) {
        val next = upNextList.firstOrNull()
        if (!ended || !autoPlayNext || next == null) {
            countdown = 0
            return@LaunchedEffect
        }
        countdown = 8
        while (countdown > 0) {
            delay(1000)
            countdown -= 1
        }
        onPick(next, playlistQueue)
    }

    // Watchdog chống treo buffering (9 giây)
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

    LaunchedEffect(showControls, isPlaying, showRelated, subPanel, hudTick) {
        if (showControls && isPlaying && !showRelated && subPanel == HudSubPanel.NONE) {
            delay(4500)
            showControls = false
        }
    }

    LaunchedEffect(cornerNotice) {
        if (cornerNotice.isNotEmpty()) {
            delay(1400)
            cornerNotice = ""
        }
    }

    LaunchedEffect(seekTick) {
        if (seekTick > 0) {
            delay(2600)
            showSeekBar = false
            seekDeltaSec = 0
        }
    }

    LaunchedEffect(compact, showControls, subPanel, showRelated, upNextList.size) {
        if (compact) return@LaunchedEffect
        when {
            showRelated && upNextList.isNotEmpty() -> {
                delay(60)
                runCatching { relatedFocus.requestFocus() }
            }
            showControls && subPanel != HudSubPanel.NONE -> {
                delay(50)
                runCatching { subPanelFocus.requestFocus() }
            }
            showControls -> {
                delay(50)
                runCatching { playBtnFocus.requestFocus() }
            }
            else -> runCatching { rootFocus.requestFocus() }
        }
    }

    Box(
        Modifier
            .fillMaxSize()
            .background(Color.Black)
            .focusRequester(rootFocus)
            .focusable(enabled = !compact)
            .onPreviewKeyEvent { event ->
                if (compact) return@onPreviewKeyEvent false
                if (event.type != KeyEventType.KeyDown) return@onPreviewKeyEvent false
                hudTick++

                val repeat = event.nativeKeyEvent.repeatCount
                fun remoteSeek(direction: Int): Boolean {
                    val now = android.os.SystemClock.elapsedRealtime()
                    if (repeat > 0 && now - lastSeekAt < 220L) return true
                    lastSeekAt = now
                    performSeek(direction * if (repeat >= 12) 30_000L else 10_000L)
                    return true
                }

                if (countdown > 0) {
                    val next = upNextList.firstOrNull()
                    countdown = 0
                    ended = false
                    if ((event.key == Key.DirectionCenter || event.key == Key.Enter) && next != null) {
                        onPick(next, playlistQueue)
                    }
                    return@onPreviewKeyEvent true
                }

                when (event.key) {
                    Key.MediaPlayPause -> {
                        if (exo.isPlaying) exo.pause() else exo.play()
                        showControls = true
                        return@onPreviewKeyEvent true
                    }
                    Key.MediaPlay -> { exo.play(); showControls = true; return@onPreviewKeyEvent true }
                    Key.MediaPause -> { exo.pause(); showControls = true; return@onPreviewKeyEvent true }
                    Key.MediaFastForward -> return@onPreviewKeyEvent remoteSeek(1)
                    Key.MediaRewind -> return@onPreviewKeyEvent remoteSeek(-1)
                    else -> {}
                }

                if (event.key == Key.Back) {
                    when {
                        subPanel != HudSubPanel.NONE -> subPanel = HudSubPanel.NONE
                        showRelated -> showRelated = false
                        showControls && isPlaying && errorText == null -> showControls = false
                        else -> onExit()
                    }
                    return@onPreviewKeyEvent true
                }

                if (showRelated) {
                    if (event.key == Key.DirectionUp) {
                        showRelated = false
                        showControls = true
                        return@onPreviewKeyEvent true
                    }
                    return@onPreviewKeyEvent false
                }

                if (showControls) {
                    when (event.key) {
                        Key.DirectionDown -> {
                            if (subPanel != HudSubPanel.NONE) subPanel = HudSubPanel.NONE
                            else if (upNextList.isNotEmpty()) showRelated = true
                            return@onPreviewKeyEvent true
                        }
                        Key.DirectionUp -> {
                            if (subPanel != HudSubPanel.NONE) subPanel = HudSubPanel.NONE
                            else if (isPlaying) showControls = false
                            return@onPreviewKeyEvent true
                        }
                        else -> return@onPreviewKeyEvent false
                    }
                }

                // HUD ẩn: thao tác nhanh kiểu YouTube TV
                when (event.key) {
                    Key.DirectionCenter, Key.Enter, Key.Spacebar -> {
                        if (errorText != null) retryNonce++
                        else {
                            if (exo.isPlaying) exo.pause() else exo.play()
                            showControls = true
                        }
                        true
                    }
                    Key.DirectionUp -> { showControls = true; true }
                    Key.DirectionDown -> {
                        if (upNextList.isNotEmpty()) showRelated = true else showControls = true
                        true
                    }
                    Key.DirectionRight -> remoteSeek(1)
                    Key.DirectionLeft -> remoteSeek(-1)
                    else -> false
                }
            }
    ) {
        if (!audioOnly) {
            AndroidView(
                modifier = Modifier.fillMaxSize(),
                factory = { c ->
                    PlayerView(c).apply {
                        player = exo
                        useController = false
                        isFocusable = false
                        descendantFocusability = android.view.ViewGroup.FOCUS_BLOCK_DESCENDANTS
                        setShutterBackgroundColor(android.graphics.Color.BLACK)
                    }
                },
                update = { view ->
                    view.resizeMode = if (zoom) androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                        else androidx.media3.ui.AspectRatioFrameLayout.RESIZE_MODE_FIT
                }
            )
        } else {
            Box(Modifier.fillMaxSize().background(Bg), Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("♫", fontSize = 54.sp, color = Accent)
                    Spacer(Modifier.height(12.dp))
                    Text("Chế độ Chỉ nghe nhạc", color = TextMain, fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text(
                        video.title.ifBlank { streamData?.title.orEmpty() },
                        color = TextSub,
                        fontSize = 15.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(horizontal = 64.dp, vertical = 6.dp),
                    )
                }
            }
        }

        if (compact) {
            Column(
                Modifier.align(Alignment.BottomCenter).fillMaxWidth()
                    .background(Color(0xC9090B11)).padding(6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                if (errorText != null || isBuffering) {
                    Text(if (errorText != null) "Mở rộng để thử lại" else "Đang tải…", color = Color.White, fontSize = 12.sp)
                }
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    CompactPill("Mở", false, onExpand)
                    CompactPill(if (isPlaying) "Ⅱ" else "▶", false, {
                        if (exo.playWhenReady) exo.pause() else exo.play()
                    })
                    CompactPill("Đóng", false, onExit)
                }
            }
            return@Box
        }

        // Góc trên phải: Thông báo nhỏ gọn (Đang tải đệm… / +10s / Đã lưu Playlist) — không che video!
        val topRightMsg = when {
            cornerNotice.isNotEmpty() -> cornerNotice
            (status.isNotEmpty() || isBuffering) && errorText == null && countdown == 0 ->
                status.ifEmpty { "Đang tải đệm…" }
            else -> ""
        }
        if (topRightMsg.isNotEmpty()) {
            Text(
                text = topRightMsg,
                color = Color.White,
                fontSize = 13.sp,
                fontWeight = FontWeight.Medium,
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = 26.dp, end = 48.dp)
                    .background(
                        if (cornerNotice.isNotEmpty()) Accent else Color(0xBF0D0E14),
                        RoundedCornerShape(999.dp),
                    )
                    .padding(horizontal = 14.dp, vertical = 7.dp),
            )
        }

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
                Text("Bấm OK để thử lại · Bấm Back quay lại", color = TextSub, fontSize = 13.sp)
            }
        }

        if (countdown > 0) {
            Column(
                Modifier
                    .align(Alignment.Center)
                    .background(Color(0xEE13151F), RoundedCornerShape(16.dp))
                    .padding(30.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text("Tiếp theo sau ${countdown}s", color = Accent, fontSize = 22.sp, fontWeight = FontWeight.Bold)
                Spacer(Modifier.height(8.dp))
                Text(
                    upNextList.firstOrNull()?.title.orEmpty(),
                    color = TextMain,
                    fontSize = 16.sp,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Spacer(Modifier.height(12.dp))
                Text("OK xem ngay · Phím bất kỳ để ở lại", color = TextSub, fontSize = 13.sp)
            }
        }

        // Hàng Video liên quan / Hàng đợi Playlist
        if (showRelated) {
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .background(Color(0xF20D0E14))
                    .padding(top = 18.dp, bottom = 24.dp),
            ) {
                Text(
                    if (playlistQueue.size > 1) "Tiếp theo trong danh sách phát" else "Video liên quan",
                    color = TextMain,
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    modifier = Modifier.padding(start = 48.dp, end = 48.dp, bottom = 8.dp),
                )
                LazyRow(
                    contentPadding = PaddingValues(horizontal = 48.dp, vertical = 6.dp),
                    horizontalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    itemsIndexed(upNextList, key = { _, v -> v.id }) { idx, v ->
                        VideoCard(
                            item = v,
                            focusRequester = if (idx == 0) relatedFocus else null,
                            onClick = {
                                showRelated = false
                                onPick(v, playlistQueue)
                            },
                            width = 220,
                        )
                    }
                }
            }
        }

        // THANH TUA NHANH KHI ẨN HUD: Hiện thanh vị trí + chấm tròn + mốc thời gian để biết chính xác tới đâu mà dừng
        if (showSeekBar && !showControls && !showRelated) {
            val isLive = video.isLive || streamData?.isLive == true
            val progress = if (durationMs > 0L) (positionMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
            val bufProgress = if (durationMs > 0L) (bufferedMs.toFloat() / durationMs.toFloat()).coerceIn(0f, 1f) else 0f
            val deltaLabel = when {
                seekDeltaSec > 0 -> "⏩ +${seekDeltaSec}s"
                seekDeltaSec < 0 -> "⏪ ${seekDeltaSec}s"
                else -> "Đang tua"
            }

            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0xBB0D0E14), Color(0xEC0D0E14)))
                    )
                    .padding(start = 48.dp, end = 48.dp, top = 28.dp, bottom = 26.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        Text(
                            text = deltaLabel,
                            color = Color.White,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.Bold,
                            modifier = Modifier
                                .background(Accent, RoundedCornerShape(999.dp))
                                .padding(horizontal = 12.dp, vertical = 4.dp),
                        )
                        Text(
                            text = video.title.ifBlank { streamData?.title.orEmpty() },
                            color = TextSub,
                            fontSize = 14.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                            modifier = Modifier.widthIn(max = 520.dp),
                        )
                    }

                    Text(
                        text = if (isLive) "● TRỰC TIẾP" else "${formatMs(positionMs)} / ${formatMs(durationMs)}",
                        color = Color.White,
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Bold,
                    )
                }

                Spacer(Modifier.height(10.dp))
                SeekProgressBar(
                    progress = progress,
                    bufProgress = bufProgress,
                    isLive = isLive,
                    barHeightDp = 7,
                    thumbSizeDp = 16,
                )
            }
        }

        // HUD ĐÁY SIÊU GỌN KIỂU YOUTUBE TV (Chỉ 5 nút gọn + bảng phụ mở tại chỗ)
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
                        Brush.verticalGradient(listOf(Color.Transparent, Color(0xCC0D0E14), Color(0xF50D0E14)))
                    )
                    .padding(start = 48.dp, end = 48.dp, top = 34.dp, bottom = 22.dp),
            ) {
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(Modifier.weight(1f).padding(end = 16.dp)) {
                        Text(
                            text = video.title.ifBlank { streamData?.title.orEmpty() },
                            color = TextMain,
                            fontSize = 18.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        val channel = video.author.name.ifBlank { streamData?.uploader.orEmpty() }
                        Row(
                            modifier = Modifier.padding(top = 4.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                        ) {
                            if (channel.isNotBlank()) {
                                Text(
                                    channel, color = Color(0xFFFFBD98), fontSize = 15.sp,
                                    fontWeight = FontWeight.Bold, maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                    modifier = Modifier.weight(1f, fill = false),
                                )
                            }
                            if (badge.isNotBlank()) {
                                Text(badge, color = TextSub, fontSize = 12.sp, maxLines = 1)
                            }
                        }
                    }
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp),
                    ) {
                        if (seekDeltaSec != 0 && !isLive) {
                            Text(
                                text = if (seekDeltaSec > 0) "⏩ +${seekDeltaSec}s" else "⏪ ${seekDeltaSec}s",
                                color = Color.White,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                modifier = Modifier
                                    .background(Accent, RoundedCornerShape(999.dp))
                                    .padding(horizontal = 10.dp, vertical = 3.dp),
                            )
                        }
                        Text(
                            if (isLive) "● TRỰC TIẾP" else "${formatMs(positionMs)} / ${formatMs(durationMs)}",
                            color = if (isLive) LiveRed else TextMain,
                            fontSize = 14.sp,
                            fontWeight = FontWeight.SemiBold,
                        )
                    }
                }

                Spacer(Modifier.height(10.dp))

                // Thanh tiến trình mảnh gọn kèm chấm vị trí rõ ràng
                SeekProgressBar(
                    progress = progress,
                    bufProgress = bufProgress,
                    isLive = isLive,
                    barHeightDp = 5,
                    thumbSizeDp = 13,
                )

                // Bảng phụ Tùy chỉnh (Chất lượng / Tốc độ / Chỉ nghe / Tải lại) mở gọn tại chỗ
                if (subPanel == HudSubPanel.SETTINGS) {
                    Spacer(Modifier.height(10.dp))
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        item {
                            CompactPill(
                                label = if (zoom) "Phóng đầy" else "Vừa khung",
                                active = zoom,
                                modifier = Modifier.focusRequester(subPanelFocus),
                                onClick = { zoom = !zoom },
                            )
                        }
                        if (!isLive) {
                            itemsIndexed(heights) { _, h ->
                                CompactPill(
                                    label = when (h) { 2160 -> "4K"; 1440 -> "1440p"; 1080 -> "1080p FHD"; 720 -> "720p HD"; else -> "${h}p" },
                                    active = h == activeHeight && !audioOnly,
                                    onClick = {
                                        activeHeight = h
                                        audioOnly = false
                                        subPanel = HudSubPanel.NONE
                                        val curPos = exo.currentPosition
                                        scope.launch { BiiPodSettings.setMaxHeight(ctx, h) }
                                        streamData?.let { applyMediaSource(it, h, forceH264, false, curPos) }
                                    },
                                )
                            }
                            item {
                                val nextSpeed = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.size]
                                CompactPill(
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
                                CompactPill(
                                    label = if (audioOnly) "♫ Chỉ nghe: BẬT" else "♫ Chỉ nghe",
                                    active = audioOnly,
                                    onClick = {
                                        val nextAudio = !audioOnly
                                        audioOnly = nextAudio
                                        subPanel = HudSubPanel.NONE
                                        val curPos = exo.currentPosition
                                        streamData?.let { applyMediaSource(it, activeHeight, forceH264, nextAudio, curPos) }
                                    },
                                )
                            }
                        }
                        // Kênh của video (chỉ YouTube): mở trang kênh / đăng ký ngay tại chỗ.
                        val chId = streamData?.uploaderId?.ifBlank { null } ?: video.author.id
                        val chName = video.author.name.ifBlank { streamData?.uploader.orEmpty() }
                        if (chId.isNotBlank() && !video.isBilibili) {
                            item {
                                CompactPill(
                                    label = "◉ Xem kênh",
                                    active = false,
                                    onClick = { subPanel = HudSubPanel.NONE; onOpenChannel(chId, chName) },
                                )
                            }
                            item {
                                val subscribed = libState.subscriptions.any { it.id == chId }
                                CompactPill(
                                    label = if (subscribed) "✓ Đã đăng ký kênh" else "+ Đăng ký kênh",
                                    active = subscribed,
                                    onClick = {
                                        scope.launch {
                                            val now = BiiPodRepository.library(ctx).toggleSubscription(
                                                SubChannel(id = chId, name = chName, avatar = streamData?.uploaderAvatar.orEmpty().ifBlank { video.author.avatar })
                                            )
                                            cornerNotice = if (now) "✓ Đã đăng ký $chName" else "Đã bỏ đăng ký $chName"
                                        }
                                    },
                                )
                            }
                        }
                        item {
                            CompactPill(
                                label = "↻ Tải lại",
                                active = false,
                                onClick = { subPanel = HudSubPanel.NONE; retryNonce++ },
                            )
                        }
                    }
                }

                // Bảng phụ Thêm vào Danh sách phát (Playlist / Xem sau) ngay tại chỗ
                if (subPanel == HudSubPanel.PLAYLIST) {
                    Spacer(Modifier.height(10.dp))
                    LazyRow(
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        item {
                            CompactPill(
                                label = if (inLater) "✓ Xem sau" else "+ Xem sau",
                                active = inLater,
                                modifier = Modifier.focusRequester(subPanelFocus),
                                onClick = {
                                    scope.launch {
                                        val added = BiiPodRepository.toggleLater(ctx, video)
                                        cornerNotice = if (added) "✓ Đã lưu Xem sau" else "Đã bỏ Xem sau"
                                    }
                                },
                            )
                        }
                        items(libState.playlists, key = { it.id }) { pl ->
                            val has = pl.items.any { it.id == video.id }
                            CompactPill(
                                label = if (has) "✓ ${pl.name}" else "+ ${pl.name}",
                                active = has,
                                onClick = {
                                    scope.launch {
                                        val added = BiiPodRepository.library(ctx).toggleVideoInPlaylist(pl.id, video)
                                        cornerNotice = if (added) "✓ Đã thêm vào ${pl.name}" else "Đã bỏ khỏi ${pl.name}"
                                    }
                                },
                            )
                        }
                        item {
                            CompactPill(
                                label = "+ Tạo danh sách mới",
                                active = false,
                                onClick = {
                                    scope.launch {
                                        val num = libState.playlists.size + 1
                                        val pl = BiiPodRepository.library(ctx).createPlaylist("Danh sách #$num", initialVideo = video)
                                        cornerNotice = "✓ Đã tạo & lưu vào ${pl.name}"
                                        subPanel = HudSubPanel.NONE
                                    }
                                },
                            )
                        }
                    }
                }

                Spacer(Modifier.height(12.dp))

                // CHỈ 5 NÚT GỌN NHẸ KIỂU YOUTUBE TV
                Row(
                    Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Row(horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        CompactPill(
                            label = if (isPlaying) "❚❚" else "▶",
                            active = !isPlaying,
                            modifier = Modifier.focusRequester(playBtnFocus),
                            onClick = { if (exo.isPlaying) exo.pause() else exo.play() },
                        )
                        CompactPill(
                            label = if (isLive) "⚙" else "⚙ ${if (activeHeight == 2160) "4K" else "${activeHeight}p"}",
                            active = subPanel == HudSubPanel.SETTINGS,
                            onClick = {
                                subPanel = if (subPanel == HudSubPanel.SETTINGS) HudSubPanel.NONE else HudSubPanel.SETTINGS
                            },
                        )
                        CompactPill(
                            label = if (isLiked) "♥" else "♡",
                            active = isLiked,
                            onClick = {
                                scope.launch {
                                    val added = BiiPodRepository.toggleLiked(ctx, video)
                                    cornerNotice = if (added) "♥ Đã thích" else "Đã bỏ thích"
                                }
                            },
                        )
                        CompactPill(
                            label = "＋ List",
                            active = subPanel == HudSubPanel.PLAYLIST,
                            onClick = {
                                subPanel = if (subPanel == HudSubPanel.PLAYLIST) HudSubPanel.NONE else HudSubPanel.PLAYLIST
                            },
                        )
                        CompactPill("Thu nhỏ", false, {
                            subPanel = HudSubPanel.NONE
                            showControls = false
                            onMinimize()
                        })
                        if (upNextList.isNotEmpty()) {
                            CompactPill(
                                label = "▼ Gợi ý",
                                active = false,
                                onClick = { showRelated = true },
                            )
                        }
                    }

                    Text(
                        if (isLive) "TRỰC TIẾP" else "Ẩn bảng rồi giữ ◀ ▶ để tua nhanh",
                        color = TextSub,
                        fontSize = 11.sp,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun CompactPill(
    label: String,
    active: Boolean,
    onClick: () -> Unit,
    modifier: Modifier = Modifier,
) {
    Button(
        onClick = onClick,
        modifier = modifier,
        colors = ButtonDefaults.colors(
            containerColor = if (active) Accent else Color(0xCC1E2231),
            contentColor = Color.White,
            focusedContainerColor = Color.White,
            focusedContentColor = Color.Black,
        ),
    ) {
        Text(label, fontSize = 13.sp, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun SeekProgressBar(
    progress: Float,
    bufProgress: Float,
    isLive: Boolean,
    barHeightDp: Int,
    thumbSizeDp: Int,
) {
    BoxWithConstraints(
        modifier = Modifier
            .fillMaxWidth()
            .height(thumbSizeDp.dp),
        contentAlignment = Alignment.CenterStart,
    ) {
        val trackWidth = maxWidth
        Box(
            Modifier
                .fillMaxWidth()
                .height(barHeightDp.dp)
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

        if (!isLive) {
            val thumbOffset = ((trackWidth - thumbSizeDp.dp) * progress).coerceAtLeast(0.dp)
            Box(
                Modifier
                    .offset(x = thumbOffset)
                    .size(thumbSizeDp.dp)
                    .clip(CircleShape)
                    .background(Color.White)
            )
        }
    }
}
