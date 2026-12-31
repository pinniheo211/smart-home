"use client"

import { Card, CardContent } from "@/components/ui/card"
import { useWorkspace } from "@/components/workspace-provider"

export function Esp32Status() {
  const { hubs, persistence } = useWorkspace()

  let dotClass = "bg-amber-500"
  let title = "ESP32 IR Hub"
  let message = "Đang kiểm tra…"

  if (persistence === "unconfigured") {
    title = "ESP32 IR Hub"
    message = "Chưa cấu hình biến môi trường Supabase."
  } else if (persistence === "error") {
    dotClass = "bg-red-500"
    title = "ESP32 IR Hub"
    message = "Không đọc được trạng thái ESP32 từ Supabase."
  } else if (persistence === "cloud") {
    if (hubs.length === 0) {
      title = "ESP32 IR Hub"
      message = "Chưa có ESP32 Hub nào. Hãy tạo Hub trong Cài đặt."
    } else {
      const realtimeHub = hubs.find(h => h.realtimeOnline)
      const onlineHub = realtimeHub ?? hubs.find(h => h.online) ?? hubs[0]
      title = onlineHub.name
      if (realtimeHub) {
        dotClass = "bg-emerald-500"
        message = "Trực tuyến · Realtime WebSocket (siêu nhanh)"
      } else if (onlineHub.online) {
        dotClass = "bg-emerald-500"
        message = "Trực tuyến · HTTP Supabase (dự phòng)"
      } else {
        dotClass = "bg-red-500"
        message = "Ngoại tuyến (chưa nhận phản hồi từ ESP32)"
      }
    }
  }

  return (
    <Card>
      <CardContent className="flex items-center gap-3">
        <span className={`size-3 shrink-0 rounded-full ${dotClass}`} />
        <div role="status">
          <p className="font-medium">{title}</p>
          <p className="text-sm text-muted-foreground">{message}</p>
        </div>
      </CardContent>
    </Card>
  )
}
