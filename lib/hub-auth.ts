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

export async function verifyHubBearerToken(
  request: Request
): Promise<VerifiedHub | null> {
  const authHeader = request.headers.get("authorization") ?? ""
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  const token = match?.[1]?.trim()
  if (!token || token.length < 16 || token.length > 200) return null

  const tokenHash = hashHubToken(token)
  const admin = createAdminClient()

  const { data: secret, error: secretError } = await admin
    .from("hub_secrets")
    .select("hub_id")
    .eq("token_hash", tokenHash)
    .maybeSingle()

  if (secretError || !secret?.hub_id) return null

  const { data: hub, error: hubError } = await admin
    .from("hubs")
    .select("id, owner_id, name")
    .eq("id", secret.hub_id)
    .maybeSingle()

  if (hubError || !hub) return null

  return {
    hubId: hub.id,
    ownerId: hub.owner_id,
    name: hub.name,
  }
}
