import { z } from "zod"

// NEC address (16 bits) and command (8 bits), in hexadecimal.
export const necCodeSchema = z.string().regex(/^0x[\da-f]{1,4}:0x[\da-f]{1,2}$/i)

export function parseNecCode(code: string) {
  if (!necCodeSchema.safeParse(code).success) return null
  const [address, command] = code.split(":").map(part => Number.parseInt(part, 16))
  return { address, command }
}
