"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"

type StatusState = {
  state: "checking" | "online" | "offline" | "unconfigured"
  title: string
  message: string
}

export function Esp32Status() {
  const [status, setStatus] = useState<StatusState>({
    state: "checking",
    title: "ESP32 IR Hub",
    message: "Đang kiểm tra…",
  })

  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      try {
        const response = await fetch("/api/esp32/status", { cache: "no-store" })
        const data = await response.json()
        if (!active) return
        if (!response.ok) {
          setStatus({
            state: response.status === 503 ? "unconfigured" : "offline",
            title: "ESP32 IR Hub",
            message: data.message ?? "Không kiểm tra được trạng thái.",
          })
        } else if (data.configured === false) {
          setStatus({
            state: "unconfigured",
            title: "ESP32 IR Hub",
            message: data.message ?? "Chưa tạo Hub trong Cài đặt.",
          })
        } else {
          setStatus({
            state: data.online ? "online" : "offline",
            title: data.hubName ?? "ESP32 IR Hub",
            message: data.online
              ? "Đang kết nối qua Supabase"
              : "Ngoại tuyến (chưa nhận phản hồi trong 20 giây)",
          })
        }
      } catch {
        if (active) {
          setStatus({
            state: "offline",
            title: "ESP32 IR Hub",
            message: "Mất kết nối API",
          })
        }
      }
      if (active) timer = setTimeout(check, 10000)
    }
    void check()
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [])

  const dotClass =
    status.state === "online"
      ? "bg-emerald-500"
      : status.state === "offline"
        ? "bg-red-500"
        : "bg-amber-500"

  return (
    <Card>
      <CardContent className="flex items-center gap-3">
        <span className={`size-3 shrink-0 rounded-full ${dotClass}`} />
        <div role="status">
          <p className="font-medium">{status.title}</p>
          <p className="text-sm text-muted-foreground">{status.message}</p>
        </div>
      </CardContent>
    </Card>
  )
}
