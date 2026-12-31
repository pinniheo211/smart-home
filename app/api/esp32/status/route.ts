import { requestEsp32 } from "@/lib/esp32"

export async function GET() {
  try {
    const response = await requestEsp32("/")

    return Response.json({
      online: response.ok,
      message: await response.text(),
    })
  } catch {
    return Response.json(
      { online: false, message: "Không kết nối được ESP32" },
      { status: 503 }
    )
  }
}
