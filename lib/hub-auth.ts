import "server-only"
import { createHash, randomBytes } from "node:crypto"
import { createAdminClient } from "@/lib/supabase/admin"

export function generateHubToken() {
  return "irhub_" + randomBytes(24).toString("base64url")
}

export function hashHubToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

export type VerifiedHub = {
  hubId: string
  ownerId: string
  name: string
}

type SecretWithHub = {
  hub_id: string
  hubs:
    | { id: string; owner_id: string; name: string }
    | { id: string; owner_id: string; name: string }[]
    | null
}

export async function verifyHubBearerToken(
  request: Request
): Promise<VerifiedHub | null> {
  const authHeader = request.headers.get("authorization") ?? ""
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  const token = match?.[1]?.trim()
  if (!token || token.length < 16 || token.length > 200) return null

  const tokenHash = hashHubToken(token)
  const admin = createAdminClient()

  // 1 truy vấn join thay vì 2 lượt tuần tự để giảm độ trễ mỗi lần poll/ACK
  const { data: secret, error } = await admin
    .from("hub_secrets")
    .select("hub_id, hubs(id, owner_id, name)")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  if (error || !secret) return null

  const row = secret as unknown as SecretWithHub
  const hub = Array.isArray(row.hubs) ? row.hubs[0] : row.hubs
  if (!hub) return null

  return {
    hubId: hub.id,
    ownerId: hub.owner_id,
    name: hub.name,
  }
}
