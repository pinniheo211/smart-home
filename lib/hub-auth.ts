import "server-only"
import { createHash, createHmac, randomBytes } from "node:crypto"
import { createAdminClient } from "@/lib/supabase/admin"

export function generateHubToken() {
  return "irhub_" + randomBytes(24).toString("base64url")
}

export function hashHubToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex")
}

/**
 * Tạo tên kênh Realtime Broadcast 128-bit không thể đoán được từ server secret + token_hash.
 * - Không cần migration DB mới.
 * - Tự động vô hiệu hóa kênh cũ ngay khi người dùng bấm "Đổi token".
 */
export function deriveRealtimeTopic(hubId: string, tokenHash: string) {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()
  if (!secret) {
    throw new Error("Thiếu SUPABASE_SERVICE_ROLE_KEY để tạo kênh Realtime.")
  }
  const digest = createHmac("sha256", secret)
    .update(`smart-ir-rt:v1:${hubId}:${tokenHash}`, "utf8")
    .digest("hex")
  return `irrt-${digest.slice(0, 32)}`
}

export type VerifiedHub = {
  hubId: string
  ownerId: string
  name: string
  tokenHash: string
}

type SecretWithHub = {
  hub_id: string
  token_hash: string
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
    .select("hub_id, token_hash, hubs(id, owner_id, name)")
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
    tokenHash: row.token_hash,
  }
}
