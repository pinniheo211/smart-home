import { requestEsp32 } from "@/lib/esp32"
import { necCodeSchema } from "@/lib/ir-signal"

export async function POST() {
  try {
    const response = await requestEsp32("/learn", "POST")
    if (!response.ok) throw new Error("ESP32 response")
    return Response.json({ ok: true })
  } catch {
    return Response.json({ error: "Không bắt đầu học được trên ESP32." }, { status: 503 })
  }
}

export async function GET() {
  try {
    const response = await requestEsp32("/learn")
    if (!response.ok) throw new Error("ESP32 response")
    const data = await response.json()
    if (data.state === "captured" && necCodeSchema.safeParse(data.code).success) {
      return Response.json({ state: "captured", code: data.code })
    }
    return Response.json({ state: data.state === "waiting" ? "waiting" : "idle" })
  } catch {
    return Response.json({ error: "Không đọc được trạng thái học." }, { status: 503 })
  }
}
