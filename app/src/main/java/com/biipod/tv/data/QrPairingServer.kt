package com.biipod.tv.data

import android.graphics.Bitmap
import android.graphics.Color
import com.google.zxing.BarcodeFormat
import com.google.zxing.EncodeHintType
import com.google.zxing.qrcode.QRCodeWriter
import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.Inet4Address
import java.net.NetworkInterface
import java.net.ServerSocket
import java.net.Socket
import java.net.URLDecoder
import java.util.UUID
import java.util.concurrent.atomic.AtomicBoolean
import kotlin.concurrent.thread

/**
 * Tạo mã QR sắc nét hiển thị trên màn hình TV (ZXing) + mini HTTP server ghép nối
 * điện thoại trong mạng LAN (giúp đăng nhập Số điện thoại / Email Google bằng điện thoại
 * chỉ với 1 lần quét QR, không phải gõ chữ bằng remote TV!).
 */
object QrUtils {
    fun generateQrBitmap(content: String, sizePx: Int = 360): Bitmap? = runCatching {
        val hints = mapOf(
            EncodeHintType.MARGIN to 2,
            EncodeHintType.CHARACTER_SET to "UTF-8",
        )
        val matrix = QRCodeWriter().encode(content, BarcodeFormat.QR_CODE, sizePx, sizePx, hints)
        val bmp = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.RGB_565)
        for (y in 0 until sizePx) {
            for (x in 0 until sizePx) {
                bmp.setPixel(x, y, if (matrix.get(x, y)) Color.BLACK else Color.WHITE)
            }
        }
        bmp
    }.getOrNull()

    fun findDeviceLanIp(): String? {
        runCatching {
            val ifaces = NetworkInterface.getNetworkInterfaces() ?: return@runCatching
            while (ifaces.hasMoreElements()) {
                val iface = ifaces.nextElement()
                if (!iface.isUp || iface.isLoopback) continue
                val addrs = iface.inetAddresses
                while (addrs.hasMoreElements()) {
                    val addr = addrs.nextElement()
                    if (addr is Inet4Address && addr.isSiteLocalAddress) {
                        return addr.hostAddress
                    }
                }
            }
        }
        return null
    }
}

