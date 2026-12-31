import { z } from "zod"
import { necCodeSchema } from "./ir-signal"

const deviceId = z.string().min(1).max(80)
const requestId = z.string().min(1).max(80)
const envelope = { version: z.literal(1), deviceId, requestId }

// Application messages exchanged between the remote and the IR hub.
export const hubCommandSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("ir.send"), code: necCodeSchema }),
  z.object({ ...envelope, type: z.literal("ir.learn") }),
  z.object({ ...envelope, type: z.literal("hub.status") }),
])

export const hubEventSchema = z.discriminatedUnion("type", [
  z.object({ ...envelope, type: z.literal("ir.sent") }),
  z.object({ ...envelope, type: z.literal("ir.learned"), code: necCodeSchema }),
  z.object({ ...envelope, type: z.literal("hub.online") }),
  z.object({ ...envelope, type: z.literal("hub.error"), message: z.string().max(200) }),
])

export type HubCommand = z.infer<typeof hubCommandSchema>
export type HubEvent = z.infer<typeof hubEventSchema>

export const commandStatusSchema = z.enum([
  "pending",
  "claimed",
  "succeeded",
  "failed",
  "expired",
])
export type CommandStatus = z.infer<typeof commandStatusSchema>
