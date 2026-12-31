#pragma once

// TÙY CHỌN: Firmware v1.1.0 đã có sẵn Captive Portal (giữ nút BOOT 3 giây →
// kết nối Wi-Fi SmartIR-Setup-XXXX → mở http://192.168.4.1 để nhập Wi-Fi và Token).
// Bạn KHÔNG bắt buộc phải dùng file này; chỉ dùng nếu muốn nạp sẵn cấu hình mặc định.
// KHÔNG commit secrets.h lên Git và KHÔNG gửi khóa bí mật qua chat.

#define WIFI_SSID "TEN_WIFI_CUA_BAN"
#define WIFI_PASSWORD "MAT_KHAU_WIFI_CUA_BAN"

// URL ứng dụng Next.js trên Vercel (không có dấu / ở cuối)
#define API_BASE_URL "https://smart-home-one-snowy.vercel.app"

// Token riêng của ESP32-S3 Hub (tạo từ trang Cài đặt trên web, chỉ hiện 1 lần)
#define HUB_DEVICE_TOKEN "dan_hub_token_irhub_vao_day"

// Phiên bản firmware hiển thị trên web
#define HUB_FIRMWARE_VERSION "1.2.0-ws-realtime"
