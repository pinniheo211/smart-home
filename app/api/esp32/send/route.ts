import { z } from "zod"
import { requestEsp32 } from "@/lib/esp32"
import { parseNecCode } from "@/lib/ir-signal"

const bodySchema = z.object({ protocol: z.literal("NEC"), code: z.string() })

export async function POST(request: Request) {
  const body = bodySchema.safeParse(await request.json().catch(() => null))
  const signal = body.success ? parseNecCode(body.data.code) : null
  if (!signal) return Response.json({ error: "Cần mã NEC dạng 0x01:0x02." }, { status: 400 })
  try {
    const query = new URLSearchParams({ address: String(signal.address), command: String(signal.command) })
    const response = await requestEsp32(`/send?${query}`, "POST")
    if (!response.ok) throw new Error("ESP32 response")
    return Response.json({ ok: true })
  } catch {
    return Response.json({ error: "Không gửi được lệnh tới ESP32." }, { status: 503 })
  }
}
