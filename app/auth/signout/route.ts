import { NextResponse } from "next/server"
import { createClient } from "@/lib/supabase/server"

export async function POST() {
  try {
    const supabase = await createClient()
    // scope: "local" tránh làm mất hiệu lực refresh token của các thiết bị khác
    await supabase.auth.signOut({ scope: "local" })
  } catch {
    // Vẫn trả về thành công để client chuyển về màn đăng nhập
  }
  return NextResponse.json({ ok: true })
}
