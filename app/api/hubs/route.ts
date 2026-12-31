import { z } from "zod"
import { generateHubToken, hashHubToken } from "@/lib/hub-auth"
import { isHubOnline } from "@/lib/ir-types"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const createHubSchema = z.object({
  name: z.string().trim().min(1).max(80),
})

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
      .select("id, name, firmware_version, last_seen_at, created_at")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: true })

    if (error) {
      return Response.json(
        { error: "Không tải được danh sách Hub." },
        { status: 500 }
      )
    }

    return Response.json({
      hubs: (hubs ?? []).map(hub => ({
        id: hub.id,
        name: hub.name,
        firmwareVersion: hub.firmware_version,
        lastSeenAt: hub.last_seen_at,
        online: isHubOnline(hub.last_seen_at),
      })),
    })
  } catch {
    return Response.json(
      { error: "Chưa cấu hình kết nối Supabase." },
      { status: 503 }
    )
  }
}

export async function POST(request: Request) {
  const parsed = createHubSchema.safeParse(
    await request.json().catch(() => null)
  )
  if (!parsed.success) {
    return Response.json(
      { error: "Tên Hub phải từ 1 đến 80 ký tự." },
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

    const { data: hub, error: hubError } = await supabase
      .from("hubs")
      .insert({
        owner_id: user.id,
        name: parsed.data.name,
      })
      .select("id, name, firmware_version, last_seen_at")
      .single()

    if (hubError || !hub) {
      return Response.json(
        { error: "Không tạo được Hub trên Supabase." },
        { status: 500 }
      )
    }

    const plainToken = generateHubToken()
    const tokenHash = hashHubToken(plainToken)

    // Lưu hash SHA-256 vào bảng hub_secrets không mở cho client
    const admin = createAdminClient()
    const { error: secretError } = await admin.from("hub_secrets").insert({
      hub_id: hub.id,
      token_hash: tokenHash,
    })

    if (secretError) {
      await admin.from("hubs").delete().eq("id", hub.id)
      return Response.json(
        { error: "Không khởi tạo được token thiết bị." },
        { status: 500 }
      )
    }

    return Response.json(
      {
        hub: {
          id: hub.id,
          name: hub.name,
          firmwareVersion: hub.firmware_version,
          lastSeenAt: hub.last_seen_at,
          online: false,
        },
        // Token chỉ hiển thị duy nhất 1 lần ngay sau khi tạo
        token: plainToken,
      },
      { status: 201 }
    )
  } catch {
    return Response.json(
      { error: "Chưa cấu hình SUPABASE_SERVICE_ROLE_KEY trên máy chủ." },
      { status: 503 }
    )
  }
}
