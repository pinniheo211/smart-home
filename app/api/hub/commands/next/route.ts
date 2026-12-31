import { after } from "next/server"
import { z } from "zod"
import { verifyHubBearerToken } from "@/lib/hub-auth"
import { hubCommandSchema } from "@/lib/ir-messages"
import { createAdminClient } from "@/lib/supabase/admin"

const MAX_WAIT_MS = 7000
const POLL_STEP_MS = 150

const bodySchema = z.object({
  firmwareVersion: z.string().trim().min(1).max(60).optional(),
  waitMs: z.number().int().min(0).max(MAX_WAIT_MS).optional(),
})

function sleep(ms: number, signal: AbortSignal) {
  return new Promise<void>(resolve => {
    if (signal.aborted) {
      resolve()
      return
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort)
      resolve()
    }, ms)
    function onAbort() {
      clearTimeout(timer)
      resolve()
    }
    signal.addEventListener("abort", onAbort, { once: true })
  })
}

async function claimNext(
  admin: ReturnType<typeof createAdminClient>,
  hubId: string
) {
  const { data, error } = await admin.rpc("claim_next_ir_command", {
    p_hub_id: hubId,
  })
  if (error) return { row: null, error }
  const row = Array.isArray(data) ? data[0] : data
  return { row: row ?? null, error: null }
}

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
    const firmwareVersion = parsed.success
      ? parsed.data.firmwareVersion
      : undefined
    const waitMs = parsed.success ? (parsed.data.waitMs ?? 0) : 0

    // Cập nhật last_seen_at không chặn phản hồi lệnh
    after(async () => {
      try {
        const bgAdmin = createAdminClient()
        const hubUpdate: { last_seen_at: string; firmware_version?: string } = {
          last_seen_at: nowIso,
        }
        if (firmwareVersion) hubUpdate.firmware_version = firmwareVersion
        await bgAdmin.from("hubs").update(hubUpdate).eq("id", hub.hubId)
      } catch {
        // Best-effort heartbeat
      }
    })

    // Kiểm tra và claim ngay lập tức ở lượt đầu (đồng thời dọn lệnh hết hạn)
    const initial = await claimNext(admin, hub.hubId)
    let row = initial.row
    if (initial.error) {
      return Response.json(
        { error: "Không đọc được hàng đợi lệnh." },
        { status: 500 }
      )
    }

    // Nếu firmware hỗ trợ short long-poll (waitMs > 0), giữ kết nối chờ lệnh mới
    // Dùng truy vấn chỉ đọc trên partial index idx_ir_commands_pending_hub để rất nhẹ DB
    if (!row && waitMs > 0) {
      const deadline = Date.now() + waitMs
      while (Date.now() < deadline && !request.signal.aborted) {
        await sleep(POLL_STEP_MS, request.signal)
        if (request.signal.aborted) break

        const { data: pending } = await admin
          .from("ir_commands")
          .select("id")
          .eq("hub_id", hub.hubId)
          .eq("status", "pending")
          .gt("expires_at", new Date().toISOString())
          .limit(1)
          .maybeSingle()

        if (pending?.id) {
          const claimed = await claimNext(admin, hub.hubId)
          if (claimed.error) {
            return Response.json(
              { error: "Không đọc được hàng đợi lệnh." },
              { status: 500 }
            )
          }
          if (claimed.row) {
            row = claimed.row
            break
          }
        }
      }
    }

    if (!row) {
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      })
    }

    const command = hubCommandSchema.safeParse(row.payload)
    if (!command.success) {
      console.error(
        "[hub/commands/next] Invalid command payload:",
        row.id,
        command.error.issues
      )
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
      return new Response(null, {
        status: 204,
        headers: { "Cache-Control": "no-store" },
      })
    }

    const expiresAtMs = Date.parse(row.expires_at)
    const remainingMs = Math.max(0, expiresAtMs - Date.now())

    return Response.json(
      {
        id: row.id,
        command: command.data,
        expiresAt: row.expires_at,
        remainingMs,
      },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch {
    return Response.json(
      { error: "Lỗi cấu hình máy chủ." },
      { status: 500 }
    )
  }
}
