import { randomUUID } from "node:crypto"
import { after } from "next/server"
import { z } from "zod"
import { resolveTargetHub } from "@/lib/hub-target"
import { hubCommandSchema, hubEventSchema } from "@/lib/ir-messages"
import { necCodeSchema } from "@/lib/ir-signal"
import { LEARN_COMMAND_TTL_MS } from "@/lib/ir-types"
import { pushCommandToHubRealtime } from "@/lib/realtime-push"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const postBodySchema = z.object({
  deviceId: z.string().uuid().optional(),
  hubId: z.string().uuid().optional(),
})

const uuidSchema = z.string().uuid()

export async function POST(request: Request) {
  const parsed = postBodySchema.safeParse(
    await request.json().catch(() => ({}))
  )
  if (!parsed.success) {
    return Response.json({ error: "Dữ liệu không hợp lệ." }, { status: 400 })
  }

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const hub = await resolveTargetHub(supabase, user.id, {
      hubId: parsed.data.hubId ?? null,
      deviceId: parsed.data.deviceId ?? null,
    })

    if (!hub) {
      return Response.json(
        {
          error:
            "Chưa có ESP32 Hub nào. Hãy tạo Hub trong trang Cài đặt trước khi học lệnh.",
        },
        { status: 409 }
      )
    }

    const requestId = randomUUID()
    const expiresAtMs = Date.now() + LEARN_COMMAND_TTL_MS
    const expiresAt = new Date(expiresAtMs).toISOString()

    const commandPayload = hubCommandSchema.parse({
      version: 1,
      deviceId: parsed.data.deviceId ?? hub.id,
      requestId,
      type: "ir.learn",
    })

    const { data: command, error } = await supabase
      .from("ir_commands")
      .insert({
        request_id: requestId,
        owner_id: user.id,
        hub_id: hub.id,
        device_id: parsed.data.deviceId ?? null,
        type: "ir.learn",
        payload: commandPayload,
        status: "pending",
        expires_at: expiresAt,
      })
      .select("id, request_id, status, expires_at")
      .single()

    if (error || !command) {
      return Response.json(
        { error: "Không tạo được lệnh học trên Supabase." },
        { status: 500 }
      )
    }

    await supabase.from("activities").insert({
      owner_id: user.id,
      hub_id: hub.id,
      device_id: parsed.data.deviceId ?? null,
      command_id: command.id,
      title: "Học tín hiệu IR",
      detail: `${hub.name} · Đang chờ tín hiệu`,
      status: "pending",
    })

    const targetDeviceId = parsed.data.deviceId ?? hub.id
    after(async () => {
      await pushCommandToHubRealtime({
        hubId: hub.id,
        commandId: command.id,
        requestId,
        deviceId: targetDeviceId,
        type: "ir.learn",
        expiresAtMs,
      })
    })

    return Response.json(
      {
        ok: true,
        commandId: command.id,
        requestId: command.request_id,
        status: command.status,
        expiresAt: command.expires_at,
      },
      { status: 202 }
    )
  } catch {
    return Response.json(
      { error: "Chưa cấu hình hoặc mất kết nối Supabase." },
      { status: 503 }
    )
  }
}

export async function GET(request: Request) {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const { searchParams } = new URL(request.url)
    const commandId = searchParams.get("commandId")

    let query = supabase
      .from("ir_commands")
      .select("id, status, expires_at, result_event, error_message")
      .eq("owner_id", user.id)
      .eq("type", "ir.learn")

    if (commandId) {
      if (!uuidSchema.safeParse(commandId).success) {
        return Response.json(
          { error: "commandId không hợp lệ." },
          { status: 400 }
        )
      }
      query = query.eq("id", commandId)
    } else {
      query = query.order("created_at", { ascending: false }).limit(1)
    }

    const { data, error } = await query.maybeSingle()
    if (error) {
      return Response.json(
        { error: "Không đọc được trạng thái học." },
        { status: 500 }
      )
    }

    if (!data) {
      return Response.json({ state: "idle" })
    }

    // Kiểm tra quá hạn ở server nếu ESP32 chưa kịp trả lời
    if (
      (data.status === "pending" || data.status === "claimed") &&
      Date.parse(data.expires_at) <= Date.now()
    ) {
      const admin = createAdminClient()
      await admin
        .from("ir_commands")
        .update({
          status: "expired",
          completed_at: new Date().toISOString(),
          error_message: "Hết thời gian chờ học tín hiệu từ ESP32.",
        })
        .eq("id", data.id)
        .eq("owner_id", user.id)
        .in("status", ["pending", "claimed"])

      await admin
        .from("activities")
        .update({
          status: "expired",
          detail: "Hết thời gian chờ học tín hiệu",
        })
        .eq("command_id", data.id)
        .eq("owner_id", user.id)
        .eq("status", "pending")

      return Response.json({
        state: "expired",
        commandId: data.id,
        error: "Hết thời gian chờ học tín hiệu. Hãy thử lại.",
      })
    }

    if (data.status === "succeeded") {
      const parsedEvent = hubEventSchema.safeParse(data.result_event)
      if (
        parsedEvent.success &&
        parsedEvent.data.type === "ir.learned" &&
        necCodeSchema.safeParse(parsedEvent.data.code).success
      ) {
        return Response.json({
          state: "captured",
          commandId: data.id,
          code: parsedEvent.data.code,
        })
      }
      return Response.json({
        state: "failed",
        commandId: data.id,
        error: "Tín hiệu học được không đúng định dạng NEC.",
      })
    }

    if (data.status === "failed") {
      return Response.json({
        state: "failed",
        commandId: data.id,
        error: data.error_message ?? "Học tín hiệu thất bại.",
      })
    }

    if (data.status === "expired") {
      return Response.json({
        state: "expired",
        commandId: data.id,
        error: data.error_message ?? "Hết thời gian chờ học tín hiệu.",
      })
    }

    return Response.json({
      state: "waiting",
      commandId: data.id,
      status: data.status,
    })
  } catch {
    return Response.json(
      { error: "Không đọc được trạng thái học." },
      { status: 503 }
    )
  }
}
