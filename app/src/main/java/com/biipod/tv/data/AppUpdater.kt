package com.biipod.tv.data

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.net.wifi.WifiManager
import android.os.Build
import android.provider.Settings
import androidx.core.content.FileProvider
import com.biipod.tv.BuildConfig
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
import okhttp3.Request
import java.io.File
import java.io.FileOutputStream
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket

@Serializable
data class UpdateManifest(
    val version: String = "",
    val versionCode: Int = 0,
    val apkUrl: String = "",
    val notes: String = "",
    val sourceLabel: String = "",
)

data class UpdateCheckResult(
    val currentVersion: String = BuildConfig.VERSION_NAME,
    val currentVersionCode: Int = BuildConfig.VERSION_CODE,
    val manifest: UpdateManifest? = null,
    val hasUpdate: Boolean = false,
    val error: String? = null,
)

/**
 * Hệ thống tự kiểm tra & tải cài đặt APK ngay trên Android TV Box (không cần chép USB):
 * 1. Kiểm tra URL cập nhật do người dùng cấu hình (LAN hoặc GitHub/HTTPS).
 * 2. Tự động quét máy tính đang bật SERVE-UPDATE.bat (cổng 8787) trong mạng LAN/Wi-Fi.
 * 3. Dự phòng GitHub Releases (nếu đã cấu hình repo).
 */
object AppUpdater {
    const val DEFAULT_PAGES_MANIFEST = "https://biipod.pages.dev/update.json"
    const val DEFAULT_UPDATE_PORT = 8787
    const val DEFAULT_GITHUB_API = "https://api.github.com/repos/phuclt093/BiiPod/releases/latest"

    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    suspend fun checkForUpdates(
        ctx: Context,
        customUrl: String,
        allowLanFallback: Boolean = true,
    ): UpdateCheckResult = withContext(Dispatchers.IO) {
        val candidates = mutableListOf<Pair<String, String>>()

        // 1. URL tùy chỉnh nếu người dùng nhập riêng (VD: tên miền *.pages.dev khác hoặc IP LAN)
        val trimmed = customUrl.trim()
        if (trimmed.isNotEmpty()) {
            candidates.add("URL tùy chỉnh" to normalizeManifestUrl(trimmed))
        }

        // 2. Mặc định ưu tiên số 1: Cloudflare Pages (https://biipod.pages.dev/update.json)
        if (candidates.none { it.second.equals(DEFAULT_PAGES_MANIFEST, ignoreCase = true) }) {
            candidates.add("biipod.pages.dev" to DEFAULT_PAGES_MANIFEST)
        }

        // 3. Dự phòng GitHub Releases
        if (candidates.none { it.second.equals(DEFAULT_GITHUB_API, ignoreCase = true) }) {
            candidates.add("GitHub Releases" to DEFAULT_GITHUB_API)
        }

        var lastError: String? = null
        for ((label, url) in candidates) {
            val res = runCatching { fetchManifest(url, label) }
            val manifest = res.getOrNull()
            if (manifest != null && manifest.apkUrl.isNotBlank()) {
                val newer = isNewer(
                    remoteVer = manifest.version,
                    remoteCode = manifest.versionCode,
                    localVer = BuildConfig.VERSION_NAME,
                    localCode = BuildConfig.VERSION_CODE,
                )
                return@withContext UpdateCheckResult(
                    manifest = manifest,
                    hasUpdate = newer,
                    error = null,
                )
            } else {
                lastError = res.exceptionOrNull()?.message
            }
        }

        // 4. Dự phòng cuối: quét LAN cổng 8787 nếu online chưa deploy hoặc mất internet
        if (allowLanFallback) {
            val lanHosts = discoverUpdateServers(ctx, DEFAULT_UPDATE_PORT)
            for (host in lanHosts) {
                val url = "http://$host:$DEFAULT_UPDATE_PORT/update.json"
                val manifest = runCatching { fetchManifest(url, "Máy tính LAN ($host)") }.getOrNull()
                if (manifest != null && manifest.apkUrl.isNotBlank()) {
                    val newer = isNewer(
                        remoteVer = manifest.version,
                        remoteCode = manifest.versionCode,
                        localVer = BuildConfig.VERSION_NAME,
                        localCode = BuildConfig.VERSION_CODE,
                    )
                    return@withContext UpdateCheckResult(
                        manifest = manifest,
                        hasUpdate = newer,
                        error = null,
                    )
                }
            }
        }

        UpdateCheckResult(
            error = buildString {
                append("Không kiểm tra được cập nhật từ biipod.pages.dev.")
                if (!lastError.isNullOrBlank()) append("\n($lastError)")
                append("\nKiểm tra đã deploy thư mục site/ lên Cloudflare Pages hoặc nhập URL *.pages.dev khác.")
            }
        )
    }

