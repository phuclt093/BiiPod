package com.biipod.tv.data

import android.content.Context
import androidx.datastore.preferences.core.booleanPreferencesKey
import androidx.datastore.preferences.core.edit
import androidx.datastore.preferences.core.floatPreferencesKey
import androidx.datastore.preferences.core.intPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.datastore.preferences.preferencesDataStore
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.flow.map

private val Context.biipodPrefs by preferencesDataStore(name = "biipod_settings")

data class AppSettingsSnapshot(
    val seasonal: Boolean = true,
    val largeCards: Boolean = false,
    val lightTheme: Boolean = false,
    val mode: SourceMode = SourceMode.DIRECT,
    val serverUrl: String = "",
    val updateUrl: String = "",
    val maxHeight: Int = 720,
    val forceH264: Boolean = true,
    val autoPlayNext: Boolean = true,
    val playbackSpeed: Float = 1.0f,
    val audioOnlyDefault: Boolean = false,
    /** Lề an toàn (% mỗi cạnh) cho TV/máy chiếu bị overscan cắt viền. Chuẩn Android TV: 5%. */
    val overscanPercent: Int = DEFAULT_OVERSCAN,
)

const val DEFAULT_OVERSCAN = 5
val OVERSCAN_OPTIONS = listOf(0, 3, 5, 8)

object BiiPodSettings {
    private val KEY_SEASONAL = booleanPreferencesKey("seasonal")
    private val KEY_LARGE = booleanPreferencesKey("large_cards")
    private val KEY_LIGHT = booleanPreferencesKey("light_theme")
    private val KEY_MODE = stringPreferencesKey("source_mode")
    private val KEY_SERVER = stringPreferencesKey("server_url")
    private val KEY_UPDATE_URL = stringPreferencesKey("update_url")
    private val KEY_MAX_HEIGHT = intPreferencesKey("max_height")
    private val KEY_FORCE_H264 = booleanPreferencesKey("force_h264")
    private val KEY_AUTO_NEXT = booleanPreferencesKey("auto_play_next")
    private val KEY_SPEED = floatPreferencesKey("playback_speed")
    private val KEY_AUDIO_ONLY = booleanPreferencesKey("audio_only_default")
    private val KEY_OVERSCAN = intPreferencesKey("overscan_percent")

    fun observe(ctx: Context): Flow<AppSettingsSnapshot> =
        ctx.applicationContext.biipodPrefs.data.map { p ->
            AppSettingsSnapshot(
                seasonal = p[KEY_SEASONAL] ?: true,
                largeCards = p[KEY_LARGE] ?: false,
                lightTheme = p[KEY_LIGHT] ?: false,
                mode = SourceMode.fromKey(p[KEY_MODE]),
                serverUrl = p[KEY_SERVER].orEmpty(),
                updateUrl = p[KEY_UPDATE_URL].orEmpty(),
                // Mặc định 720p + H.264 cho TV Box giá rẻ (Amlogic/Allwinner) mượt không giật
                maxHeight = p[KEY_MAX_HEIGHT] ?: 720,
                forceH264 = p[KEY_FORCE_H264] ?: true,
                autoPlayNext = p[KEY_AUTO_NEXT] ?: true,
                playbackSpeed = p[KEY_SPEED] ?: 1.0f,
                audioOnlyDefault = p[KEY_AUDIO_ONLY] ?: false,
                overscanPercent = (p[KEY_OVERSCAN] ?: DEFAULT_OVERSCAN).coerceIn(0, 10),
            )
        }

    suspend fun setOverscanPercent(ctx: Context, percent: Int) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_OVERSCAN] = percent.coerceIn(0, 10) }
    }

    suspend fun setSeasonal(ctx: Context, enabled: Boolean) {
        ctx.biipodPrefs.edit { it[KEY_SEASONAL] = enabled }
    }

    suspend fun setLargeCards(ctx: Context, large: Boolean) {
        ctx.biipodPrefs.edit { it[KEY_LARGE] = large }
    }

    suspend fun setLightTheme(ctx: Context, light: Boolean) {
        ctx.biipodPrefs.edit { it[KEY_LIGHT] = light }
    }

    suspend fun setMode(ctx: Context, mode: SourceMode) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_MODE] = mode.key }
    }

    suspend fun setServerUrl(ctx: Context, rawUrl: String) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_SERVER] = normalizeServerUrl(rawUrl) }
    }

    suspend fun setUpdateUrl(ctx: Context, rawUrl: String) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_UPDATE_URL] = rawUrl.trim() }
    }

    suspend fun setMaxHeight(ctx: Context, height: Int) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_MAX_HEIGHT] = height }
    }

    suspend fun setForceH264(ctx: Context, force: Boolean) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_FORCE_H264] = force }
    }

    suspend fun setAutoPlayNext(ctx: Context, enabled: Boolean) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_AUTO_NEXT] = enabled }
    }

    suspend fun setPlaybackSpeed(ctx: Context, speed: Float) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_SPEED] = speed }
    }

    suspend fun setAudioOnlyDefault(ctx: Context, enabled: Boolean) {
        ctx.applicationContext.biipodPrefs.edit { it[KEY_AUDIO_ONLY] = enabled }
    }

    fun normalizeServerUrl(raw: String): String {
        val trimmed = raw.trim().trimEnd('/')
        if (trimmed.isEmpty()) return ""
        return if (trimmed.startsWith("http://", ignoreCase = true) ||
            trimmed.startsWith("https://", ignoreCase = true)
        ) {
            trimmed
        } else {
            "http://$trimmed"
        }
    }
}