class LocalQrPairingServer(
    private val onPaired: (name: String, identifier: String, provider: String) -> Unit,
) {
    private val running = AtomicBoolean(false)
    private var serverSocket: ServerSocket? = null
    private val token = UUID.randomUUID().toString().replace("-", "").take(12)

    var pairingUrl: String = ""
        private set

    fun start(): String? {
        if (running.get()) return pairingUrl.ifBlank { null }
        val ip = QrUtils.findDeviceLanIp() ?: return null
        val ss = runCatching { ServerSocket(8899) }
            .getOrElse { runCatching { ServerSocket(0) }.getOrNull() } ?: return null
        serverSocket = ss
        pairingUrl = "http://$ip:${ss.localPort}/pair?t=$token"
        running.set(true)

        thread(name = "BiiPod-QR-Pair", isDaemon = true) {
            while (running.get()) {
                val sock = runCatching { ss.accept() }.getOrNull() ?: break
                thread(isDaemon = true) { handleClient(sock) }
            }
        }
        return pairingUrl
    }

    fun stop() {
        running.set(false)
        runCatching { serverSocket?.close() }
        serverSocket = null
    }

    private fun handleClient(sock: Socket) {
        sock.use { s ->
            runCatching {
                s.soTimeout = 6000
                val reader = BufferedReader(InputStreamReader(s.getInputStream(), Charsets.UTF_8))
                val requestLine = reader.readLine() ?: return
                val parts = requestLine.split(" ")
                val method = parts.getOrNull(0).orEmpty()
                val rawPath = parts.getOrNull(1).orEmpty()

                var contentLen = 0
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) break
                    if (line.startsWith("Content-Length:", ignoreCase = true)) {
                        contentLen = line.substringAfter(':').trim().toIntOrNull() ?: 0
                    }
                }

                if (method.equals("POST", ignoreCase = true) && rawPath.startsWith("/submit")) {
                    val buf = CharArray(contentLen.coerceIn(0, 8192))
                    var read = 0
                    while (read < buf.size) {
                        val n = reader.read(buf, read, buf.size - read)
                        if (n <= 0) break
                        read += n
                    }
                    val form = parseForm(String(buf, 0, read))
                    val t = form["t"].orEmpty()
                    val identifier = form["identifier"].orEmpty().trim()
                    val name = form["name"].orEmpty().trim()
                    val provider = form["provider"].orEmpty().ifBlank {
                        if (identifier.contains("@")) "google" else "phone"
                    }

                    if (t == token && identifier.isNotBlank()) {
                        onPaired(name, identifier, provider)
                        writeHtml(s, SUCCESS_HTML)
                    } else {
                        writeHtml(s, PAIR_HTML.replace("__TOKEN__", token).replace("__ERR__", "Vui lòng nhập số điện thoại hoặc email Google."))
                    }
                } else {
                    writeHtml(s, PAIR_HTML.replace("__TOKEN__", token).replace("__ERR__", ""))
                }
            }
        }
    }

    private fun parseForm(body: String): Map<String, String> {
        val map = mutableMapOf<String, String>()
        for (pair in body.split('&')) {
            val eq = pair.indexOf('=')
            if (eq > 0) {
                val k = URLDecoder.decode(pair.substring(0, eq), "UTF-8")
                val v = URLDecoder.decode(pair.substring(eq + 1), "UTF-8")
                map[k] = v
            }
        }
        return map
    }

    private fun writeHtml(sock: Socket, html: String) {
        val bytes = html.toByteArray(Charsets.UTF_8)
        val header = "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: ${bytes.size}\r\nConnection: close\r\n\r\n"
        sock.getOutputStream().apply {
            write(header.toByteArray(Charsets.US_ASCII))
            write(bytes)
            flush()
        }
    }

    companion object {
        private const val PAIR_HTML = """<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Đăng nhập BiiPod TV</title>
<style>
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:#0d0e14;color:#f5f7fc;font-family:system-ui,-apple-system,sans-serif}
.card{width:100%;max-width:420px;background:#171a24;border:1px solid #2b3044;border-radius:18px;padding:26px}
h1{margin:0 0 6px;font-size:22px}p{margin:0 0 18px;color:#9ea6bc;font-size:14px}
label{display:block;font-size:13px;color:#c5cde0;margin:12px 0 6px}
input,select{width:100%;padding:12px 14px;border-radius:10px;border:1px solid #303750;background:#0d0e14;color:#fff;font-size:15px}
button{width:100%;margin-top:18px;padding:13px;border:0;border-radius:12px;background:linear-gradient(135deg,#ff3b5c,#ff6b35);color:#fff;font-size:16px;font-weight:700}
.err{color:#ff6b4a;font-size:13px;margin-top:8px}
</style></head><body><form class="card" method="POST" action="/submit">
<h1>Đăng nhập BiiPod TV</h1>
<p>Nhập bằng điện thoại rồi bấm Xác nhận — TV Box sẽ tự đăng nhập ngay.</p>
<input type="hidden" name="t" value="__TOKEN__">
<label>Hình thức đăng nhập</label>
<select name="provider">
  <option value="phone">Số điện thoại</option>
  <option value="google">Tài khoản Google (Gmail)</option>
</select>
<label>Số điện thoại hoặc Gmail</label>
<input name="identifier" placeholder="VD: 0912345678 hoặc ten@gmail.com" required>
<label>Tên hiển thị trên TV</label>
<input name="name" placeholder="VD: Anh Phúc, Phòng khách…">
<div class="err">__ERR__</div>
<button type="submit">Xác nhận đăng nhập trên TV</button>
</form></body></html>"""

        private const val SUCCESS_HTML = """<!doctype html>
<html lang="vi"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Thành công — BiiPod TV</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:20px;background:#0d0e14;color:#f5f7fc;font-family:system-ui,sans-serif;text-align:center}.box{background:#171a24;border:1px solid #22c55e;border-radius:18px;padding:30px;max-width:380px}h1{color:#22c55e;margin:0 0 10px;font-size:22px}p{color:#9ea6bc;margin:0;font-size:15px}</style>
</head><body><div class="box"><h1>✓ Đã đăng nhập TV!</h1><p>Bạn có thể đóng trang này và tiếp tục xem trên TV Box.</p></div></body></html>"""
    }
}
