import { z } from "zod"
import { deriveRealtimeTopic, verifyHubBearerToken } from "@/lib/hub-auth"
import { createAdminClient } from "@/lib/supabase/admin"

const querySchema = z.object({
  fw: z.string().trim().min(1).max(60).optional(),
})

export async function GET(request: Request) {
  try {
    const hub = await verifyHubBearerToken(request)
    if (!hub) {
      return Response.json(
        { error: "Token thiết bị không hợp lệ." },
        { status: 401 }
      )
    }

    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
    const publishableKey = (
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    )?.trim()

    if (!supabaseUrl || !publishableKey) {
      return Response.json(
        { error: "Chưa cấu hình biến môi trường Supabase." },
        { status: 500 }
      )
    }

    const url = new URL(request.url)
    const parsedQuery = querySchema.safeParse({
      fw: url.searchParams.get("fw") ?? undefined,
    })

    const supabaseHost = new URL(supabaseUrl).host
    const topic = deriveRealtimeTopic(hub.hubId, hub.tokenHash)
    const nowIso = new Date().toISOString()

    const admin = createAdminClient()
    const updatePayload: { last_seen_at: string; firmware_version?: string } = {
      last_seen_at: nowIso,
    }
    if (parsedQuery.success && parsedQuery.data.fw) {
      updatePayload.firmware_version = parsedQuery.data.fw
    }
    await admin.from("hubs").update(updatePayload).eq("id", hub.hubId)

    return Response.json(
      {
        hubId: hub.hubId,
        hubName: hub.name,
        supabaseHost,
        publishableKey,
        topic,
        serverTimeMs: Date.now(),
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
