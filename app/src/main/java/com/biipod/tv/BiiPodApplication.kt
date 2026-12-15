package com.biipod.tv

import android.app.Application
import coil.ImageLoader
import coil.ImageLoaderFactory
import coil.disk.DiskCache
import coil.memory.MemoryCache
import com.biipod.tv.data.BiiPodRepository
import java.io.File

/**
 * Tối ưu Coil cho Android TV Box RAM 1–2GB:
 * - allowRgb565(true): giảm 50% dung lượng RAM mỗi ảnh thumbnail (2 byte/pixel thay vì 4 byte)
 * - Giới hạn memory cache 15% RAM + disk cache 40MB
 * - Dùng chung OkHttpClient connection pool
 */
class BiiPodApplication : Application(), ImageLoaderFactory {
    override fun newImageLoader(): ImageLoader {
        return ImageLoader.Builder(this)
            .okHttpClient { BiiPodRepository.sharedHttp }
            .allowRgb565(true)
            .crossfade(false) // Tắt animation fade trên box yếu để cuộn D-Pad mượt 60fps
            .memoryCache {
                MemoryCache.Builder(this)
                    .maxSizePercent(0.15)
                    .build()
            }
            .diskCache {
                DiskCache.Builder()
                    .directory(File(cacheDir, "biipod_img_cache"))
                    .maxSizeBytes(40L * 1024L * 1024L)
                    .build()
            }
            .respectCacheHeaders(false)
            .build()
    }
}
