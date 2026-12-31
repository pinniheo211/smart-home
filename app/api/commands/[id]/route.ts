import { z } from "zod"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const uuidSchema = z.string().uuid()

export async function GET(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const { id } = await context.params
    if (!uuidSchema.safeParse(id).success) {
      return Response.json({ error: "ID lệnh không hợp lệ." }, { status: 400 })
    }

    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()
    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const { data: command, error } = await supabase
      .from("ir_commands")
      .select(
        "id, request_id, hub_id, device_id, type, status, expires_at, completed_at, result_event, error_message, created_at"
      )
      .eq("id", id)
      .eq("owner_id", user.id)
      .maybeSingle()

    if (error) {
      return Response.json(
        { error: "Không đọc được trạng thái lệnh." },
        { status: 500 }
      )
    }
    if (!command) {
      return Response.json({ error: "Không tìm thấy lệnh." }, { status: 404 })
    }

    // Nếu lệnh đã quá hạn nhưng ESP32 chưa kịp poll để RPC đánh dấu expired, cập nhật luôn
    if (
      (command.status === "pending" || command.status === "claimed") &&
      Date.parse(command.expires_at) <= Date.now()
    ) {
      const admin = createAdminClient()
      const { data: expired } = await admin
        .from("ir_commands")
        .update({
          status: "expired",
          completed_at: new Date().toISOString(),
          error_message:
            command.error_message ?? "Hết thời gian chờ phản hồi từ ESP32.",
        })
        .eq("id", command.id)
        .eq("owner_id", user.id)
        .in("status", ["pending", "claimed"])
        .select(
          "id, request_id, hub_id, device_id, type, status, expires_at, completed_at, result_event, error_message, created_at"
        )
        .maybeSingle()

      if (expired) {
        await admin
          .from("activities")
          .update({ status: "expired", detail: "Hết hạn chờ ESP32" })
          .eq("command_id", command.id)
          .eq("owner_id", user.id)
          .eq("status", "pending")
        return Response.json(expired)
      }
    }

    return Response.json(command)
  } catch {
    return Response.json(
      { error: "Không đọc được trạng thái lệnh." },
      { status: 500 }
    )
  }
}
