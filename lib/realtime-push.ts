import "server-only"
import { deriveRealtimeTopic } from "@/lib/hub-auth"
import { createAdminClient } from "@/lib/supabase/admin"

/**
 * Đẩy 1 gói Broadcast qua Supabase Realtime REST API (không cần mở WebSocket trên serverless).
 * Dùng khi web rơi về nhánh HTTP (/api/esp32/send) nhưng ESP32 đang giữ kết nối WebSocket.
 */
export async function pushCommandToHubRealtime(params: {
  hubId: string
  commandId: string
  requestId: string
  deviceId: string
  type: "ir.send" | "ir.learn"
  code?: string
  expiresAtMs: number
}) {
  try {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
    if (!supabaseUrl || !serviceKey) return

    const admin = createAdminClient()
    const { data: secret } = await admin
      .from("hub_secrets")
      .select("token_hash")
      .eq("hub_id", params.hubId)
      .maybeSingle()

    if (!secret?.token_hash) return

    const topic = deriveRealtimeTopic(params.hubId, secret.token_hash)
    const endpoint = `${supabaseUrl.replace(/\/$/, "")}/realtime/v1/api/broadcast`

    await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
      },
      body: JSON.stringify({
        messages: [
          {
            topic,
            event: "cmd",
            payload: {
              version: 1,
              type: params.type,
              commandId: params.commandId,
              requestId: params.requestId,
              deviceId: params.deviceId,
              ...(params.code ? { code: params.code } : {}),
              expiresAtMs: params.expiresAtMs,
            },
          },
        ],
      }),
      signal: AbortSignal.timeout(2500),
    })
  } catch {
    // Best-effort push; nếu thất bại ESP32 vẫn nhận qua HTTP fallback khi WS rớt
  }
}
