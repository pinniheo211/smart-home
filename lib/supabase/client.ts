import { createBrowserClient } from "@supabase/ssr"

export function getSupabasePublicConfig() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ??
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY

  return {
    url: url?.trim() || null,
    publishableKey: publishableKey?.trim() || null,
  }
}

export function isSupabaseConfigured() {
  const { url, publishableKey } = getSupabasePublicConfig()
  return Boolean(url && publishableKey)
}

export function createClient() {
  const { url, publishableKey } = getSupabasePublicConfig()
  if (!url || !publishableKey) {
    throw new Error(
      "Chưa cấu hình NEXT_PUBLIC_SUPABASE_URL hoặc NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY."
    )
  }

  return createBrowserClient(url, publishableKey)
}
