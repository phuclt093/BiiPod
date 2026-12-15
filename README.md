# BiiPod TV — Trình phát YouTube không quảng cáo tối ưu cho Android TV Box

**BiiPod** là ứng dụng Android TV Box viết bằng **Kotlin + Jetpack Compose for TV + Media3 ExoPlayer**, được xây dựng lại và tối ưu sâu từ mã nguồn tham khảo `LT_Vitube`.

## Điểm nâng cấp & tối ưu cho Android TV Box
- **2 chế độ linh hoạt — Cài xong xem ngay không cần PC!**
  - **Chế độ Trực tiếp (Mặc định):** Tích hợp **NewPipeExtractor** trực tiếp trên TV Box — cài APK xong mở lên xem YouTube không quảng cáo ngay, không cần chạy server trung gian trên máy tính.
  - **Chế độ Server ViTube / BiiPod (Tùy chọn):** Tương thích 100% API với server `LT_Vitube` (`vitube-web`), hỗ trợ **quét tìm server tự động trong mạng LAN** và đồng bộ tài khoản / thư viện.
- **Tối ưu đặc biệt cho TV Box RAM 1–2GB (Amlogic / Allwinner / Rockchip):**
  - Mặc định ưu tiên **H.264 + AAC và trần 720p** (có thể nâng lên 1080p / 1440p / 4K trong Cài đặt), tránh tụt về giải mã CPU gây giật hình.
  - Tinh chỉnh `DefaultLoadControl` (bộ đệm vừa đủ, khởi phát nhanh 1.5s, không tràn RAM).
  - Coil dùng định dạng **RGB_565** (giảm 50% RAM ảnh thumbnail) + giới hạn cache 15% RAM.
  - Khai báo `leanback required="false"` cài được trên **mọi TV Box** (Android TV chính chủ lẫn Box Android AOSP).
- **Trình phát điều khiển bằng Remote cực tiện:**
  - `OK / Enter`: Phát / Tạm dừng.
  - `Trái / Phải`: Tua -10s / +10s kèm thanh tiến trình & thời lượng.
  - `Lên`: Mở thanh thao tác nhanh (đổi Chất lượng 360p–4K, Tốc độ phát 0.75x–2x, Chế độ Chỉ nghe nhạc, Xem sau, Thích, Thử lại nguồn phát).
  - `Xuống`: Mở hàng Video liên quan đè lên khung hình (không resize Surface gây khựng decoder).
  - Tự giữ màn hình sáng khi phát (`FLAG_KEEP_SCREEN_ON`), tự nhớ vị trí xem dở và đếm ngược 8s chuyển video kế tiếp.
- **Thư viện cục bộ sẵn có:** Đã xem (kèm vị trí tiếp tục xem), Xem sau, Đã thích và Lịch sử tìm kiếm lưu ngay trên TV Box không cần đăng nhập.

## Cài đặt lên Android TV Box
1. **Qua USB:** Chép file `dist/BiiPod-TV-v1.0.0.apk` vào USB, cắm vào TV Box và mở bằng trình quản lý file.
2. **Qua ADB Wi-Fi:**
   ```cmd
   adb connect <IP-TV-BOX>:5555
   adb install -r dist\BiiPod-TV-v1.0.0.apk
   ```
