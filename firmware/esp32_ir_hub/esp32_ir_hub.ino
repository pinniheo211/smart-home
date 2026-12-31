/*
 * Smart IR Hub - ESP32-S3 Firmware (Supabase Realtime WebSocket + Captive Portal)
 * KHÔNG sử dụng EMQX / MQTT.
 * KHÔNG cần nạp lại code khi đổi Wi-Fi, đổi nhà hoặc đổi tài khoản!
 *
 * Độ trễ điều khiển qua Internet: ~120-250ms (Broadcast đẩy thẳng qua WebSocket,
 * không chờ polling và không đi qua Vercel Function khi bấm nút).
 * Tự dự phòng HTTP polling nếu WebSocket tạm mất kết nối.
 *
 * Thư viện cần cài trong Arduino IDE (Tools -> Manage Libraries):
 *   1. IRremote (bản 4.x - bởi Armin Joachimsmeyer)
 *   2. ArduinoJson (bản 7.x - bởi Benoit Blanchon)
 *   3. WebSockets (bản 2.4+ - bởi Markus Sattler / Links2004)
 *   4. Có sẵn trong core ESP32: WiFi, WiFiClientSecure, HTTPClient, WebServer, DNSServer, Preferences
 *
 * Cách cấu hình (KHÔNG cần sửa code):
 *   - Lần đầu khởi động (chưa có Wi-Fi/Token), hoặc khi GIỮ NÚT BOOT (GPIO 0) 3 giây:
 *     ESP32 tự phát Wi-Fi: SmartIR-Setup-XXXX (không mật khẩu).
 *   - Kết nối điện thoại vào Wi-Fi đó -> mở http://192.168.4.1 (thường tự bật).
 *   - Điền Wi-Fi nhà mới + HUB_DEVICE_TOKEN (lấy trong trang Cài đặt của tài khoản đó) -> Lưu.
 *   - ESP32 tự lưu vào Flash (NVS) và khởi động lại để chạy ngay.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <WebServer.h>
#include <DNSServer.h>
#include <Preferences.h>
#include <ArduinoJson.h>
#include <WebSocketsClient.h>

// Định nghĩa chân GPIO đúng theo phần cứng ESP32-S3 hiện tại (RX=4, TX=5)
#define NO_LED_FEEDBACK_CODE

#ifndef IR_RECEIVE_PIN
#define IR_RECEIVE_PIN 4     // Đầu thu IR (RX_PIN)
#endif

#ifndef IR_SEND_PIN
#define IR_SEND_PIN 5        // Đầu phát IR (TX_PIN)
#endif

#ifndef CONFIG_BUTTON_PIN
#define CONFIG_BUTTON_PIN 0  // Nút BOOT có sẵn trên bo ESP32-S3 (giữ 3s để mở trang cấu hình)
#endif

#ifndef STATUS_LED_PIN
#define STATUS_LED_PIN -1    // Đặt >= 0 nếu muốn nháy LED báo trạng thái (vd: 2 hoặc 48)
#endif

#include <IRremote.hpp>

// Tùy chọn: nếu có file secrets.h hoặc muốn nạp sẵn cấu hình mặc định cho lần đầu tiên
#if __has_include("secrets.h")
#include "secrets.h"
#endif

#ifndef WIFI_SSID
#define WIFI_SSID ""
#endif
#ifndef WIFI_PASSWORD
#define WIFI_PASSWORD ""
#endif
#ifndef API_BASE_URL
#define API_BASE_URL "https://smart-home-one-snowy.vercel.app"
#endif
#ifndef HUB_DEVICE_TOKEN
#define HUB_DEVICE_TOKEN ""
#endif
#ifndef HUB_FIRMWARE_VERSION
#define HUB_FIRMWARE_VERSION "1.2.0-ws-realtime"
#endif

// Chu kỳ hoạt động
static constexpr unsigned long WS_HEARTBEAT_INTERVAL_MS = 25000;   // Giữ kết nối Phoenix WebSocket
static constexpr unsigned long WS_ONLINE_ANNOUNCE_MS = 15000;      // Báo hub.online qua Broadcast
static constexpr unsigned long HTTP_HEARTBEAT_MS = 45000;          // Cập nhật last_seen_at trên Supabase
static constexpr unsigned long HTTP_FALLBACK_POLL_MS = 2500;       // Dự phòng khi WebSocket rớt
static constexpr unsigned long CONFIG_RETRY_MS = 5000;
static constexpr unsigned long HTTP_TIMEOUT_MS = 6000;
static constexpr unsigned long LEARN_TIMEOUT_MS = 30000;
static constexpr unsigned long CONFIG_HOLD_MS = 3000;
static constexpr size_t SEEN_REQUEST_BUFFER_SIZE = 16;

static const char* DEFAULT_API_URL = "https://smart-home-one-snowy.vercel.app";

// Cấu hình lưu bền vững trong NVS Flash
static Preferences cfgPrefs;
static Preferences statePrefs;
static String cfgSsid;
static String cfgPass;
static String cfgApiUrl;
static String cfgToken;

// Thông tin Realtime lấy từ GET /api/hub/config
static String rtHubId;
static String rtSupabaseHost;
static String rtPublishableKey;
static String rtTopic;
static bool rtConfigLoaded = false;
static int64_t serverOffsetMs = 0; // serverTimeMs - millis()

// WebSocket client (Supabase Realtime Phoenix Channels v1.0.0)
static WebSocketsClient wsClient;
static bool wsStarted = false;
static bool wsConnected = false;
static bool wsJoined = false;
static uint32_t wsRefCounter = 1;
static unsigned long lastWsHeartbeatAt = 0;
static unsigned long lastOnlineAnnounceAt = 0;
static unsigned long lastHttpHeartbeatAt = 0;
static unsigned long lastFallbackPollAt = 0;
static unsigned long lastConfigTryAt = 0;

// Trạng thái học tín hiệu IR (non-blocking để không ngắt WebSocket)
static bool learnActive = false;
static bool learnViaWs = false;
static String learnCommandId;
static String learnRequestId;
static String learnDeviceId;
static unsigned long learnDeadlineMs = 0;

// Captive Portal (chỉ chạy khi ở chế độ setup)
static bool setupMode = false;
static WebServer portalServer(80);
static DNSServer dnsServer;
static String apName;
static unsigned long bootBtnPressedAt = 0;
static uint8_t wifiFailCount = 0;

// Bộ đệm chống phát lặp ngay cả khi gói ACK bị rớt hoặc nhận trùng requestId
static String seenRequestIds[SEEN_REQUEST_BUFFER_SIZE];
static size_t seenIndex = 0;

// TLS client cấu hình cho HTTP API (/api/hub/config, heartbeat, fallback)
#ifndef USE_INSECURE_TLS
#define USE_INSECURE_TLS 1
#endif
static const char* ROOT_CA_PEM = nullptr;

static int64_t currentServerMs() {
  return serverOffsetMs + static_cast<int64_t>(millis());
}

static void setStatusLed(bool on) {
#if STATUS_LED_PIN >= 0
  digitalWrite(STATUS_LED_PIN, on ? HIGH : LOW);
#else
  (void)on;
#endif
}

static bool isPlaceholder(const String& value) {
  if (value.isEmpty()) return true;
  if (value == "TEN_WIFI_CUA_BAN") return true;
  if (value == "MAT_KHAU_WIFI_CUA_BAN") return true;
  if (value == "dan_hub_token_irhub_vao_day") return true;
  if (value == "dan_hub_token_tao_tu_trang_cai_dat_vao_day") return true;
  return false;
}

static String normalizeApiUrl(String url) {
  url.trim();
  while (url.endsWith("/")) {
    url.remove(url.length() - 1);
  }
  if (url.isEmpty()) return String(DEFAULT_API_URL);
  return url;
}

static String htmlEscape(const String& input) {
  String out;
  out.reserve(input.length() + 16);
  for (size_t i = 0; i < input.length(); i++) {
    char c = input[i];
    if (c == '&') out += "&amp;";
    else if (c == '<') out += "&lt;";
    else if (c == '>') out += "&gt;";
    else if (c == '"') out += "&quot;";
    else if (c == '\'') out += "&#39;";
    else out += c;
  }
  return out;
}

static void loadConfig() {
  cfgSsid = cfgPrefs.getString("ssid", "");
  cfgPass = cfgPrefs.getString("pass", "");
  cfgApiUrl = cfgPrefs.getString("api", "");
  cfgToken = cfgPrefs.getString("token", "");

  if (isPlaceholder(cfgSsid) && !isPlaceholder(String(WIFI_SSID))) {
    cfgSsid = String(WIFI_SSID);
    cfgPass = isPlaceholder(String(WIFI_PASSWORD)) ? String("") : String(WIFI_PASSWORD);
  }
  if (isPlaceholder(cfgToken) && !isPlaceholder(String(HUB_DEVICE_TOKEN))) {
    cfgToken = String(HUB_DEVICE_TOKEN);
  }
  if (cfgApiUrl.isEmpty()) {
    cfgApiUrl = normalizeApiUrl(String(API_BASE_URL));
  } else {
    cfgApiUrl = normalizeApiUrl(cfgApiUrl);
  }
}

static void saveConfig(const String& ssid, const String& pass, const String& api, const String& token) {
  cfgPrefs.putString("ssid", ssid);
  cfgPrefs.putString("pass", pass);
  cfgPrefs.putString("api", api);
  cfgPrefs.putString("token", token);
  cfgSsid = ssid;
  cfgPass = pass;
  cfgApiUrl = api;
  cfgToken = token;
}

static void clearConfig() {
  cfgPrefs.clear();
  cfgSsid = "";
  cfgPass = "";
  cfgToken = "";
  cfgApiUrl = String(DEFAULT_API_URL);
}

static bool hasValidConfig() {
  return !isPlaceholder(cfgSsid) && !isPlaceholder(cfgToken) && cfgApiUrl.startsWith("http");
}

static String buildSetupPage(const String& statusMsg, bool isError) {
  int n = WiFi.scanNetworks(false, false);
  String options;
  for (int i = 0; i < n && i < 20; i++) {
    String net = WiFi.SSID(i);
    if (net.isEmpty()) continue;
    options += "<option value=\"" + htmlEscape(net) + "\">";
  }
  WiFi.scanDelete();

  String page;
  page.reserve(2800);
  page += F("<!DOCTYPE html><html lang='vi'><head><meta charset='utf-8'>");
  page += F("<meta name='viewport' content='width=device-width,initial-scale=1'>");
  page += F("<title>Cấu hình Smart IR Hub</title><style>");
  page += F("body{margin:0;padding:20px;background:#09090b;color:#f4f4f5;font-family:system-ui,-apple-system,sans-serif}");
  page += F(".card{max-width:420px;margin:0 auto;background:#18181b;border:1px solid #27272a;border-radius:16px;padding:20px}");
  page += F("h1{font-size:20px;margin:0 0 6px}p{font-size:13px;color:#a1a1aa;margin:0 0 16px;line-height:1.45}");
  page += F("label{display:block;font-size:13px;font-weight:600;margin:12px 0 6px}");
  page += F("input{width:100%;box-sizing:border-box;padding:10px 12px;border-radius:10px;border:1px solid #3f3f46;background:#09090b;color:#f4f4f5;font-size:14px}");
  page += F("button{width:100%;margin-top:16px;padding:11px;border:0;border-radius:10px;background:#fafafa;color:#09090b;font-weight:600;font-size:14px;cursor:pointer}");
  page += F(".btn-sec{background:#27272a;color:#e4e4e7;margin-top:10px}");
  page += F(".msg{padding:10px 12px;border-radius:10px;font-size:13px;margin-bottom:12px;border:1px solid}");
  page += F(".ok{background:#052e16;border-color:#15803d;color:#86efac}.err{background:#450a0a;border-color:#b91c1c;color:#fca5a5}");
  page += F(".hint{font-size:12px;color:#71717a;margin-top:4px}");
  page += F("</style></head><body><div class='card'>");
  page += F("<h1>Smart IR Hub</h1><p>Thiết lập Wi-Fi và Token thiết bị để kết nối Realtime tới tài khoản mới mà không cần nạp lại code.</p>");

  if (!statusMsg.isEmpty()) {
    page += String("<div class='msg ") + (isError ? "err" : "ok") + "'>" + htmlEscape(statusMsg) + "</div>";
  }

  page += F("<form method='POST' action='/save'>");
  page += F("<label>Tên Wi-Fi (2.4 GHz)</label>");
  page += "<input name='ssid' list='nets' required maxlength='64' value='" + htmlEscape(cfgSsid) + "' placeholder='Chọn hoặc nhập tên Wi-Fi'>";
  page += "<datalist id='nets'>" + options + "</datalist>";

  page += F("<label>Mật khẩu Wi-Fi</label>");
  page += F("<input name='pass' type='password' maxlength='64' placeholder='");
  page += !cfgSsid.isEmpty() ? F("Để trống nếu giữ mật khẩu Wi-Fi cũ") : F("Nhập mật khẩu Wi-Fi");
  page += F("'>");

  page += F("<label>HUB_DEVICE_TOKEN (lấy từ trang Cài đặt)</label>");
  page += F("<input name='token' type='password' maxlength='200' placeholder='");
  page += !cfgToken.isEmpty() ? F("Để trống nếu giữ token cũ") : F("irhub_...");
  page += F("'>");
  page += F("<div class='hint'>Mỗi tài khoản / nhà dùng 1 Hub Token riêng. Không chia sẻ token ra ngoài.</div>");

  page += F("<label>API_BASE_URL</label>");
  page += "<input name='api' maxlength='200' value='" + htmlEscape(cfgApiUrl) + "' placeholder='https://smart-home-one-snowy.vercel.app'>";

  page += F("<button type='submit'>Lưu &amp; Khởi động lại</button></form>");
  page += F("<form method='POST' action='/reset'><button class='btn-sec' type='submit'>Xóa cấu hình đã lưu</button></form>");
  page += F("</div></body></html>");
  return page;
}

static void handlePortalRoot() {
  portalServer.send(200, "text/html; charset=utf-8", buildSetupPage("", false));
}

static void handlePortalSave() {
  String ssid = portalServer.arg("ssid");
  String pass = portalServer.arg("pass");
  String token = portalServer.arg("token");
  String api = normalizeApiUrl(portalServer.arg("api"));

  ssid.trim();
  token.trim();

  if (ssid.isEmpty()) {
    portalServer.send(400, "text/html; charset=utf-8", buildSetupPage("Vui lòng nhập tên Wi-Fi.", true));
    return;
  }

  if (pass.isEmpty() && ssid == cfgSsid && !cfgPass.isEmpty()) {
    pass = cfgPass;
  }
  if (token.isEmpty()) {
    token = cfgToken;
  }

  if (isPlaceholder(token) || token.length() < 16) {
    portalServer.send(400, "text/html; charset=utf-8",
                      buildSetupPage("Token không hợp lệ. Hãy tạo Hub mới trên web rồi dán mã irhub_...", true));
    return;
  }

  if (!api.startsWith("http://") && !api.startsWith("https://")) {
    portalServer.send(400, "text/html; charset=utf-8",
                      buildSetupPage("API_BASE_URL phải bắt đầu bằng https:// hoặc http://", true));
    return;
  }

  saveConfig(ssid, pass, api, token);

  String okPage = F("<!DOCTYPE html><html lang='vi'><head><meta charset='utf-8'>");
  okPage += F("<meta name='viewport' content='width=device-width,initial-scale=1'>");
  okPage += F("<title>Đã lưu</title><style>body{margin:0;padding:24px;background:#09090b;color:#f4f4f5;font-family:system-ui,sans-serif;text-align:center}");
  okPage += F(".card{max-width:400px;margin:40px auto;background:#18181b;border:1px solid #15803d;border-radius:16px;padding:24px}</style></head><body>");
  okPage += F("<div class='card'><h2>Đã lưu cấu hình!</h2><p>ESP32-S3 đang khởi động lại và kết nối tới Wi-Fi mới. Bạn có thể đóng trang này.</p></div></body></html>");
  portalServer.send(200, "text/html; charset=utf-8", okPage);

  Serial.println("[SETUP] Đã lưu cấu hình mới vào Flash. Đang khởi động lại...");
  delay(1500);
  ESP.restart();
}

static void handlePortalReset() {
  clearConfig();
  portalServer.send(200, "text/html; charset=utf-8",
                    buildSetupPage("Đã xóa toàn bộ cấu hình cũ. Vui lòng nhập Wi-Fi và Token mới.", false));
}

static void handlePortalRedirect() {
  portalServer.sendHeader("Location", "http://192.168.4.1/", true);
  portalServer.send(302, "text/plain", "");
}

static void startSetupPortal(const char* reason) {
  if (setupMode) return;
  setupMode = true;
  learnActive = false;
  if (wsStarted) {
    wsClient.disconnect();
    wsStarted = false;
    wsConnected = false;
    wsJoined = false;
  }

  uint8_t mac[6] = {0};
  WiFi.macAddress(mac);
  char suffix[6];
  snprintf(suffix, sizeof(suffix), "%02X%02X", mac[4], mac[5]);
  apName = String("SmartIR-Setup-") + suffix;

  WiFi.disconnect(true);
  delay(100);
  WiFi.mode(WIFI_AP_STA);
  WiFi.softAP(apName.c_str());

  IPAddress apIP = WiFi.softAPIP();
  dnsServer.start(53, "*", apIP);

  portalServer.on("/", HTTP_GET, handlePortalRoot);
  portalServer.on("/save", HTTP_POST, handlePortalSave);
  portalServer.on("/reset", HTTP_POST, handlePortalReset);
  portalServer.on("/generate_204", HTTP_GET, handlePortalRedirect);
  portalServer.on("/hotspot-detect.html", HTTP_GET, handlePortalRedirect);
  portalServer.onNotFound(handlePortalRedirect);
  portalServer.begin();

  Serial.println("\n=== CHẾ ĐỘ CẤU HÌNH (CAPTIVE PORTAL) ===");
  Serial.printf("Lý do: %s\n", reason);
  Serial.printf("1. Kết nối điện thoại vào Wi-Fi: %s\n", apName.c_str());
  Serial.printf("2. Mở trình duyệt: http://%s\n", apIP.toString().c_str());
  Serial.println("3. Nhập Wi-Fi + HUB_DEVICE_TOKEN mới -> bấm Lưu.");
}

static void checkBootButtonAndSerial() {
  if (digitalRead(CONFIG_BUTTON_PIN) == LOW) {
    if (bootBtnPressedAt == 0) {
      bootBtnPressedAt = millis();
    } else if (!setupMode && millis() - bootBtnPressedAt >= CONFIG_HOLD_MS) {
      startSetupPortal("Đã giữ nút BOOT 3 giây");
    }
  } else {
    bootBtnPressedAt = 0;
  }

  if (Serial.available()) {
    String cmd = Serial.readStringUntil('\n');
    cmd.trim();
    cmd.toLowerCase();
    if (cmd == "reset" || cmd == "setup") {
      startSetupPortal("Lệnh từ Serial Monitor");
    }
  }
}

static bool hasExecutedRequest(const String& requestId) {
  if (requestId.isEmpty()) return false;
  for (size_t i = 0; i < SEEN_REQUEST_BUFFER_SIZE; i++) {
    if (seenRequestIds[i] == requestId) return true;
  }
  String lastSaved = statePrefs.getString("last_req", "");
  return lastSaved == requestId;
}

static void markRequestExecuted(const String& requestId) {
  if (requestId.isEmpty()) return;
  seenRequestIds[seenIndex] = requestId;
  seenIndex = (seenIndex + 1) % SEEN_REQUEST_BUFFER_SIZE;
  statePrefs.putString("last_req", requestId);
}

static void configureTls(WiFiClientSecure& client) {
  if (ROOT_CA_PEM != nullptr) {
    client.setCACert(ROOT_CA_PEM);
  } else if (USE_INSECURE_TLS) {
    client.setInsecure();
  }
  client.setHandshakeTimeout(5);
  client.setTimeout(8);
}

static void connectWiFi() {
  if (WiFi.status() == WL_CONNECTED) return;

  Serial.printf("[WiFi] Đang kết nối %s...\n", cfgSsid.c_str());
  WiFi.mode(WIFI_STA);
  WiFi.setSleep(false);
  WiFi.begin(cfgSsid.c_str(), cfgPass.c_str());

  unsigned long start = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - start < 15000) {
    checkBootButtonAndSerial();
    if (setupMode) return;
    delay(250);
    Serial.print(".");
  }
  Serial.println();

  if (WiFi.status() == WL_CONNECTED) {
    wifiFailCount = 0;
    Serial.printf("[WiFi] Đã kết nối. IP: %s\n", WiFi.localIP().toString().c_str());
  } else {
    wifiFailCount++;
    Serial.println("[WiFi] Chưa kết nối được. Giữ nút BOOT 3 giây để đổi Wi-Fi/Token.");
    if (wifiFailCount >= 3) {
      startSetupPortal("Không kết nối được Wi-Fi sau 3 lần thử");
    }
  }
}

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

// ===== Gửi Broadcast qua Phoenix WebSocket =====
static void sendWsJson(JsonDocument& doc) {
  if (!wsConnected) return;
  String out;
  serializeJson(doc, out);
  wsClient.sendTXT(out);
}

static void sendWsJoin() {
  if (!wsConnected || rtTopic.isEmpty()) return;
  JsonDocument doc;
  doc["topic"] = String("realtime:") + rtTopic;
  doc["event"] = "phx_join";
  doc["ref"] = String(wsRefCounter++);
  doc["join_ref"] = "1";

  JsonObject payload = doc["payload"].to<JsonObject>();
  JsonObject config = payload["config"].to<JsonObject>();
  JsonObject broadcast = config["broadcast"].to<JsonObject>();
  broadcast["ack"] = false;
  broadcast["self"] = false;
  payload["access_token"] = rtPublishableKey;

  sendWsJson(doc);
  Serial.printf("[WS] Đang join kênh realtime:%s ...\n", rtTopic.c_str());
}

static void sendWsHeartbeat() {
  if (!wsConnected) return;
  JsonDocument doc;
  doc["topic"] = "phoenix";
  doc["event"] = "heartbeat";
  doc["payload"].to<JsonObject>();
  doc["ref"] = String(wsRefCounter++);
  sendWsJson(doc);
}

static void sendWsOnline() {
  if (!wsJoined) return;
  JsonDocument doc;
  doc["topic"] = String("realtime:") + rtTopic;
  doc["event"] = "broadcast";
  doc["ref"] = String(wsRefCounter++);

  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["type"] = "broadcast";
  payload["event"] = "hub.online";

  JsonObject data = payload["payload"].to<JsonObject>();
  data["hubId"] = rtHubId;
  data["firmwareVersion"] = HUB_FIRMWARE_VERSION;

  sendWsJson(doc);
}

static void sendWsAck(const String& requestId, bool ok, const String& learnedCode, const String& message, unsigned long execMs) {
  if (!wsJoined) return;
  JsonDocument doc;
  doc["topic"] = String("realtime:") + rtTopic;
  doc["event"] = "broadcast";
  doc["ref"] = String(wsRefCounter++);

  JsonObject payload = doc["payload"].to<JsonObject>();
  payload["type"] = "broadcast";
  payload["event"] = "hub.ack";

  JsonObject data = payload["payload"].to<JsonObject>();
  data["requestId"] = requestId;
  data["ok"] = ok;
  if (!learnedCode.isEmpty()) data["code"] = learnedCode;
  if (!message.isEmpty()) data["message"] = message.substring(0, 199);
  data["execMs"] = execMs;

  sendWsJson(doc);
}

// ===== HTTP API helpers (lấy cấu hình Realtime, heartbeat & dự phòng) =====
static bool fetchRealtimeConfig() {
  if (WiFi.status() != WL_CONNECTED) return false;

  WiFiClientSecure client;
  configureTls(client);
  HTTPClient http;
  String url = cfgApiUrl + "/api/hub/config?fw=" + HUB_FIRMWARE_VERSION;
  if (!http.begin(client, url)) {
    client.stop();
    return false;
  }

  http.setReuse(false);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Authorization", String("Bearer ") + cfgToken);
  http.addHeader("Connection", "close");

  int httpCode = http.GET();
  if (httpCode != 200) {
    String errBody = (httpCode > 0) ? http.getString() : String(http.errorToString(httpCode));
    http.end();
    client.stop();
    Serial.printf("[CFG] Lỗi lấy cấu hình Realtime HTTP %d | %s\n", httpCode, errBody.c_str());
    if (httpCode == 401) {
      Serial.println("[AUTH] Token không hợp lệ. Giữ nút BOOT 3 giây để nhập Token mới.");
    }
    return false;
  }

  String body = http.getString();
  http.end();
  client.stop();

  JsonDocument doc;
  if (deserializeJson(doc, body)) {
    Serial.println("[CFG] JSON cấu hình không hợp lệ.");
    return false;
  }

  rtHubId = doc["hubId"].as<String>();
  rtSupabaseHost = doc["supabaseHost"].as<String>();
  rtPublishableKey = doc["publishableKey"].as<String>();
  rtTopic = doc["topic"].as<String>();
  if (!doc["serverTimeMs"].isNull()) {
    int64_t serverMs = doc["serverTimeMs"].as<int64_t>();
    serverOffsetMs = serverMs - static_cast<int64_t>(millis());
  }

  rtConfigLoaded = !rtSupabaseHost.isEmpty() && !rtPublishableKey.isEmpty() && !rtTopic.isEmpty();
  if (rtConfigLoaded) {
    Serial.printf("[CFG] Đã nhận cấu hình Realtime: host=%s topic=%s\n", rtSupabaseHost.c_str(), rtTopic.c_str());
  }
  return rtConfigLoaded;
}

static void sendHttpHeartbeat() {
  if (WiFi.status() != WL_CONNECTED) return;
  WiFiClientSecure client;
  configureTls(client);
  HTTPClient http;
  String url = cfgApiUrl + "/api/hub/heartbeat";
  if (!http.begin(client, url)) {
    client.stop();
    return;
  }
  http.setReuse(false);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Connection", "close");
  http.addHeader("Authorization", String("Bearer ") + cfgToken);

  JsonDocument req;
  req["firmwareVersion"] = HUB_FIRMWARE_VERSION;
  String body;
  serializeJson(req, body);
  http.POST(body);
  http.end();
  client.stop();
}

static bool sendHttpAck(
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  bool ok,
  const char* eventType,
  const String& learnedCode,
  const String& errorMessage
) {
  if (WiFi.status() != WL_CONNECTED || commandId.isEmpty()) return false;
  WiFiClientSecure client;
  configureTls(client);
  HTTPClient http;
  String url = cfgApiUrl + "/api/hub/commands/" + commandId + "/ack";
  if (!http.begin(client, url)) {
    client.stop();
    return false;
  }
  http.setReuse(false);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Connection", "close");
  http.addHeader("Authorization", String("Bearer ") + cfgToken);

  JsonDocument doc;
  doc["status"] = ok ? "succeeded" : "failed";
  doc["requestId"] = requestId;
  JsonObject event = doc["event"].to<JsonObject>();
  event["version"] = 1;
  event["deviceId"] = deviceId.isEmpty() ? rtHubId : deviceId;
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
  http.end();
  client.stop();
  Serial.printf("[HTTP-ACK] HTTP %d\n", httpCode);
  return httpCode >= 200 && httpCode < 300;
}

// ===== Xử lý lệnh phát / học IR dùng chung cho WebSocket và HTTP fallback =====
static void executeIrSend(
  bool viaWs,
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  const char* code,
  int64_t expiresAtMs
) {
  unsigned long startMs = millis();

  if (expiresAtMs > 0 && currentServerMs() > expiresAtMs) {
    Serial.printf("[IR] Bỏ qua lệnh hết hạn req=%s\n", requestId.c_str());
    if (viaWs) sendWsAck(requestId, false, "", "Lệnh đã hết hạn.", millis() - startMs);
    else sendHttpAck(commandId, requestId, deviceId, false, "hub.error", "", "Lenh da het han");
    return;
  }

  if (hasExecutedRequest(requestId)) {
    Serial.printf("[IR] Bỏ qua requestId trùng lặp: %s\n", requestId.c_str());
    if (viaWs) sendWsAck(requestId, true, "", "", millis() - startMs);
    else sendHttpAck(commandId, requestId, deviceId, true, "ir.sent", "", "");
    return;
  }

  uint16_t address = 0;
  uint8_t command = 0;
  if (!parseNecCode(code, address, command)) {
    Serial.printf("[IR] Mã NEC không hợp lệ: %s\n", code ? code : "(null)");
    if (viaWs) sendWsAck(requestId, false, "", "Mã NEC không hợp lệ.", millis() - startMs);
    else sendHttpAck(commandId, requestId, deviceId, false, "hub.error", "", "Ma NEC khong hop le");
    return;
  }

  // Đánh dấu TRƯỚC khi phát/ACK để chống phát lặp tuyệt đối
  markRequestExecuted(requestId);

  setStatusLed(true);
  IrReceiver.stop();
  IrSender.sendNEC(address, command, 0);
  delay(10);
  IrReceiver.start();
  setStatusLed(false);

  unsigned long elapsed = millis() - startMs;
  Serial.printf("[%s] Đã phát NEC 0x%04X:0x%02X (%lu ms)\n",
                viaWs ? "WS-IR" : "HTTP-IR", address, command, elapsed);

  if (viaWs) {
    sendWsAck(requestId, true, "", "", elapsed);
    // Nếu lệnh được đẩy từ nhánh HTTP (/api/esp32/send) kèm commandId, cập nhật luôn DB
    if (!commandId.isEmpty()) {
      sendHttpAck(commandId, requestId, deviceId, true, "ir.sent", "", "");
    }
  } else {
    sendHttpAck(commandId, requestId, deviceId, true, "ir.sent", "", "");
  }
}

static void startIrLearn(
  bool viaWs,
  const String& commandId,
  const String& requestId,
  const String& deviceId,
  unsigned long timeoutMs
) {
  unsigned long effectiveTimeout = min(timeoutMs, LEARN_TIMEOUT_MS);
  if (effectiveTimeout < 3000) effectiveTimeout = 3000;

  while (IrReceiver.decode()) {
    IrReceiver.resume();
  }

  learnActive = true;
  learnViaWs = viaWs;
  learnCommandId = commandId;
  learnRequestId = requestId;
  learnDeviceId = deviceId;
  learnDeadlineMs = millis() + effectiveTimeout;
  setStatusLed(true);
  Serial.printf("[LEARN] Bắt đầu chờ tín hiệu NEC (%s) trong %lu ms...\n",
                viaWs ? "WS" : "HTTP", effectiveTimeout);
}

static void tickIrLearn() {
  if (!learnActive) return;

  if (millis() >= learnDeadlineMs) {
    learnActive = false;
    setStatusLed(false);
    Serial.println("[LEARN] Hết thời gian chờ tín hiệu NEC.");
    if (learnViaWs) {
      sendWsAck(learnRequestId, false, "", "Hết thời gian chờ học tín hiệu NEC.", 0);
      if (!learnCommandId.isEmpty()) {
        sendHttpAck(learnCommandId, learnRequestId, learnDeviceId, false, "hub.error", "", "Het thoi gian hoc tin hieu NEC");
      }
    } else {
      sendHttpAck(learnCommandId, learnRequestId, learnDeviceId, false, "hub.error", "", "Het thoi gian hoc tin hieu NEC");
    }
    return;
  }

  if (IrReceiver.decode()) {
    const auto& data = IrReceiver.decodedIRData;
    bool isRepeat = (data.flags & IRDATA_FLAGS_IS_REPEAT) != 0;

    if (data.protocol == NEC && !isRepeat && data.command <= 255) {
      char buf[20];
      snprintf(buf, sizeof(buf), "0x%04X:0x%02X",
               (unsigned int)data.address,
               (unsigned int)data.command);
      String captured = String(buf);
      IrReceiver.resume();

      learnActive = false;
      setStatusLed(false);
      markRequestExecuted(learnRequestId);
      Serial.printf("[LEARN] Đã học được NEC: %s\n", captured.c_str());

      if (learnViaWs) {
        sendWsAck(learnRequestId, true, captured, "", 0);
        if (!learnCommandId.isEmpty()) {
          sendHttpAck(learnCommandId, learnRequestId, learnDeviceId, true, "ir.learned", captured, "");
        }
      } else {
        sendHttpAck(learnCommandId, learnRequestId, learnDeviceId, true, "ir.learned", captured, "");
      }
      return;
    }

    Serial.printf("[LEARN] Bỏ qua: protocol=%d (%s) addr=0x%04X cmd=0x%02X repeat=%d\n",
                  (int)data.protocol,
                  getProtocolString(data.protocol),
                  (unsigned int)data.address,
                  (unsigned int)data.command,
                  isRepeat ? 1 : 0);
    IrReceiver.resume();
  }
}

static void handleWsMessage(uint8_t* raw, size_t length) {
  JsonDocument doc;
  if (deserializeJson(doc, raw, length)) return;

  const char* event = doc["event"].as<const char*>();
  if (!event) return;

  if (strcmp(event, "phx_reply") == 0) {
    const char* status = doc["payload"]["status"].as<const char*>();
    String topic = doc["topic"].as<String>();
    if (status && strcmp(status, "ok") == 0 && topic == (String("realtime:") + rtTopic)) {
      if (!wsJoined) {
        wsJoined = true;
        lastOnlineAnnounceAt = millis();
        sendWsOnline();
        Serial.println("[WS] Đã sẵn sàng Realtime Broadcast (điều khiển tức thì)!");
      }
    }
    return;
  }

  if (strcmp(event, "broadcast") == 0) {
    const char* innerEvent = doc["payload"]["event"].as<const char*>();
    if (!innerEvent) return;

    // Web vừa mở gửi hub.ping -> trả lời hub.online ngay lập tức (~100ms)
    if (strcmp(innerEvent, "hub.ping") == 0) {
      lastOnlineAnnounceAt = millis();
      sendWsOnline();
      return;
    }

    if (strcmp(innerEvent, "cmd") != 0) return;

    JsonObject data = doc["payload"]["payload"];
    if (data.isNull()) return;

    const char* type = data["type"].as<const char*>();
    String requestId = data["requestId"].as<String>();
    String deviceId = data["deviceId"].as<String>();
    int64_t expiresAtMs = data["expiresAtMs"].isNull() ? 0 : data["expiresAtMs"].as<int64_t>();
    if (!type || requestId.isEmpty()) return;

    String commandId = data["commandId"].isNull() ? String("") : data["commandId"].as<String>();
    if (strcmp(type, "ir.send") == 0) {
      executeIrSend(true, commandId, requestId, deviceId, data["code"].as<const char*>(), expiresAtMs);
    } else if (strcmp(type, "ir.learn") == 0) {
      unsigned long timeoutMs = LEARN_TIMEOUT_MS;
      if (expiresAtMs > 0) {
        int64_t rem = expiresAtMs - currentServerMs();
        if (rem <= 0) {
          sendWsAck(requestId, false, "", "Lệnh học đã hết hạn.", 0);
          return;
        }
        timeoutMs = min(static_cast<unsigned long>(rem), LEARN_TIMEOUT_MS);
      }
      startIrLearn(true, commandId, requestId, deviceId, timeoutMs);
    }
  }
}

static void onWebSocketEvent(WStype_t type, uint8_t* payload, size_t length) {
  switch (type) {
    case WStype_DISCONNECTED:
      if (wsConnected || wsJoined) {
        Serial.println("[WS] Mất kết nối Realtime, đang tự kết nối lại...");
      }
      wsConnected = false;
      wsJoined = false;
      break;
    case WStype_CONNECTED:
      wsConnected = true;
      wsJoined = false;
      lastWsHeartbeatAt = millis();
      Serial.println("[WS] Đã mở WebSocket tới Supabase Realtime!");
      sendWsJoin();
      break;
    case WStype_TEXT:
      handleWsMessage(payload, length);
      break;
    default:
      break;
  }
}

static void startRealtimeSocket() {
  if (!rtConfigLoaded || wsStarted) return;
  String path = String("/realtime/v1/websocket?apikey=") + rtPublishableKey + "&vsn=1.0.0";
  Serial.printf("[WS] Đang kết nối wss://%s:443/realtime/v1/websocket ...\n", rtSupabaseHost.c_str());
  wsClient.beginSSL(rtSupabaseHost.c_str(), 443, path.c_str());
  wsClient.onEvent(onWebSocketEvent);
  wsClient.setReconnectInterval(3000);
  wsStarted = true;
}

// Dự phòng HTTP polling chỉ chạy khi WebSocket chưa sẵn sàng
static void fallbackHttpPoll() {
  if (WiFi.status() != WL_CONNECTED || learnActive) return;

  WiFiClientSecure client;
  configureTls(client);
  HTTPClient http;
  String url = cfgApiUrl + "/api/hub/commands/next";
  if (!http.begin(client, url)) {
    client.stop();
    return;
  }

  http.setReuse(false);
  http.setTimeout(HTTP_TIMEOUT_MS);
  http.addHeader("Content-Type", "application/json");
  http.addHeader("Connection", "close");
  http.addHeader("Authorization", String("Bearer ") + cfgToken);

  JsonDocument req;
  req["firmwareVersion"] = HUB_FIRMWARE_VERSION;
  req["waitMs"] = 0; // Chỉ lấy nhanh khi đang fallback
  String body;
  serializeJson(req, body);

  int httpCode = http.POST(body);
  if (httpCode != 200) {
    http.end();
    client.stop();
    return;
  }

  String payload = http.getString();
  http.end();
  client.stop();

  JsonDocument doc;
  if (deserializeJson(doc, payload)) return;
  JsonObject cmd = doc["command"];
  if (cmd.isNull()) return;

  String commandId = doc["id"].as<String>();
  String requestId = cmd["requestId"].as<String>();
  String deviceId = cmd["deviceId"].as<String>();
  const char* type = cmd["type"].as<const char*>();
  unsigned long remainingMs = doc["remainingMs"] | LEARN_TIMEOUT_MS;
  if (commandId.isEmpty() || requestId.isEmpty() || !type) return;

  if (strcmp(type, "ir.send") == 0) {
    executeIrSend(false, commandId, requestId, deviceId, cmd["code"].as<const char*>(), 0);
  } else if (strcmp(type, "ir.learn") == 0) {
    startIrLearn(false, commandId, requestId, deviceId, remainingMs);
  } else if (strcmp(type, "hub.status") == 0) {
    markRequestExecuted(requestId);
    sendHttpAck(commandId, requestId, deviceId, true, "hub.online", "", "");
  }
}

void setup() {
  Serial.begin(115200);
  delay(300);
  Serial.println("\n=== Smart IR Hub v1.2.0 (Realtime WebSocket + Captive Portal) ===");

  pinMode(CONFIG_BUTTON_PIN, INPUT_PULLUP);
#if STATUS_LED_PIN >= 0
  pinMode(STATUS_LED_PIN, OUTPUT);
  setStatusLed(false);
#endif

  cfgPrefs.begin("smart-ir-cfg", false);
  statePrefs.begin("smart-ir-hub", false);
  loadConfig();

  IrReceiver.begin(IR_RECEIVE_PIN, DISABLE_LED_FEEDBACK);
  IrSender.begin(); // IR_SEND_PIN (GPIO 5) đã định nghĩa trước khi include IRremote.hpp

  Serial.printf("[IR] RX=%d | TX=%d | BOOT=%d\n", IR_RECEIVE_PIN, IR_SEND_PIN, CONFIG_BUTTON_PIN);

  if (!hasValidConfig()) {
    startSetupPortal("Chưa có cấu hình Wi-Fi hoặc Token");
    return;
  }

  Serial.printf("[CFG] API: %s | Wi-Fi: %s\n", cfgApiUrl.c_str(), cfgSsid.c_str());
  Serial.println("[INFO] Giữ nút BOOT 3 giây (hoặc gõ 'reset' trên Serial) để đổi Wi-Fi / tài khoản.");
  connectWiFi();
}

void loop() {
  checkBootButtonAndSerial();

  if (setupMode) {
    dnsServer.processNextRequest();
    portalServer.handleClient();
    delay(5);
    return;
  }

  if (WiFi.status() != WL_CONNECTED) {
    wsConnected = false;
    wsJoined = false;
    connectWiFi();
    delay(500);
    return;
  }

  unsigned long now = millis();

  // 1) Lấy thông tin kênh Supabase Realtime từ API một lần (tự thử lại nếu lỗi mạng)
  if (!rtConfigLoaded) {
    if (now - lastConfigTryAt >= CONFIG_RETRY_MS) {
      lastConfigTryAt = now;
      if (fetchRealtimeConfig()) {
        startRealtimeSocket();
        lastHttpHeartbeatAt = now;
      }
    }
    delay(20);
    return;
  }

  // 2) Bơm vòng lặp WebSocket liên tục để nhận lệnh ngay tức thì
  if (wsStarted) {
    wsClient.loop();
  }

  // 3) Xử lý học tín hiệu IR (non-blocking)
  tickIrLearn();

  // 4) Phoenix heartbeat & báo hub.online qua WebSocket
  if (wsConnected && now - lastWsHeartbeatAt >= WS_HEARTBEAT_INTERVAL_MS) {
    lastWsHeartbeatAt = now;
    sendWsHeartbeat();
  }
  if (wsJoined && now - lastOnlineAnnounceAt >= WS_ONLINE_ANNOUNCE_MS) {
    lastOnlineAnnounceAt = now;
    sendWsOnline();
  }

  // 5) Cập nhật last_seen_at lên Supabase định kỳ khi WS đang sống (45s/lần, rất tiết kiệm Vercel)
  if (wsJoined && !learnActive && now - lastHttpHeartbeatAt >= HTTP_HEARTBEAT_MS) {
    lastHttpHeartbeatAt = now;
    sendHttpHeartbeat();
  }

  // 6) Tự dự phòng về HTTP polling nếu WebSocket chưa sẵn sàng
  if (!wsJoined && !learnActive && now - lastFallbackPollAt >= HTTP_FALLBACK_POLL_MS) {
    lastFallbackPollAt = now;
    fallbackHttpPoll();
  }
}
