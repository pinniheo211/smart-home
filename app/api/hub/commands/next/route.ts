import { z } from "zod"
import { verifyHubBearerToken } from "@/lib/hub-auth"
import { hubCommandSchema } from "@/lib/ir-messages"
import { createAdminClient } from "@/lib/supabase/admin"

const bodySchema = z.object({
  firmwareVersion: z.string().trim().min(1).max(60).optional(),
})

export async function POST(request: Request) {
  try {
    const hub = await verifyHubBearerToken(request)
    if (!hub) {
      return Response.json(
        { error: "Token thiết bị không hợp lệ." },
        { status: 401 }
      )
    }

    const parsed = bodySchema.safeParse(await request.json().catch(() => ({})))
    const admin = createAdminClient()
    const nowIso = new Date().toISOString()

    // Cập nhật last_seen_at ngay trong mỗi lượt poll để không tốn thêm request heartbeat
    const hubUpdate: { last_seen_at: string; firmware_version?: string } = {
      last_seen_at: nowIso,
    }
    if (parsed.success && parsed.data.firmwareVersion) {
      hubUpdate.firmware_version = parsed.data.firmwareVersion
    }
    await admin.from("hubs").update(hubUpdate).eq("id", hub.hubId)

    // Claim nguyên tử: hết hạn lệnh cũ + lấy đúng 1 lệnh pending còn hạn
    const { data, error } = await admin.rpc("claim_next_ir_command", {
      p_hub_id: hub.hubId,
    })

    if (error) {
      return Response.json(
        { error: "Không đọc được hàng đợi lệnh." },
        { status: 500 }
      )
    }

    const row = Array.isArray(data) ? data[0] : data
    if (!row) {
      return new Response(null, { status: 204 })
    }

    const command = hubCommandSchema.safeParse(row.payload)
    if (!command.success) {
      await admin.rpc("complete_ir_command", {
        p_hub_id: hub.hubId,
        p_command_id: row.id,
        p_request_id: row.request_id,
        p_status: "failed",
        p_result_event: {
          version: 1,
          deviceId: row.device_id ?? hub.hubId,
          requestId: row.request_id,
          type: "hub.error",
          message: "Gói lệnh không hợp lệ trên máy chủ.",
        },
        p_error_message: "Gói lệnh không hợp lệ trên máy chủ.",
      })
      return new Response(null, { status: 204 })
    }

    const expiresAtMs = Date.parse(row.expires_at)
    const remainingMs = Math.max(0, expiresAtMs - Date.now())

    return Response.json({
      id: row.id,
      command: command.data,
      expiresAt: row.expires_at,
      remainingMs,
    })
  } catch {
    return Response.json(
      { error: "Lỗi cấu hình máy chủ." },
      { status: 500 }
    )
  }
}
