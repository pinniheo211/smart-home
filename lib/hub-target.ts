import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"

export async function resolveTargetHub(
  supabase: SupabaseClient,
  ownerId: string,
  options?: { hubId?: string | null; deviceId?: string | null }
): Promise<{ id: string; name: string } | null> {
  if (options?.hubId) {
    const { data } = await supabase
      .from("hubs")
      .select("id, name")
      .eq("id", options.hubId)
      .eq("owner_id", ownerId)
      .maybeSingle()
    if (data) return data
  }

  if (options?.deviceId) {
    const { data: device } = await supabase
      .from("devices")
      .select("hub_id")
      .eq("id", options.deviceId)
      .eq("owner_id", ownerId)
      .maybeSingle()
    if (device?.hub_id) {
      const { data: hub } = await supabase
        .from("hubs")
        .select("id, name")
        .eq("id", device.hub_id)
        .eq("owner_id", ownerId)
        .maybeSingle()
      if (hub) return hub
    }
  }

  const { data: firstHub } = await supabase
    .from("hubs")
    .select("id, name")
    .eq("owner_id", ownerId)
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle()

  return firstHub ?? null
}
