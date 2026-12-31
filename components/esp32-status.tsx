"use client"

import { useEffect, useState } from "react"
import { Card, CardContent } from "@/components/ui/card"

export function Esp32Status() {
  const [status, setStatus] = useState<"checking" | "online" | "offline">("checking")
  useEffect(() => {
    let active = true
    let timer: ReturnType<typeof setTimeout>
    async function check() {
      try {
        const response = await fetch("/api/esp32/status", { cache: "no-store" })
        const data = await response.json()
        if (active) setStatus(response.ok && data.online ? "online" : "offline")
      } catch {
        if (active) setStatus("offline")
      }
      if (active) timer = setTimeout(check, 10000)
    }
    void check()
    return () => { active = false; clearTimeout(timer) }
  }, [])
  return <Card>
    <CardContent className="flex items-center gap-3">
      <span className={`size-3 rounded-full ${status === "online" ? "bg-emerald-500" : status === "offline" ? "bg-red-500" : "bg-amber-500"}`} />
      <div role="status">
        <p className="font-medium">ESP32 IR Hub</p>
        <p className="text-sm text-muted-foreground">{status === "online" ? "Đã kết nối" : status === "offline" ? "Mất kết nối" : "Đang kiểm tra…"}</p>
      </div>
    </CardContent>
  </Card>
}
