import { z } from "zod"
import { generateHubToken, hashHubToken } from "@/lib/hub-auth"
import { createAdminClient } from "@/lib/supabase/admin"
import { createClient } from "@/lib/supabase/server"

const uuidSchema = z.string().uuid()

export async function POST(
  _request: Request,
  context: { params: Promise<{ id: string }> }
) {
  const { id } = await context.params
  if (!uuidSchema.safeParse(id).success) {
    return Response.json({ error: "ID Hub không hợp lệ." }, { status: 400 })
  }

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const { data: hub } = await supabase
      .from("hubs")
      .select("id, name")
      .eq("id", id)
      .eq("owner_id", user.id)
      .maybeSingle()

    if (!hub) {
      return Response.json({ error: "Không tìm thấy Hub." }, { status: 404 })
    }

    const plainToken = generateHubToken()
    const tokenHash = hashHubToken(plainToken)

    const admin = createAdminClient()
    const { error } = await admin.from("hub_secrets").upsert(
      {
        hub_id: hub.id,
        token_hash: tokenHash,
        rotated_at: new Date().toISOString(),
      },
      { onConflict: "hub_id" }
    )

    if (error) {
      return Response.json(
        { error: "Không tạo lại được token thiết bị." },
        { status: 500 }
      )
    }

    return Response.json({
      hubId: hub.id,
      hubName: hub.name,
      token: plainToken,
    })
  } catch {
    return Response.json(
      { error: "Chưa cấu hình SUPABASE_SERVICE_ROLE_KEY trên máy chủ." },
      { status: 503 }
    )
  }
}
