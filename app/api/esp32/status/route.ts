import { isHubOnline } from "@/lib/ir-types"
import { createClient } from "@/lib/supabase/server"

export async function GET() {
  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json(
        { online: false, message: "Cần đăng nhập để xem trạng thái ESP32." },
        { status: 401 }
      )
    }

    const { data: hubs, error } = await supabase
      .from("hubs")
      .select("id, name, firmware_version, last_seen_at")
      .eq("owner_id", user.id)
      .order("last_seen_at", { ascending: false, nullsFirst: false })

    if (error) {
      console.error("[esp32/status] Supabase error:", error.code, error.message)
      const missingTable = error.code === "PGRST205" || error.code === "42P01"
      return Response.json(
        {
          online: false,
          message: missingTable
            ? "Chưa tạo bảng dữ liệu trên Supabase. Hãy chạy file supabase/migrations/20261231000000_smart_ir_hub.sql trong SQL Editor."
            : "Không đọc được trạng thái ESP32 từ Supabase.",
        },
        { status: 500 }
      )
    }

    if (!hubs || hubs.length === 0) {
      return Response.json({
        online: false,
        configured: false,
        message: "Chưa có ESP32 Hub nào. Hãy tạo Hub trong Cài đặt.",
        hubs: [],
      })
    }

    const mapped = hubs.map(hub => ({
      id: hub.id,
      name: hub.name,
      firmwareVersion: hub.firmware_version,
      lastSeenAt: hub.last_seen_at,
      online: isHubOnline(hub.last_seen_at),
    }))
    const primary = mapped.find(h => h.online) ?? mapped[0]

    return Response.json({
      online: primary.online,
      configured: true,
      hubId: primary.id,
      hubName: primary.name,
      lastSeenAt: primary.lastSeenAt,
      firmwareVersion: primary.firmwareVersion,
      message: primary.online
        ? `${primary.name} đang kết nối qua Supabase`
        : `${primary.name} hiện không phản hồi`,
      hubs: mapped,
    })
  } catch {
    return Response.json(
      { online: false, message: "Chưa cấu hình kết nối Supabase." },
      { status: 503 }
    )
  }
}
