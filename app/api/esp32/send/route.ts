import { randomUUID } from "node:crypto"
import { after } from "next/server"
import { z } from "zod"
import { resolveTargetHub } from "@/lib/hub-target"
import { hubCommandSchema } from "@/lib/ir-messages"
import { parseNecCode } from "@/lib/ir-signal"
import { SEND_COMMAND_TTL_MS } from "@/lib/ir-types"
import { pushCommandToHubRealtime } from "@/lib/realtime-push"
import { createClient } from "@/lib/supabase/server"

const uuidOptional = z.string().uuid().optional()

const bodySchema = z.object({
  protocol: z.literal("NEC"),
  code: z.string(),
  deviceId: uuidOptional,
  buttonId: uuidOptional,
  buttonName: z.string().trim().max(40).optional(),
  deviceName: z.string().trim().max(60).optional(),
  hubId: uuidOptional,
})

export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null))
  if (!body.success) {
    return Response.json(
      { error: "Cần mã NEC dạng 0x01:0x02." },
      { status: 400 }
    )
  }

  const parsedSignal = parseNecCode(body.data.code)
  if (!parsedSignal) {
    return Response.json(
      { error: "Cần mã NEC dạng 0x01:0x02." },
      { status: 400 }
    )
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
      hubId: body.data.hubId ?? null,
      deviceId: body.data.deviceId ?? null,
    })

    if (!hub) {
      return Response.json(
        {
          error:
            "Chưa có ESP32 Hub nào. Hãy tạo Hub và dán token vào Arduino trong trang Cài đặt.",
        },
        { status: 409 }
      )
    }

    const requestId = randomUUID()
    const expiresAtMs = Date.now() + SEND_COMMAND_TTL_MS
    const expiresAt = new Date(expiresAtMs).toISOString()

    const commandPayload = hubCommandSchema.parse({
      version: 1,
      deviceId: body.data.deviceId ?? hub.id,
      requestId,
      type: "ir.send",
      code: body.data.code.trim(),
    })

    const { data: command, error } = await supabase
      .from("ir_commands")
      .insert({
        request_id: requestId,
        owner_id: user.id,
        hub_id: hub.id,
        device_id: body.data.deviceId ?? null,
        button_id: body.data.buttonId ?? null,
        type: "ir.send",
        payload: commandPayload,
        status: "pending",
        expires_at: expiresAt,
      })
      .select("id, request_id, status, expires_at")
      .single()

    if (error || !command) {
      return Response.json(
        { error: "Không tạo được lệnh trên Supabase." },
        { status: 500 }
      )
    }

    // Đẩy lệnh qua Realtime REST + ghi nhật ký sau khi trả 202
    const ownerId = user.id
    const hubId = hub.id
    const deviceId = body.data.deviceId ?? null
    const buttonName = body.data.buttonName
    const deviceName = body.data.deviceName
    const code = body.data.code.trim()
    after(async () => {
      await Promise.allSettled([
        pushCommandToHubRealtime({
          hubId,
          commandId: command.id,
          requestId,
          deviceId: deviceId ?? hubId,
          type: "ir.send",
          code,
          expiresAtMs,
        }),
        (async () => {
          const bgClient = await createClient()
          await bgClient.from("activities").insert({
            owner_id: ownerId,
            hub_id: hubId,
            device_id: deviceId,
            command_id: command.id,
            title: buttonName ? `Gửi nút ${buttonName}` : `Gửi mã ${code}`,
            detail: deviceName
              ? `${deviceName} · Đang chờ ESP32`
              : "Đang chờ ESP32",
            status: "pending",
          })
        })(),
      ])
    })

    return Response.json(
      {
        ok: true,
        commandId: command.id,
        requestId: command.request_id,
        status: command.status,
        expiresAt: command.expires_at,
        hubId: hub.id,
        hubName: hub.name,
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
