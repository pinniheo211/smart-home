import { z } from "zod"
import { verifyHubBearerToken } from "@/lib/hub-auth"
import { hubEventSchema } from "@/lib/ir-messages"
import { createAdminClient } from "@/lib/supabase/admin"

const ackSchema = z.object({
  status: z.enum(["succeeded", "failed"]),
  requestId: z.string().min(1).max(80),
  event: hubEventSchema,
  errorMessage: z.string().max(200).optional(),
})

const uuidSchema = z.string().uuid()

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const hub = await verifyHubBearerToken(request)
    if (!hub) {
      return Response.json(
        { error: "Token thiết bị không hợp lệ." },
        { status: 401 }
      )
    }

    const { id } = await context.params
    if (!uuidSchema.safeParse(id).success) {
      return Response.json(
        { error: "ID lệnh không hợp lệ." },
        { status: 400 }
      )
    }

    const parsed = ackSchema.safeParse(await request.json().catch(() => null))
    if (!parsed.success) {
      return Response.json(
        { error: "Payload phản hồi không hợp lệ." },
        { status: 400 }
      )
    }

    const { status, requestId, event, errorMessage } = parsed.data
    if (event.requestId !== requestId) {
      return Response.json(
        { error: "requestId trong event không khớp." },
        { status: 400 }
      )
    }

    const admin = createAdminClient()
    await admin
      .from("hubs")
      .update({ last_seen_at: new Date().toISOString() })
      .eq("id", hub.hubId)

    const { data, error } = await admin.rpc("complete_ir_command", {
      p_hub_id: hub.hubId,
      p_command_id: id,
      p_request_id: requestId,
      p_status: status,
      p_result_event: event,
      p_error_message:
        errorMessage ??
        (event.type === "hub.error" ? event.message : null),
    })

    if (error) {
      return Response.json(
        { error: "Không lưu được kết quả lệnh." },
        { status: 500 }
      )
    }

    let row = Array.isArray(data) ? data[0] : data
    if (!row) {
      return Response.json(
        { error: "Không tìm thấy lệnh thuộc hub này." },
        { status: 404 }
      )
    }

    // Nếu lệnh được đẩy qua Realtime Broadcast (chưa qua /commands/next claim), cập nhật trực tiếp từ pending
    if (row.status === "pending") {
      const resolvedError = (
        errorMessage ?? (event.type === "hub.error" ? event.message : "")
      ).slice(0, 200)
      const isExpired =
        Date.parse(row.expires_at) <= Date.now() && status === "failed"
      const finalStatus = isExpired ? "expired" : status

      const { data: directRow } = await admin
        .from("ir_commands")
        .update({
          status: finalStatus,
          completed_at: new Date().toISOString(),
          result_event: event,
          error_message: resolvedError || null,
          attempt_count: (row.attempt_count ?? 0) + 1,
        })
        .eq("id", id)
        .eq("hub_id", hub.hubId)
        .eq("request_id", requestId)
        .eq("status", "pending")
        .select("*")
        .maybeSingle()

      if (directRow) {
        row = directRow
        await admin
          .from("activities")
          .update({
            status: finalStatus,
            detail:
              finalStatus === "succeeded"
                ? "Đã thực thi"
                : finalStatus === "expired"
                  ? "Hết hạn"
                  : resolvedError || "Thực thi thất bại",
          })
          .eq("command_id", directRow.id)
      }
    }

    return Response.json({
      ok: true,
      id: row.id,
      status: row.status,
      completedAt: row.completed_at,
    })
  } catch {
    return Response.json(
      { error: "Lỗi cấu hình máy chủ." },
      { status: 500 }
    )
  }
}
