import "server-only"
import type { SupabaseClient } from "@supabase/supabase-js"
import { isHubOnline } from "@/lib/ir-types"

type HubRow = {
  id: string
  name: string
  last_seen_at: string | null
}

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

  // Chạy song song truy vấn hubs và devices để giảm 1 lượt round-trip
  const [hubsRes, deviceRes] = await Promise.all([
    supabase
      .from("hubs")
      .select("id, name, last_seen_at")
      .eq("owner_id", ownerId)
      .order("last_seen_at", { ascending: false, nullsFirst: false })
      .order("created_at", { ascending: true }),
    options?.deviceId
      ? supabase
          .from("devices")
          .select("hub_id")
          .eq("id", options.deviceId)
          .eq("owner_id", ownerId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ])

  const list = (hubsRes.data ?? []) as HubRow[]
  if (list.length === 0) return null

  const onlineHub = list.find(hub => isHubOnline(hub.last_seen_at))
  const assignedHubId = deviceRes.data?.hub_id

  if (assignedHubId) {
    const assigned = list.find(hub => hub.id === assignedHubId)
    // Ưu tiên hub gắn với thiết bị nếu hub đó đang online hoặc không có hub nào khác online
    if (assigned && (isHubOnline(assigned.last_seen_at) || !onlineHub)) {
      return { id: assigned.id, name: assigned.name }
    }
  }

  const preferred = onlineHub ?? list[0]
  return { id: preferred.id, name: preferred.name }
}
