import { deriveRealtimeTopic } from "@/lib/hub-auth"
import { isHubOnline } from "@/lib/ir-types"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const { data: hubs, error } = await supabase
      .from("hubs")
      .select("id, name, firmware_version, last_seen_at")
      .eq("owner_id", user.id)
      .order("last_seen_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: true })

    if (error) {
      return Response.json(
        { error: "Không tải được danh sách Hub." },
        { status: 500 }
      )
    }

    if (!hubs || hubs.length === 0) {
      return Response.json(
        { channels: [] },
        { headers: { "Cache-Control": "no-store" } }
      )
    }

    // Chỉ lấy token_hash phía server để suy ra tên kênh HMAC, tuyệt đối không trả token_hash ra client
    const admin = createAdminClient()
    const hubIds = hubs.map(h => h.id)
    const { data: secrets, error: secretError } = await admin
      .from("hub_secrets")
      .select("hub_id, token_hash")
      .in("hub_id", hubIds)

    if (secretError) {
      return Response.json(
        { error: "Không khởi tạo được kênh Realtime." },
        { status: 500 }
      )
    }

    const hashByHubId = new Map<string, string>()
    for (const s of secrets ?? []) {
      hashByHubId.set(s.hub_id, s.token_hash)
    }

    const channels = hubs
      .map(hub => {
        const tokenHash = hashByHubId.get(hub.id)
        if (!tokenHash) return null
        return {
          hubId: hub.id,
          name: hub.name,
          topic: deriveRealtimeTopic(hub.id, tokenHash),
          firmwareVersion: hub.firmware_version,
          lastSeenAt: hub.last_seen_at,
          online: isHubOnline(hub.last_seen_at),
        }
      })
      .filter((item): item is NonNullable<typeof item> => item !== null)

    return Response.json(
      { channels },
      { headers: { "Cache-Control": "no-store" } }
    )
  } catch {
    return Response.json(
      { error: "Chưa cấu hình biến môi trường Supabase." },
      { status: 503 }
    )
  }
}
