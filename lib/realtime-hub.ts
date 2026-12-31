import { z } from "zod"
import { necCodeSchema } from "@/lib/ir-signal"

export const realtimeChannelInfoSchema = z.object({
  hubId: z.string().uuid(),
  name: z.string(),
  topic: z.string().min(10).max(80),
  firmwareVersion: z.string().nullable().optional(),
  lastSeenAt: z.string().nullable().optional(),
  online: z.boolean().optional(),
})

export type RealtimeChannelInfo = z.infer<typeof realtimeChannelInfoSchema>

export const realtimeAckPayloadSchema = z.object({
  requestId: z.string().min(1).max(80),
  ok: z.boolean(),
  code: necCodeSchema.optional(),
  message: z.string().max(200).optional(),
  execMs: z.number().optional(),
})

export type RealtimeAckPayload = z.infer<typeof realtimeAckPayloadSchema>

export const realtimeOnlinePayloadSchema = z.object({
  hubId: z.string().optional(),
  firmwareVersion: z.string().max(60).optional(),
})
