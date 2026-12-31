#pragma once

// Đổi tên file này thành secrets.h trong cùng thư mục trước khi nạp Arduino IDE.
// KHÔNG commit secrets.h lên Git và KHÔNG gửi khóa bí mật qua chat.

#define WIFI_SSID "TEN_WIFI_CUA_BAN"
#define WIFI_PASSWORD "MAT_KHAU_WIFI_CUA_BAN"

// URL ứng dụng Next.js trên Vercel (không có dấu / ở cuối)
#define API_BASE_URL "https://smart-home-one-snowy.vercel.app"

// Token riêng của ESP32-S3 Hub (tạo từ trang Cài đặt trên web, chỉ hiện 1 lần)
#define HUB_DEVICE_TOKEN "irhub_MUCtdlBDUVt6zIP-qa_ZqZtY5DM8oP6-"

// Phiên bản firmware hiển thị trên web
#define HUB_FIRMWARE_VERSION "1.0.0-http-supabase"