    private fun normalizeManifestUrl(raw: String): String {
        val clean = raw.trim().trimEnd('/')
        val isLocal = clean.startsWith("192.168.") || clean.startsWith("10.") || clean.startsWith("172.") || clean.startsWith("localhost")
        val withScheme = if (clean.startsWith("http://", ignoreCase = true) ||
            clean.startsWith("https://", ignoreCase = true)
        ) clean else (if (isLocal) "http://$clean" else "https://$clean")
        return when {
            withScheme.endsWith(".json", ignoreCase = true) -> withScheme
            withScheme.contains("api.github.com", ignoreCase = true) -> withScheme
            else -> "$withScheme/update.json"
        }
    }

    private fun fetchManifest(url: String, sourceLabel: String): UpdateManifest? {
        val req = Request.Builder()
            .url(url)
            .header("User-Agent", "BiiPod-TV/${BuildConfig.VERSION_NAME}")
            .header("Accept", "application/json")
            .build()

        BiiPodRepository.sharedHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("HTTP ${resp.code}")
            val raw = resp.body?.string().orEmpty().trimStart('\uFEFF').trim()
            if (raw.isBlank()) return null

            val root = json.parseToJsonElement(raw).jsonObject
            val baseOrigin = url.substringBeforeLast('/')

            // Hỗ trợ cả định dạng update.json của BiiPod/LAN lẫn GitHub Releases API
            val ver = (root["version"] ?: root["tag_name"])
                ?.jsonPrimitive?.content.orEmpty()
                .trim()
                .trimStart('v', 'V')
            val code = root["versionCode"]?.jsonPrimitive?.content?.toIntOrNull() ?: 0
            val notes = (root["notes"] ?: root["body"])?.jsonPrimitive?.content.orEmpty()

            var apkUrl = root["apkUrl"]?.jsonPrimitive?.content.orEmpty()
            if (apkUrl.isBlank()) {
                val assets = root["assets"]?.jsonArray
                if (assets != null) {
                    for (a in assets) {
                        val obj = a.jsonObject
                        val name = obj["name"]?.jsonPrimitive?.content.orEmpty()
                        val dl = obj["browser_download_url"]?.jsonPrimitive?.content.orEmpty()
                        if (name.endsWith(".apk", ignoreCase = true) && dl.isNotBlank()) {
                            apkUrl = dl
                            break
                        }
                    }
                }
            }

            if (apkUrl.isNotBlank() && !apkUrl.startsWith("http://", true) && !apkUrl.startsWith("https://", true)) {
                apkUrl = "$baseOrigin/${apkUrl.trimStart('/')}"
            }

            if (ver.isBlank() && apkUrl.isBlank()) return null
            return UpdateManifest(
                version = ver.ifBlank { "mới" },
                versionCode = code,
                apkUrl = apkUrl,
                notes = notes,
                sourceLabel = sourceLabel,
            )
        }
    }

    suspend fun downloadApk(
        ctx: Context,
        apkUrl: String,
        onProgress: (downloadedBytes: Long, totalBytes: Long) -> Unit,
    ): File = withContext(Dispatchers.IO) {
        val dir = File(ctx.cacheDir, "updates").apply { mkdirs() }
        // Dọn file APK cũ trước khi tải bản mới để giữ trống bộ nhớ TV Box
        dir.listFiles()?.forEach { it.delete() }

        val dest = File(dir, "BiiPod-update.apk")
        val part = File(dir, "BiiPod-update.apk.part")

        val req = Request.Builder()
            .url(apkUrl)
            .header("User-Agent", "BiiPod-Updater/${BuildConfig.VERSION_NAME}")
            .build()

        BiiPodRepository.sharedHttp.newCall(req).execute().use { resp ->
            if (!resp.isSuccessful) throw IllegalStateException("Tải APK thất bại (HTTP ${resp.code})")
            val body = resp.body ?: throw IllegalStateException("Phản hồi tải trống")
            val total = body.contentLength()
            var received = 0L
            onProgress(0L, total)

            body.byteStream().use { input ->
                FileOutputStream(part).use { out ->
                    val buf = ByteArray(32 * 1024)
                    var read: Int
                    var lastEmit = 0L
                    while (input.read(buf).also { read = it } != -1) {
                        out.write(buf, 0, read)
                        received += read
                        val now = System.currentTimeMillis()
                        if (now - lastEmit >= 120L) {
                            lastEmit = now
                            onProgress(received, total)
                        }
                    }
                }
            }
            onProgress(received, total)
        }

        if (dest.exists()) dest.delete()
        if (!part.renameTo(dest)) {
            part.copyTo(dest, overwrite = true)
            part.delete()
        }
        dest
    }

    fun needsInstallPermission(ctx: Context): Boolean {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
            !ctx.packageManager.canRequestPackageInstalls()
    }

    fun openInstallPermissionSettings(ctx: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            val intent = Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:${ctx.packageName}")
            ).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            runCatching { ctx.startActivity(intent) }
        }
    }

    fun launchApkInstaller(ctx: Context, apkFile: File) {
        val uri = FileProvider.getUriForFile(ctx, "${ctx.packageName}.fileprovider", apkFile)
        val intent = Intent(Intent.ACTION_VIEW).apply {
            setDataAndType(uri, "application/vnd.android.package-archive")
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        }
        ctx.startActivity(intent)
    }

    fun isNewer(remoteVer: String, remoteCode: Int, localVer: String, localCode: Int): Boolean {
        if (remoteCode > 0 && remoteCode > localCode) return true
        val rv = parseSemVer(remoteVer)
        val lv = parseSemVer(localVer)
        for (i in 0..2) {
            if (rv[i] != lv[i]) return rv[i] > lv[i]
        }
        return false
    }

    private fun parseSemVer(raw: String): IntArray {
        val res = intArrayOf(0, 0, 0)
        val parts = raw.trim().trimStart('v', 'V').split('-', '+')[0].split('.')
        for (i in 0 until minOf(3, parts.size)) {
            res[i] = parts[i].takeWhile { it.isDigit() }.toIntOrNull() ?: 0
        }
        return res
    }

    private suspend fun discoverUpdateServers(ctx: Context, port: Int): List<String> {
        val prefix = findLanPrefix(ctx) ?: return emptyList()
        val found = mutableListOf<String>()
        val hosts = (1..254).map { "$prefix.$it" }
        for (batch in hosts.chunked(32)) {
            val hits = coroutineScope {
                batch.map { ip ->
                    async {
                        if (isPortOpen(ip, port, 180)) ip else null
                    }
                }.awaitAll().filterNotNull()
            }
            found.addAll(hits)
            if (found.size >= 2) break
        }
        return found
    }

    private fun isPortOpen(ip: String, port: Int, timeoutMs: Int): Boolean = try {
        Socket().use { it.connect(InetSocketAddress(ip, port), timeoutMs); true }
    } catch (_: Throwable) {
        false
    }

    private fun findLanPrefix(ctx: Context): String? {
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
        @Suppress("DEPRECATION")
        return runCatching {
            val wm = ctx.applicationContext.getSystemService(Context.WIFI_SERVICE) as? WifiManager
            val ip = wm?.connectionInfo?.ipAddress ?: 0
            if (ip == 0) null
            else "${ip and 0xff}.${(ip shr 8) and 0xff}.${(ip shr 16) and 0xff}"
        }.getOrNull()
    }
}
