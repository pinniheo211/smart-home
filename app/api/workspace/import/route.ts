import { z } from "zod"
import { createClient } from "@/lib/supabase/server"

const shapeSchema = z.enum(["square", "circle", "arc"])
const layoutSchema = z.object({
  x: z.number().min(0).max(100),
  y: z.number().min(0).max(100),
  width: z.number().min(1).max(100),
  height: z.number().min(1).max(100),
  shape: shapeSchema,
})

const buttonSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(40),
  icon: z.enum([
    "power",
    "up",
    "down",
    "left",
    "right",
    "check",
    "home",
    "menu",
    "back",
    "plus",
    "minus",
    "volume",
  ]),
  color: z
    .enum(["slate", "red", "blue", "green", "amber", "purple"])
    .catch("slate"),
  signal: z.object({
    protocol: z.enum(["NEC", "RAW", "Mẫu"]),
    code: z.string().max(400),
  }),
  layout: layoutSchema.optional(),
})

const deviceSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().trim().min(1).max(60),
  kind: z.enum(["projector", "tv", "ac", "fan", "other"]),
  room: z.string().trim().max(40),
  buttons: z.array(buttonSchema),
  frame: shapeSchema.optional(),
})

const importSchema = z.object({
  mode: z.enum(["merge", "replace_matching"]).default("merge"),
  devices: z.array(deviceSchema).max(100),
  activities: z
    .array(
      z.object({
        id: z.string().min(1).max(80),
        title: z.string().trim().min(1).max(120),
        detail: z.string().trim().max(240),
      })
    )
    .max(200)
    .optional(),
})

export async function POST(request: Request) {
  const parsed = importSchema.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return Response.json(
      { error: "Dữ liệu nhập không hợp lệ." },
      { status: 400 }
    )
  }

  try {
    const supabase = await createClient()
    const {
      data: { user },
    } = await supabase.auth.getUser()

    if (!user) {
      return Response.json({ error: "Cần đăng nhập." }, { status: 401 })
    }

    const { mode, devices, activities } = parsed.data

    // Tìm hub mặc định của user (nếu đã có) để gắn cho thiết bị nhập mới
    const { data: defaultHub } = await supabase
      .from("hubs")
      .select("id")
      .eq("owner_id", user.id)
      .order("created_at", { ascending: true })
      .limit(1)
      .maybeSingle()

    const { data: existingDevices } = await supabase
      .from("devices")
      .select("id, client_key")
      .eq("owner_id", user.id)

    const deviceIdByClientKey = new Map<string, string>()
    for (const row of existingDevices ?? []) {
      if (row.client_key) deviceIdByClientKey.set(row.client_key, row.id)
    }

    let createdDevices = 0
    let updatedDevices = 0
    let skippedDevices = 0
    let createdButtons = 0
    let updatedButtons = 0
    let skippedButtons = 0

    for (let dIdx = 0; dIdx < devices.length; dIdx++) {
      const dev = devices[dIdx]
      let cloudDeviceId = deviceIdByClientKey.get(dev.id)

      if (!cloudDeviceId) {
        const { data: inserted, error: insertError } = await supabase
          .from("devices")
          .insert({
            owner_id: user.id,
            hub_id: defaultHub?.id ?? null,
            client_key: dev.id,
            name: dev.name,
            kind: dev.kind,
            room: dev.room || "Chưa chọn phòng",
            frame: dev.frame ?? "square",
            sort_order: dIdx,
          })
          .select("id")
          .single()

        if (insertError || !inserted) {
          return Response.json(
            { error: `Không nhập được thiết bị "${dev.name}".` },
            { status: 500 }
          )
        }
        const insertedId = inserted.id as string
        cloudDeviceId = insertedId
        deviceIdByClientKey.set(dev.id, insertedId)
        createdDevices++
      } else if (mode === "replace_matching") {
        const { error: updateError } = await supabase
          .from("devices")
          .update({
            name: dev.name,
            kind: dev.kind,
            room: dev.room || "Chưa chọn phòng",
            frame: dev.frame ?? "square",
          })
          .eq("id", cloudDeviceId)
          .eq("owner_id", user.id)
        if (updateError) {
          return Response.json(
            { error: `Không cập nhật được thiết bị "${dev.name}".` },
            { status: 500 }
          )
        }
        updatedDevices++
      } else {
        skippedDevices++
      }

      const { data: existingButtons } = await supabase
        .from("remote_buttons")
        .select("id, client_key")
        .eq("device_id", cloudDeviceId)
        .eq("owner_id", user.id)

      const buttonIdByClientKey = new Map<string, string>()
      for (const b of existingButtons ?? []) {
        if (b.client_key) buttonIdByClientKey.set(b.client_key, b.id)
      }

      for (let bIdx = 0; bIdx < dev.buttons.length; bIdx++) {
        const btn = dev.buttons[bIdx]
        const existingButtonId = buttonIdByClientKey.get(btn.id)
        const buttonPayload = {
          name: btn.name,
          icon: btn.icon,
          color: btn.color,
          protocol: btn.signal.protocol,
          code: btn.signal.code,
          layout_x: btn.layout?.x ?? null,
          layout_y: btn.layout?.y ?? null,
          layout_width: btn.layout?.width ?? null,
          layout_height: btn.layout?.height ?? null,
          layout_shape: btn.layout?.shape ?? null,
          sort_order: bIdx,
        }

        if (!existingButtonId) {
          const { error: btnErr } = await supabase
            .from("remote_buttons")
            .insert({
              owner_id: user.id,
              device_id: cloudDeviceId,
              client_key: btn.id,
              ...buttonPayload,
            })
          if (btnErr) {
            return Response.json(
              { error: `Không nhập được nút "${btn.name}".` },
              { status: 500 }
            )
          }
          createdButtons++
        } else if (mode === "replace_matching") {
          const { error: btnErr } = await supabase
            .from("remote_buttons")
            .update(buttonPayload)
            .eq("id", existingButtonId)
            .eq("owner_id", user.id)
          if (btnErr) {
            return Response.json(
              { error: `Không cập nhật được nút "${btn.name}".` },
              { status: 500 }
            )
          }
          updatedButtons++
        } else {
          skippedButtons++
        }
      }
    }

    let importedActivities = 0
    if (activities && activities.length > 0) {
      const { data: existingActs } = await supabase
        .from("activities")
        .select("client_key")
        .eq("owner_id", user.id)
      const existingKeys = new Set(
        (existingActs ?? []).map(a => a.client_key).filter(Boolean)
      )

      const newRows = activities
        .filter(act => !existingKeys.has(act.id))
        .slice(0, 50)
        .map(act => ({
          owner_id: user.id,
          client_key: act.id,
          title: act.title,
          detail: act.detail,
          status: "info" as const,
        }))

      if (newRows.length > 0) {
        const { error: actErr } = await supabase
          .from("activities")
          .insert(newRows)
        if (!actErr) importedActivities = newRows.length
      }
    }

    return Response.json({
      ok: true,
      summary: {
        createdDevices,
        updatedDevices,
        skippedDevices,
        createdButtons,
        updatedButtons,
        skippedButtons,
        importedActivities,
      },
    })
  } catch {
    return Response.json(
      { error: "Chưa cấu hình hoặc mất kết nối Supabase." },
      { status: 503 }
    )
  }
}
