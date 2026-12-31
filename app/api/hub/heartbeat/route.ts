import { z } from "zod"
import { verifyHubBearerToken } from "@/lib/hub-auth"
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

    const updatePayload: {
      last_seen_at: string
      firmware_version?: string
    } = { last_seen_at: new Date().toISOString() }

    if (parsed.success && parsed.data.firmwareVersion) {
      updatePayload.firmware_version = parsed.data.firmwareVersion
    }

    const { error } = await admin
      .from("hubs")
      .update(updatePayload)
      .eq("id", hub.hubId)

    if (error) {
      return Response.json(
        { error: "Không cập nhật được trạng thái hub." },
        { status: 500 }
      )
    }

    return Response.json({
      ok: true,
      hubId: hub.hubId,
      serverTime: updatePayload.last_seen_at,
    })
  } catch {
    return Response.json(
      { error: "Lỗi cấu hình máy chủ." },
      { status: 500 }
    )
  }
}
