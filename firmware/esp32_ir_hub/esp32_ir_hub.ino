/*
 * Smart IR Hub - ESP32-S3 Firmware (HTTP Polling + Next.js API + Supabase)
 * KHÔNG sử dụng EMQX / MQTT.
 *
 * Thư viện cần cài trong Arduino IDE:
 *   1. IRremote (bản 4.x trở lên - bởi Armin Joachimsmeyer)
 *   2. ArduinoJson (bản 7.x - bởi Benoit Blanchon)
 *   3. Thư viện có sẵn trong core ESP32: WiFi, WiFiClientSecure, HTTPClient, Preferences
 *
 * Cấu hình trước khi nạp:
 *   - Sao chép secrets.example.h -> secrets.h và điền Wi-Fi, API_BASE_URL, HUB_DEVICE_TOKEN.
 *   - Chỉnh lại IR_SEND_PIN / IR_RECEIVE_PIN đúng với phần cứng thực tế của bạn.
 *   - Board: ESP32S3 Dev Module.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <Preferences.h>
#include <ArduinoJson.h>

// Định nghĩa chân GPIO đúng theo phần cứng ESP32-S3 hiện tại (RX=4, TX=5)
#define NO_LED_FEEDBACK_CODE

#ifndef IR_RECEIVE_PIN
#define IR_RECEIVE_PIN 4   // Đầu thu IR (RX_PIN)
#endif

#ifndef IR_SEND_PIN
#define IR_SEND_PIN 5      // Đầu phát IR (TX_PIN)
#endif

#ifndef STATUS_LED_PIN
#define STATUS_LED_PIN -1  // Đặt >= 0 nếu muốn nháy LED báo trạng thái (vd: 2 hoặc 48)
#endif

#include <IRremote.hpp>

// Nếu có file secrets.h cùng thư mục thì tự nạp; nếu dán trực tiếp 1 file vào Arduino IDE thì điền 4 dòng bên dưới
#if __has_include("secrets.h")
#include "secrets.h"
#else
#define WIFI_SSID "TEN_WIFI_CUA_BAN"
#define WIFI_PASSWORD "MAT_KHAU_WIFI_CUA_BAN"
#define API_BASE_URL "https://smart-home-one-snowy.vercel.app"
#define HUB_DEVICE_TOKEN "dan_hub_token_irhub_vao_day"
#define HUB_FIRMWARE_VERSION "1.0.0-http-supabase"
#endif

// Short long-poll: ESP32 giữ kết nối chờ lệnh tối đa 6s trên Vercel.
// Khi có lệnh mới, server trả ngay lập tức (~100-200ms) và giảm mạnh số request/ngày.
static constexpr unsigned long POLL_INTERVAL_MS = 50;
static constexpr unsigned long POLL_WAIT_MS = 6000;
static constexpr unsigned long POLL_BACKOFF_MAX_MS = 10000;
static constexpr unsigned long HTTP_TIMEOUT_MS = POLL_WAIT_MS + 4000;
static constexpr unsigned long LEARN_TIMEOUT_MS = 30000;
static constexpr size_t SEEN_REQUEST_BUFFER_SIZE = 16;

// Bộ đệm chống phát lặp ngay cả khi gói ACK bị rớt hoặc nhận trùng requestId
static String seenRequestIds[SEEN_REQUEST_BUFFER_SIZE];
static size_t seenIndex = 0;
static Preferences prefs;

// Giữ chung 1 phiên TLS ấm giữa poll và ACK để tránh handshake ~500-900ms mỗi lệnh
static WiFiClientSecure sharedClient;
static bool tlsConfigured = false;
static unsigned long tlsStartedAt = 0;

static unsigned long currentBackoffMs = POLL_INTERVAL_MS;
static unsigned long lastPollAt = 0;
static unsigned long lastIdleLogAt = 0;
static bool loggedFirstIdlePoll = false;

// Root CA (tùy chọn cho TLS pinning). Nếu muốn kiểm tra chứng chỉ đầy đủ,
// đặt ROOT_CA_PEM thành PEM gốc (ví dụ ISRG Root X1 / GlobalSign) của domain Vercel của bạn.
// Mặc định nếu để nullptr, đặt USE_INSECURE_TLS = 1 chỉ để thử nghiệm nhanh trong mạng tin cậy.
#ifndef USE_INSECURE_TLS
#define USE_INSECURE_TLS 1
#endif
static const char* ROOT_CA_PEM = nullptr;

static void setStatusLed(bool on) {
#if STATUS_LED_PIN >= 0
  digitalWrite(STATUS_LED_PIN, on ? HIGH : LOW);
#else
  (void)on;
#endif
}

static bool hasExecutedRequest(const String& requestId) {
  if (requestId.isEmpty()) return false;
  for (size_t i = 0; i < SEEN_REQUEST_BUFFER_SIZE; i++) {
    if (seenRequestIds[i] == requestId) return true;
  }
  String lastSaved = prefs.getString("last_req", "");
  return lastSaved == requestId;
}

static void markRequestExecuted(const String& requestId) {
  if (requestId.isEmpty()) return;
  seenRequestIds[seenIndex] = requestId;
  seenIndex = (seenIndex + 1) % SEEN_REQUEST_BUFFER_SIZE;
  prefs.putString("last_req", requestId);
}

static void configureTls(WiFiClientSecure& client) {
  if (ROOT_CA_PEM != nullptr) {
    client.setCACert(ROOT_CA_PEM);
  } else if (USE_INSECURE_TLS) {
    client.setInsecure();
  }
  client.setHandshakeTimeout(5);
  client.setTimeout(10);
}

static void ensureSharedTls() {
  if (!tlsConfigured) {
    configureTls(sharedClient);
    tlsConfigured = true;
    tlsStartedAt = millis();
  } else if (!sharedClient.connected() && millis() - tlsStartedAt > 120000) {
    sharedClient.stop();
    configureTls(sharedClient);
    tlsStartedAt = millis();
  }
}

static void resetSharedTls() {
  sharedClient.stop();
  configureTls(sharedClient);
  tlsConfigured = true;
  tlsStartedAt = millis();
}

static void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.printf("[WiFi] Đang kết nối %s...\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false); // Tắt modem sleep để giảm trễ 100-300ms khi nhận lệnh
  WiFi.begin(WIFI_SSID, WIFI_PASSWORD);

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    delay(250);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    Serial.printf("[WiFi] Đã kết nối. IP: %s\n", WiFi.localIP().toString().c_str());
  } else {
    Serial.println("[WiFi] Chưa kết nối được, sẽ thử lại...");
  }
}

// Parse mã NEC dạng "0x01:0x02" (address 16-bit, command 8-bit)
static bool parseNecCode(const char* code, uint16_t& address, uint8_t& command) {
  if (!code) return false;
  const char* colon = strchr(code, ':');
  if (!colon) return false;

  char addrBuf[10] = {0};
  size_t addrLen = colon - code;
  if (addrLen < 3 || addrLen >= sizeof(addrBuf)) return false;
  memcpy(addrBuf, code, addrLen);

  char* endAddr = nullptr;
  char* endCmd = nullptr;
  unsigned long a = strtoul(addrBuf, &endAddr, 16);
  unsigned long c = strtoul(colon + 1, &endCmd, 16);

  if (endAddr == addrBuf || *endAddr != '\0') return false;
  if (endCmd == (colon + 1) || *endCmd != '\0') return false;
  if (a > 0xFFFF || c > 0xFF) return false;

  address = static_cast<uint16_t>(a);
  command = static_cast<uint8_t>(c);
  return true;
}

static bool sendAck(
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  bool ok,
  const char* eventType,
  const String& learnedCode,
  const String& errorMessage
) {
  if (WiFi.status() != WL_CONNECTED) return false;

  unsigned long ackStart = millis();
  ensureSharedTls();

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/hub/commands/" + commandId + "/ack";
  if (!http.begin(sharedClient, url)) {
    Serial.println("[ACK] Không khởi tạo được kết nối HTTP");
    resetSharedTls();
    return false;
  }

  http.setReuse(true);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + HUB_DEVICE_TOKEN);

  JsonDocument doc;
  doc["status"] = ok ? "succeeded" : "failed";
  doc["requestId"] = requestId;

  JsonObject event = doc["event"].to<JsonObject>();
  event["version"] = 1;
  event["deviceId"] = deviceId.isEmpty() ? String("esp32-hub") : deviceId;
  event["requestId"] = requestId;
  event["type"] = eventType;

  if (strcmp(eventType, "ir.learned") == 0 && !learnedCode.isEmpty()) {
    event["code"] = learnedCode;
  } else if (strcmp(eventType, "hub.error") == 0) {
    event["message"] = errorMessage.substring(0, 199);
  }

  if (!ok && !errorMessage.isEmpty()) {
    doc["errorMessage"] = errorMessage.substring(0, 199);
  }

  String body;
  serializeJson(doc, body);

  int httpCode = http.POST(body);
  String resp = (httpCode > 0 && httpCode != 204) ? http.getString() : String();
  http.end();
  if (httpCode <= 0 || httpCode >= 400) {
    resetSharedTls();
  }

  Serial.printf("[ACK] HTTP %d (%lu ms) | %s\n", httpCode, millis() - ackStart, resp.c_str());
  return httpCode >= 200 && httpCode < 300;
}

static void handleIrSend(
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  const char* code
) {
  if (hasExecutedRequest(requestId)) {
    Serial.printf("[IR] Bỏ qua requestId trùng lặp: %s\n", requestId.c_str());
    sendAck(commandId, requestId, deviceId, true, "ir.sent", "", "");
    return;
  }

  uint16_t address = 0;
  uint8_t command = 0;
  if (!parseNecCode(code, address, command)) {
    Serial.printf("[IR] Mã NEC không hợp lệ: %s\n", code ? code : "(null)");
    sendAck(commandId, requestId, deviceId, false, "hub.error", "", "Ma NEC khong hop le");
    return;
  }

  // Đánh dấu TRƯỚC khi ACK để nếu ACK mất mạng vẫn không phát lặp lần 2
  markRequestExecuted(requestId);

  setStatusLed(true);
  IrReceiver.stop(); // Tắt tạm đầu thu để tránh nhiễu khi phát
  IrSender.sendNEC(address, command, 0);
  delay(20);
  IrReceiver.start();
  setStatusLed(false);

  Serial.printf("[IR] Đã phát NEC 0x%04X:0x%02X (req=%s)\n", address, command, requestId.c_str());
  sendAck(commandId, requestId, deviceId, true, "ir.sent", "", "");
}

static void handleIrLearn(
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  unsigned long timeoutMs
) {
  unsigned long effectiveTimeout = min(timeoutMs, LEARN_TIMEOUT_MS);
  if (effectiveTimeout < 3000) effectiveTimeout = 3000;

  Serial.printf("[LEARN] Đang chờ tín hiệu NEC trong %lu ms...\n", effectiveTimeout);
  setStatusLed(true);

  // Xóa dữ liệu cũ trong buffer thu IR
  while (IrReceiver.decode()) {
    IrReceiver.resume();
  }

  unsigned long deadline = millis() + effectiveTimeout;
  bool captured = false;
  String capturedCode;

  while (millis() < deadline) {
    if (IrReceiver.decode()) {
      const auto& data = IrReceiver.decodedIRData;
      bool isRepeat = (data.flags & IRDATA_FLAGS_IS_REPEAT) != 0;

      if (data.protocol == NEC && !isRepeat && data.command <= 255) {
        char buf[20];
        snprintf(buf, sizeof(buf), "0x%04X:0x%02X",
                 (unsigned int)data.address,
                 (unsigned int)data.command);
        capturedCode = String(buf);
        captured = true;
        IrReceiver.resume();
        break;
      }
      Serial.printf("[LEARN] Bỏ qua tín hiệu: protocol=%d (%s) addr=0x%04X cmd=0x%02X repeat=%d\n",
                    (int)data.protocol,
                    getProtocolString(data.protocol),
                    (unsigned int)data.address,
                    (unsigned int)data.command,
                    isRepeat ? 1 : 0);
      IrReceiver.resume();
    }
    delay(20);
  }

  setStatusLed(false);

  if (captured) {
    Serial.printf("[LEARN] Đã học được NEC: %s\n", capturedCode.c_str());
    markRequestExecuted(requestId);
    sendAck(commandId, requestId, deviceId, true, "ir.learned", capturedCode, "");
  } else {
    Serial.println("[LEARN] Hết thời gian chờ không nhận được tín hiệu NEC.");
    sendAck(commandId, requestId, deviceId, false, "hub.error", "", "Het thoi gian hoc tin hieu NEC");
  }
}

static bool loggedFirstAttempt = false;

static void pollNextCommand() {
  if (WiFi.status() != WL_CONNECTED) return;

  if (!loggedFirstAttempt) {
    loggedFirstAttempt = true;
    Serial.printf("[POLL] Đang gọi %s/api/hub/commands/next ...\n", API_BASE_URL);
  }

  ensureSharedTls();

  HTTPClient http;
  String url = String(API_BASE_URL) + "/api/hub/commands/next";
  if (!http.begin(sharedClient, url)) {
    Serial.println("[POLL] Không khởi tạo được kết nối HTTPS.");
    resetSharedTls();
    currentBackoffMs = min(currentBackoffMs * 2, POLL_BACKOFF_MAX_MS);
    return;
  }

  http.setReuse(true);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Authorization", String("Bearer ") + HUB_DEVICE_TOKEN);

  JsonDocument reqBody;
  reqBody["firmwareVersion"] = HUB_FIRMWARE_VERSION;
  reqBody["waitMs"] = POLL_WAIT_MS;
  String body;
  serializeJson(reqBody, body);

  int httpCode = http.POST(body);

  // KHÔNG gọi http.getString() với HTTP 204 hoặc lỗi <= 0 để tránh treo WiFiClientSecure trên ESP32-S3
  if (httpCode == 204) {
    http.end();
    currentBackoffMs = POLL_INTERVAL_MS;
    unsigned long now = millis();
    if (!loggedFirstIdlePoll || now - lastIdleLogAt >= 12000) {
      loggedFirstIdlePoll = true;
      lastIdleLogAt = now;
      Serial.printf("[POLL] OK (204) - giữ kết nối chờ lệnh (heap=%u)\n", ESP.getFreeHeap());
    }
    return;
  }

  if (httpCode != 200) {
    String errBody = (httpCode > 0) ? http.getString() : String(http.errorToString(httpCode));
    http.end();
    resetSharedTls();
    Serial.printf("[POLL] HTTP %d | %s\n", httpCode, errBody.c_str());
    currentBackoffMs = min(currentBackoffMs * 2, POLL_BACKOFF_MAX_MS);
    return;
  }

  String payload = http.getString();
  http.end();

  currentBackoffMs = POLL_INTERVAL_MS;

  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, payload);
  if (err) {
    Serial.printf("[POLL] Lỗi parse JSON: %s\n", err.c_str());
    return;
  }

  JsonObject cmd = doc["command"];
  if (cmd.isNull()) return;

  String commandId = doc["id"].as<String>();
  String requestId = cmd["requestId"].as<String>();
  String deviceId = cmd["deviceId"].as<String>();
  const char* type = cmd["type"].as<const char*>();
  unsigned long learnTimeoutMs = doc["remainingMs"] | LEARN_TIMEOUT_MS;

  if (commandId.isEmpty() || requestId.isEmpty() || !type) {
    Serial.println("[POLL] Gói lệnh thiếu trường bắt buộc.");
    return;
  }

  Serial.printf("[POLL] Nhận lệnh: %s (id=%s)\n", type, commandId.c_str());

  if (strcmp(type, "ir.send") == 0) {
    handleIrSend(commandId, requestId, deviceId, cmd["code"].as<const char*>());
  } else if (strcmp(type, "ir.learn") == 0) {
    handleIrLearn(commandId, requestId, deviceId, learnTimeoutMs);
  } else if (strcmp(type, "hub.status") == 0) {
    markRequestExecuted(requestId);
    sendAck(commandId, requestId, deviceId, true, "hub.online", "", "");
  } else {
    sendAck(commandId, requestId, deviceId, false, "hub.error", "", "Loai lenh khong duoc ho tro");
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== Smart IR Hub (ESP32-S3 HTTP Polling) ===");

#if STATUS_LED_PIN >= 0
  pinMode(STATUS_LED_PIN, OUTPUT);
  setStatusLed(false);
#endif

  prefs.begin("smart-ir-hub", false);

  IrReceiver.begin(IR_RECEIVE_PIN, DISABLE_LED_FEEDBACK);
  IrSender.begin(); // IR_SEND_PIN (GPIO 5) đã định nghĩa trước khi include IRremote.hpp

  Serial.printf("[IR] RX (Receive) GPIO=%d | TX (Send) GPIO=%d\n", IR_RECEIVE_PIN, IR_SEND_PIN);
  connectWiFi();
}

void loop() {
  if (WiFi.status() != WL_CONNECTED) {
    connectWiFi();
    delay(1000);
    return;
  }

  unsigned long now = millis();
  if (now - lastPollAt >= currentBackoffMs) {
    lastPollAt = now;
    pollNextCommand();
  }
  delay(10);
}
