import "server-only"
import { createServerClient } from "@supabase/ssr"
import { cookies } from "next/headers"

function getPublicEnv() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim()
  const publishableKey = (
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  )?.trim()

  if (!url || !publishableKey) {
    throw new Error(
      "Chưa cấu hình biến môi trường Supabase (NEXT_PUBLIC_SUPABASE_URL / NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY)."
    )
  }

  return { url, publishableKey }
}

export async function createClient() {
  const { url, publishableKey } = getPublicEnv()
  const cookieStore = await cookies()

  // Luôn tạo client mới cho mỗi request (tương thích Vercel Fluid compute)
  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll()
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          )
        } catch {
          // Được gọi từ Server Component; proxy.ts sẽ đảm nhận làm mới cookie phiên.
        }
      },
    },
  })
}
