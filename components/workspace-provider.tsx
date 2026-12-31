"use client"

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react"
import { ButtonEditor } from "@/components/button-editor"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog"
import {
  deviceKinds,
  type Device,
  type DeviceKind,
  type RemoteButton,
  type RemoteShape,
} from "@/lib/demo-data"
import type { RealtimeChannel } from "@supabase/supabase-js"
import {
  HUB_REALTIME_ONLINE_MS,
  LEARN_COMMAND_TTL_MS,
  SEND_COMMAND_TTL_MS,
  isHubOnline,
  mapDbActivityToUi,
  mapDbDeviceToUi,
  type CloudActivity,
  type DbActivityRow,
  type DbButtonRow,
  type DbDeviceRow,
  type HubSummary,
} from "@/lib/ir-types"
import {
  realtimeAckPayloadSchema,
  realtimeOnlinePayloadSchema,
  type RealtimeAckPayload,
  type RealtimeChannelInfo,
} from "@/lib/realtime-hub"
import { createLocalId } from "@/lib/local-id"
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client"

type Modal =
  | { type: "add" }
  | { type: "edit" | "delete"; device: Device }
  | { type: "button-add"; deviceId: string }
  | {
      type: "button-edit" | "button-relearn" | "button-delete"
      deviceId: string
      button: RemoteButton
    }
  | null

type PersistenceState = "pending" | "cloud" | "unconfigured" | "error"

export type SendCommandResult = {
  commandId: string
  status: "succeeded" | "failed" | "expired"
  message: string
}

export type LearnCommandResult = {
  ok: boolean
  code?: string
  error?: string
}

type PendingAck = {
  resolve: (ack: RealtimeAckPayload) => void
  reject: (err: Error) => void
  timer: ReturnType<typeof setTimeout>
}

type WorkspaceContextValue = {
  devices: Device[]
  activities: CloudActivity[]
  hubs: HubSummary[]
  userEmail: string | null
  persistence: PersistenceState
  syncError: string
  setModal: (modal: Modal) => void
  updateButtons: (deviceId: string, buttons: RemoteButton[]) => void
  updateFrame: (deviceId: string, frame: RemoteShape) => void
  record: (
    title: string,
    detail: string,
    status?: CloudActivity["status"],
    deviceId?: string | null
  ) => void
  refreshWorkspace: () => Promise<void>
  sendCommand: (
    device: Device,
    button: RemoteButton,
    onProgress?: (message: string) => void
  ) => Promise<SendCommandResult>
  isRealtimeReady: () => boolean
  sendRealtimeLearn: (deviceId?: string) => Promise<LearnCommandResult>
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null)

export function useWorkspace() {
  const context = useContext(WorkspaceContext)
  if (!context) throw new Error("WorkspaceProvider is required")
  return context
}

function DeviceForm({
  device,
  hubs,
  onSave,
  saving,
}: {
  device?: Device
  hubs: HubSummary[]
  onSave: (input: {
    id?: string
    name: string
    room: string
    kind: DeviceKind
    hubId: string | null
  }) => void
  saving: boolean
}) {
  const [name, setName] = useState(device?.name ?? "")
  const [room, setRoom] = useState(device?.room ?? "")
  const [kind, setKind] = useState<DeviceKind>(device?.kind ?? "projector")
  const [hubId, setHubId] = useState<string>(hubs[0]?.id ?? "")

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!name.trim()) return
    onSave({
      id: device?.id,
      name: name.trim(),
      room: room.trim() || "Chưa chọn phòng",
      kind,
      hubId: hubId || null,
    })
  }

  return (
    <form onSubmit={submit} className="mt-5 flex flex-col gap-4">
      <label className="flex flex-col gap-2 text-sm font-medium">
        Tên thiết bị
        <Input
          required
          maxLength={60}
          value={name}
          onChange={e => setName(e.target.value)}
          placeholder="Ví dụ: Máy chiếu phòng khách"
        />
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Loại thiết bị
        <select
          className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
          value={kind}
          onChange={e => setKind(e.target.value as DeviceKind)}
        >
          {deviceKinds.map(item => (
            <option key={item.value} value={item.value}>
              {item.label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-2 text-sm font-medium">
        Phòng
        <Input
          maxLength={40}
          value={room}
          onChange={e => setRoom(e.target.value)}
          placeholder="Ví dụ: Phòng khách"
        />
      </label>
      {hubs.length > 1 && (
        <label className="flex flex-col gap-2 text-sm font-medium">
          ESP32 Hub điều khiển
          <select
            className="h-9 rounded-lg border border-input bg-background px-3 text-sm"
            value={hubId}
            onChange={e => setHubId(e.target.value)}
          >
            {hubs.map(hub => (
              <option key={hub.id} value={hub.id}>
                {hub.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Button type="submit" disabled={saving}>
        {device ? "Lưu thay đổi" : "Thêm thiết bị"}
      </Button>
    </form>
  )
}

function wait(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const configured = isSupabaseConfigured()
  const [devices, setDevices] = useState<Device[]>([])
  const [activities, setActivities] = useState<CloudActivity[]>([])
  const [hubs, setHubs] = useState<HubSummary[]>([])
  const [userEmail, setUserEmail] = useState<string | null>(null)
  const [userId, setUserId] = useState<string | null>(null)
  const [persistence, setPersistence] = useState<PersistenceState>(
    configured ? "pending" : "unconfigured"
  )
  const [syncError, setSyncError] = useState("")
  const [saving, setSaving] = useState(false)
  const [modal, setModal] = useState<Modal>(null)
  const [realtimeChannels, setRealtimeChannels] = useState<
    RealtimeChannelInfo[]
  >([])
  const [realtimeLastSeen, setRealtimeLastSeen] = useState<
    Record<string, number>
  >({})
  const [nowTick, setNowTick] = useState(() => Date.now())
  const loadingRef = useRef(false)
  const activeChannelRef = useRef<{
    hubId: string
    topic: string
    channel: RealtimeChannel
    subscribed: boolean
  } | null>(null)
  const pendingAcksRef = useRef<Map<string, PendingAck>>(new Map())
  const realtimeLastSeenRef = useRef<Record<string, number>>({})

  const fetchRealtimeChannels = useCallback(async () => {
    if (!configured) return
    try {
      const response = await fetch("/api/hubs/realtime", { cache: "no-store" })
      if (!response.ok) return
      const data = await response.json()
      if (Array.isArray(data.channels)) {
        setRealtimeChannels(data.channels as RealtimeChannelInfo[])
      }
    } catch {
      // Bỏ qua nếu tạm mất mạng; hệ thống vẫn có HTTP fallback
    }
  }, [configured])

  const refreshWorkspace = useCallback(async () => {
    if (!configured) return
    if (loadingRef.current) return
    loadingRef.current = true
    try {
      const supabase = createClient()
      const {
        data: { user },
        error: userError,
      } = await supabase.auth.getUser()

      if (userError || !user) {
        setUserId(null)
        setUserEmail(null)
        setPersistence("error")
        setSyncError("Phiên đăng nhập chưa sẵn sàng. Vui lòng đăng nhập lại.")
        return
      }

      setUserId(user.id)
      setUserEmail(user.email ?? null)

      const [devicesRes, buttonsRes, activitiesRes, hubsRes] =
        await Promise.all([
          supabase
            .from("devices")
            .select(
              "id, owner_id, hub_id, client_key, name, kind, room, frame, sort_order"
            )
            .eq("owner_id", user.id)
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: true }),
          supabase
            .from("remote_buttons")
            .select(
              "id, owner_id, device_id, client_key, name, icon, color, protocol, code, layout_x, layout_y, layout_width, layout_height, layout_shape, sort_order"
            )
            .eq("owner_id", user.id)
            .order("sort_order", { ascending: true })
            .order("created_at", { ascending: true }),
          supabase
            .from("activities")
            .select("id, title, detail, status, device_id, command_id, created_at")
            .eq("owner_id", user.id)
            .order("created_at", { ascending: false })
            .limit(50),
          supabase
            .from("hubs")
            .select("id, name, firmware_version, last_seen_at")
            .eq("owner_id", user.id)
            .order("created_at", { ascending: true }),
        ])

      const firstError =
        devicesRes.error ??
        buttonsRes.error ??
        activitiesRes.error ??
        hubsRes.error
      if (firstError) {
        throw firstError
      }

      const dbDevices = (devicesRes.data ?? []) as DbDeviceRow[]
      const dbButtons = (buttonsRes.data ?? []) as DbButtonRow[]
      const dbActivities = (activitiesRes.data ?? []) as DbActivityRow[]

      setDevices(dbDevices.map(row => mapDbDeviceToUi(row, dbButtons)))
      setActivities(dbActivities.map(mapDbActivityToUi))
      setHubs(
        (hubsRes.data ?? []).map(hub => ({
          id: hub.id,
          name: hub.name,
          firmwareVersion: hub.firmware_version,
          lastSeenAt: hub.last_seen_at,
          online: isHubOnline(hub.last_seen_at),
          hasSecret: true,
        }))
      )
      setPersistence("cloud")
      setSyncError("")
      void fetchRealtimeChannels()
    } catch (err) {
      setPersistence("error")
      setSyncError(
        err instanceof Error
          ? err.message
          : "Không đồng bộ được dữ liệu từ Supabase."
      )
    } finally {
      loadingRef.current = false
    }
  }, [configured, fetchRealtimeChannels])

  useEffect(() => {
    if (!configured) return
    const timer = setTimeout(() => {
      void refreshWorkspace()
    }, 0)
    return () => clearTimeout(timer)
  }, [configured, refreshWorkspace])

  // Đồng bộ lại khi chuyển tab / quay lại ứng dụng trên điện thoại hoặc máy tính
  useEffect(() => {
    if (!configured) return
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void refreshWorkspace()
      }
    }
    const onFocus = () => {
      void refreshWorkspace()
    }
    window.addEventListener("focus", onFocus)
    document.addEventListener("visibilitychange", onVisible)
    return () => {
      window.removeEventListener("focus", onFocus)
      document.removeEventListener("visibilitychange", onVisible)
    }
  }, [configured, refreshWorkspace])

  // Đăng ký Supabase Realtime (best-effort để điện thoại & máy tính cập nhật tức thời)
  useEffect(() => {
    if (!configured || !userId) return
    const supabase = createClient()
    const channel = supabase
      .channel(`smart-ir-sync-${userId}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "devices",
          filter: `owner_id=eq.${userId}`,
        },
        () => void refreshWorkspace()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "remote_buttons",
          filter: `owner_id=eq.${userId}`,
        },
        () => void refreshWorkspace()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "activities",
          filter: `owner_id=eq.${userId}`,
        },
        () => void refreshWorkspace()
      )
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "hubs",
          filter: `owner_id=eq.${userId}`,
        },
        () => void refreshWorkspace()
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [configured, userId, refreshWorkspace])

  // Cập nhật đồng hồ định kỳ để tự hết hạn trạng thái realtimeOnline khi ESP32 ngắt kết nối
  useEffect(() => {
    if (!configured || !userId) return
    const timer = setInterval(() => setNowTick(Date.now()), 10_000)
    return () => clearInterval(timer)
  }, [configured, userId])

  // Mở kênh Supabase Realtime Broadcast tới ESP32-S3 (độ trễ ~120-250ms, bỏ qua Vercel Function)
  const primaryChannelInfo =
    realtimeChannels.find(c => {
      const seen = realtimeLastSeen[c.hubId] ?? 0
      return nowTick - seen <= HUB_REALTIME_ONLINE_MS
    }) ?? realtimeChannels[0]

  const primaryHubId = primaryChannelInfo?.hubId ?? null
  const primaryTopic = primaryChannelInfo?.topic ?? null

  useEffect(() => {
    if (!configured || !userId || !primaryHubId || !primaryTopic) {
      activeChannelRef.current = null
      return
    }

    const supabase = createClient()
    const channel = supabase.channel(primaryTopic, {
      config: { broadcast: { self: false, ack: false } },
    })

    const entry = {
      hubId: primaryHubId,
      topic: primaryTopic,
      channel,
      subscribed: false,
    }
    activeChannelRef.current = entry

    const pendingAcks = pendingAcksRef.current

    channel
      .on("broadcast", { event: "hub.online" }, ({ payload }) => {
        const parsed = realtimeOnlinePayloadSchema.safeParse(payload)
        const targetHubId =
          (parsed.success && parsed.data.hubId) || primaryHubId
        const ts = Date.now()
        realtimeLastSeenRef.current = {
          ...realtimeLastSeenRef.current,
          [targetHubId]: ts,
        }
        setRealtimeLastSeen(prev => ({ ...prev, [targetHubId]: ts }))
      })
      .on("broadcast", { event: "hub.ack" }, ({ payload }) => {
        const parsed = realtimeAckPayloadSchema.safeParse(payload)
        if (!parsed.success) return
        const ack = parsed.data
        const ts = Date.now()
        realtimeLastSeenRef.current = {
          ...realtimeLastSeenRef.current,
          [primaryHubId]: ts,
        }
        setRealtimeLastSeen(prev => ({ ...prev, [primaryHubId]: ts }))

        const pending = pendingAcks.get(ack.requestId)
        if (pending) {
          clearTimeout(pending.timer)
          pendingAcks.delete(ack.requestId)
          pending.resolve(ack)
        }
      })
      .subscribe(status => {
        const isSub = status === "SUBSCRIBED"
        entry.subscribed = isSub
        if (isSub) {
          // Hỏi ngay trạng thái ESP32 để nhận hub.online tức thì (~100ms) thay vì đợi 15s
          void channel.send({
            type: "broadcast",
            event: "hub.ping",
            payload: { ts: Date.now() },
          })
        }
      })

    return () => {
      entry.subscribed = false
      if (activeChannelRef.current === entry) {
        activeChannelRef.current = null
      }
      pendingAcks.forEach((pending, id) => {
        clearTimeout(pending.timer)
        pending.reject(new Error("Kênh Realtime đã ngắt kết nối."))
        pendingAcks.delete(id)
      })
      void supabase.removeChannel(channel)
    }
  }, [configured, userId, primaryHubId, primaryTopic])

  const isRealtimeReady = useCallback(() => {
    const active = activeChannelRef.current
    if (!active || !active.subscribed) return false
    const seen = realtimeLastSeenRef.current[active.hubId] ?? 0
    return Date.now() - seen <= HUB_REALTIME_ONLINE_MS
  }, [])

  const sendRealtimeLearn = useCallback(
    async (deviceId?: string): Promise<LearnCommandResult> => {
      const active = activeChannelRef.current
      if (!active || !active.subscribed) {
        return { ok: false, error: "Kênh Realtime chưa sẵn sàng." }
      }

      const requestId = createLocalId()
      const expiresAtMs = Date.now() + LEARN_COMMAND_TTL_MS

      const ackPromise = new Promise<RealtimeAckPayload>((resolve, reject) => {
        const timer = setTimeout(() => {
          pendingAcksRef.current.delete(requestId)
          reject(new Error("Hết thời gian chờ học tín hiệu từ ESP32."))
        }, LEARN_COMMAND_TTL_MS)
        pendingAcksRef.current.set(requestId, { resolve, reject, timer })
      })

      const sendStatus = await active.channel.send({
        type: "broadcast",
        event: "cmd",
        payload: {
          version: 1,
          type: "ir.learn",
          requestId,
          deviceId: deviceId ?? active.hubId,
          expiresAtMs,
        },
      })

      if (sendStatus !== "ok") {
        const pending = pendingAcksRef.current.get(requestId)
        if (pending) {
          clearTimeout(pending.timer)
          pendingAcksRef.current.delete(requestId)
        }
        return { ok: false, error: "Không gửi được lệnh học qua WebSocket." }
      }

      try {
        const ack = await ackPromise
        if (userId) {
          const supabase = createClient()
          void supabase.from("activities").insert({
            owner_id: userId,
            hub_id: active.hubId,
            device_id: deviceId ?? null,
            title: "Học tín hiệu IR",
            detail: ack.ok
              ? `Realtime · ${ack.code ?? "Đã nhận"}`
              : (ack.message ?? "Học tín hiệu thất bại"),
            status: ack.ok ? "succeeded" : "failed",
          })
        }
        if (ack.ok && ack.code) {
          return { ok: true, code: ack.code }
        }
        return {
          ok: false,
          error: ack.message ?? "Không nhận được tín hiệu NEC hợp lệ.",
        }
      } catch (err) {
        return {
          ok: false,
          error:
            err instanceof Error
              ? err.message
              : "Hết thời gian chờ học tín hiệu.",
        }
      }
    },
    [userId]
  )

  const record = useCallback(
    (
      title: string,
      detail: string,
      status: CloudActivity["status"] = "info",
      deviceId: string | null = null
    ) => {
      if (!configured || !userId) return
      void (async () => {
        const supabase = createClient()
        const { error } = await supabase.from("activities").insert({
          owner_id: userId,
          device_id: deviceId,
          title,
          detail,
          status,
        })
        if (!error) {
          await refreshWorkspace()
        }
      })()
    },
    [configured, userId, refreshWorkspace]
  )

  async function saveDevice(input: {
    id?: string
    name: string
    room: string
    kind: DeviceKind
    hubId: string | null
  }) {
    if (!configured || !userId) return
    setSaving(true)
    setSyncError("")
    try {
      const supabase = createClient()
      if (input.id) {
        const { error } = await supabase
          .from("devices")
          .update({
            name: input.name,
            room: input.room,
            kind: input.kind,
            ...(input.hubId ? { hub_id: input.hubId } : {}),
          })
          .eq("id", input.id)
          .eq("owner_id", userId)
        if (error) throw error
        await supabase.from("activities").insert({
          owner_id: userId,
          device_id: input.id,
          title: "Đã sửa thiết bị",
          detail: input.name,
          status: "info",
        })
      } else {
        const { data: inserted, error } = await supabase
          .from("devices")
          .insert({
            owner_id: userId,
            hub_id: input.hubId ?? hubs[0]?.id ?? null,
            name: input.name,
            room: input.room,
            kind: input.kind,
            frame: "square",
            sort_order: devices.length,
          })
          .select("id")
          .single()
        if (error) throw error
        await supabase.from("activities").insert({
          owner_id: userId,
          device_id: inserted?.id ?? null,
          title: "Đã thêm thiết bị",
          detail: input.name,
          status: "info",
        })
      }
      setModal(null)
      await refreshWorkspace()
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : "Không lưu được thiết bị."
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteDevice(device: Device) {
    if (!configured || !userId) return
    setSaving(true)
    setSyncError("")
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from("devices")
        .delete()
        .eq("id", device.id)
        .eq("owner_id", userId)
      if (error) throw error
      await supabase.from("activities").insert({
        owner_id: userId,
        title: "Đã xóa thiết bị",
        detail: device.name,
        status: "info",
      })
      setModal(null)
      await refreshWorkspace()
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : "Không xóa được thiết bị."
      )
    } finally {
      setSaving(false)
    }
  }

  const updateButtons = useCallback(
    (deviceId: string, nextButtons: RemoteButton[]) => {
      // Cập nhật lạc quan để thao tác kéo thả mượt mà
      setDevices(previous =>
        previous.map(device =>
          device.id === deviceId ? { ...device, buttons: nextButtons } : device
        )
      )
      if (!configured || !userId) return
      void (async () => {
        try {
          const supabase = createClient()
          const updates = nextButtons.map((button, index) =>
            supabase
              .from("remote_buttons")
              .update({
                name: button.name,
                icon: button.icon,
                color: button.color,
                protocol: button.signal.protocol,
                code: button.signal.code,
                layout_x: button.layout?.x ?? null,
                layout_y: button.layout?.y ?? null,
                layout_width: button.layout?.width ?? null,
                layout_height: button.layout?.height ?? null,
                layout_shape: button.layout?.shape ?? null,
                sort_order: index,
              })
              .eq("id", button.id)
              .eq("device_id", deviceId)
              .eq("owner_id", userId)
          )
          const results = await Promise.all(updates)
          const failed = results.find(r => r.error)
          if (failed?.error) throw failed.error
          setSyncError("")
        } catch (err) {
          setSyncError(
            err instanceof Error
              ? err.message
              : "Không lưu được bố cục nút lên Supabase."
          )
          await refreshWorkspace()
        }
      })()
    },
    [configured, userId, refreshWorkspace]
  )

  const updateFrame = useCallback(
    (deviceId: string, frame: RemoteShape) => {
      setDevices(previous =>
        previous.map(device =>
          device.id === deviceId ? { ...device, frame } : device
        )
      )
      if (!configured || !userId) return
      void (async () => {
        try {
          const supabase = createClient()
          const { error } = await supabase
            .from("devices")
            .update({ frame })
            .eq("id", deviceId)
            .eq("owner_id", userId)
          if (error) throw error
          setSyncError("")
        } catch (err) {
          setSyncError(
            err instanceof Error
              ? err.message
              : "Không lưu được hình khung remote."
          )
          await refreshWorkspace()
        }
      })()
    },
    [configured, userId, refreshWorkspace]
  )

  async function saveButton(deviceId: string, button: RemoteButton) {
    if (!configured || !userId) return
    const device = devices.find(item => item.id === deviceId)
    if (!device) return
    const exists = device.buttons.some(item => item.id === button.id)
    setSaving(true)
    setSyncError("")
    try {
      const supabase = createClient()
      if (exists) {
        const { error } = await supabase
          .from("remote_buttons")
          .update({
            name: button.name,
            icon: button.icon,
            color: button.color,
            protocol: button.signal.protocol,
            code: button.signal.code,
          })
          .eq("id", button.id)
          .eq("device_id", deviceId)
          .eq("owner_id", userId)
        if (error) throw error
      } else {
        const { error } = await supabase.from("remote_buttons").insert({
          owner_id: userId,
          device_id: deviceId,
          name: button.name,
          icon: button.icon,
          color: button.color,
          protocol: button.signal.protocol,
          code: button.signal.code,
          sort_order: device.buttons.length,
        })
        if (error) throw error
      }
      await supabase.from("activities").insert({
        owner_id: userId,
        device_id: deviceId,
        title: exists ? "Đã cập nhật nút" : "Đã thêm nút",
        detail: `${button.name} · ${device.name}`,
        status: "info",
      })
      setModal(null)
      await refreshWorkspace()
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : "Không lưu được nút điều khiển."
      )
    } finally {
      setSaving(false)
    }
  }

  async function deleteButton(deviceId: string, button: RemoteButton) {
    if (!configured || !userId) return
    setSaving(true)
    setSyncError("")
    try {
      const supabase = createClient()
      const { error } = await supabase
        .from("remote_buttons")
        .delete()
        .eq("id", button.id)
        .eq("device_id", deviceId)
        .eq("owner_id", userId)
      if (error) throw error
      await supabase.from("activities").insert({
        owner_id: userId,
        device_id: deviceId,
        title: "Đã xóa nút",
        detail: button.name,
        status: "info",
      })
      setModal(null)
      await refreshWorkspace()
    } catch (err) {
      setSyncError(err instanceof Error ? err.message : "Không xóa được nút.")
    } finally {
      setSaving(false)
    }
  }

  const sendCommand = useCallback(
    async (
      device: Device,
      button: RemoteButton,
      onProgress?: (message: string) => void
    ): Promise<SendCommandResult> => {
      // Ưu tiên kênh Supabase Realtime Broadcast (không đi qua Vercel Function, ~120-250ms)
      const active = activeChannelRef.current
      if (active && active.subscribed && isRealtimeReady()) {
        const requestId = createLocalId()
        const startedAt = Date.now()
        const expiresAtMs = startedAt + SEND_COMMAND_TTL_MS
        onProgress?.(`Đang phát ${button.name} (Realtime)…`)

        const ackPromise = new Promise<RealtimeAckPayload>(
          (resolve, reject) => {
            const timer = setTimeout(() => {
              pendingAcksRef.current.delete(requestId)
              reject(
                new Error(
                  `Lệnh ${button.name} hết hạn (chưa nhận phản hồi WebSocket).`
                )
              )
            }, 6000)
            pendingAcksRef.current.set(requestId, { resolve, reject, timer })
          }
        )

        const sendStatus = await active.channel.send({
          type: "broadcast",
          event: "cmd",
          payload: {
            version: 1,
            type: "ir.send",
            requestId,
            deviceId: device.id,
            code: button.signal.code.trim(),
            expiresAtMs,
          },
        })

        if (sendStatus === "ok") {
          try {
            const ack = await ackPromise
            const rtt = Date.now() - startedAt
            const finalStatus = ack.ok ? "succeeded" : "failed"
            const msg = ack.ok
              ? `Đã phát IR ${button.name} (${rtt} ms · Realtime).`
              : (ack.message ?? `ESP32 xử lý thất bại ${button.name}.`)

            if (userId) {
              const supabase = createClient()
              void supabase
                .from("activities")
                .insert({
                  owner_id: userId,
                  hub_id: active.hubId,
                  device_id: device.id,
                  title: `Gửi nút ${button.name}`,
                  detail: ack.ok
                    ? `${device.name} · ${rtt} ms (Realtime)`
                    : (ack.message ?? `${device.name} · Thất bại`),
                  status: finalStatus,
                })
                .then(({ error }) => {
                  if (!error) void refreshWorkspace()
                })
            }

            return { commandId: requestId, status: finalStatus, message: msg }
          } catch (err) {
            return {
              commandId: requestId,
              status: "expired",
              message:
                err instanceof Error
                  ? err.message
                  : `Hết thời gian chờ ESP32 phản hồi cho nút ${button.name}.`,
            }
          }
        } else {
          const pending = pendingAcksRef.current.get(requestId)
          if (pending) {
            clearTimeout(pending.timer)
            pendingAcksRef.current.delete(requestId)
          }
          // Rơi xuống nhánh HTTP dự phòng nếu gửi Broadcast không thành công
        }
      }

      // Nhánh dự phòng HTTP Supabase (khi ESP32 chưa mở WebSocket)
      onProgress?.(`Đang tạo lệnh ${button.name} trên Supabase…`)
      const response = await fetch("/api/esp32/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          protocol: button.signal.protocol,
          code: button.signal.code,
          deviceId: device.id,
          buttonId: button.id,
          buttonName: button.name,
          deviceName: device.name,
        }),
      })
      const created = await response.json()
      if (!response.ok) {
        throw new Error(created.error ?? "Không gửi được lệnh.")
      }

      const commandId: string = created.commandId
      const deadline = Date.parse(created.expiresAt) || Date.now() + 16_000
      onProgress?.(`Đang chờ ESP32 thực thi ${button.name}…`)

      // Poll nhanh trạng thái thực tế từ API (150ms lần đầu, 250ms các lần sau)
      let firstPoll = true
      while (Date.now() < deadline + 1500) {
        await wait(firstPoll ? 150 : 250)
        firstPoll = false
        const statusRes = await fetch(
          `/api/commands/${encodeURIComponent(commandId)}`,
          { cache: "no-store" }
        )
        if (!statusRes.ok) continue
        const cmd = await statusRes.json()

        if (cmd.status === "claimed") {
          onProgress?.(`ESP32 đang phát tín hiệu ${button.name}…`)
          continue
        }
        if (cmd.status === "succeeded") {
          void refreshWorkspace()
          return {
            commandId,
            status: "succeeded",
            message: `ESP32 đã phát IR nút ${button.name}.`,
          }
        }
        if (cmd.status === "failed") {
          void refreshWorkspace()
          return {
            commandId,
            status: "failed",
            message: cmd.error_message ?? `ESP32 xử lý thất bại ${button.name}.`,
          }
        }
        if (cmd.status === "expired") {
          void refreshWorkspace()
          return {
            commandId,
            status: "expired",
            message:
              cmd.error_message ??
              `Lệnh ${button.name} đã hết hạn (ESP32 chưa phản hồi).`,
          }
        }
      }

      void refreshWorkspace()
      return {
        commandId,
        status: "expired",
        message: `Hết thời gian chờ ESP32 phản hồi cho nút ${button.name}.`,
      }
    },
    [isRealtimeReady, refreshWorkspace, userId]
  )

  const enrichedHubs: HubSummary[] = hubs.map(hub => {
    const rtSeen = realtimeLastSeen[hub.id] ?? 0
    const realtimeOnline = nowTick - rtSeen <= HUB_REALTIME_ONLINE_MS
    return {
      ...hub,
      realtimeOnline,
      online: hub.online || realtimeOnline,
    }
  })

  return (
    <WorkspaceContext.Provider
      value={{
        devices,
        activities,
        hubs: enrichedHubs,
        userEmail,
        persistence,
        syncError,
        setModal,
        updateButtons,
        updateFrame,
        record,
        refreshWorkspace,
        sendCommand,
        isRealtimeReady,
        sendRealtimeLearn,
      }}
    >
      {children}
      {(persistence === "unconfigured" || syncError) && (
        <p
          role="alert"
          className="fixed right-4 bottom-4 z-50 max-w-sm rounded-xl border border-amber-500/40 bg-popover p-4 text-sm text-popover-foreground shadow-lg"
        >
          {persistence === "unconfigured"
            ? "Chưa cấu hình biến môi trường Supabase (.env.local / Vercel). Dữ liệu cloud tạm thời chưa khả dụng."
            : syncError}
        </p>
      )}
      {modal?.type === "button-add" ||
      modal?.type === "button-edit" ||
      modal?.type === "button-relearn" ? (
        <ButtonEditor
          key={modal.type + ("button" in modal ? modal.button.id : "")}
          mode={
            modal.type === "button-add"
              ? "add"
              : modal.type === "button-edit"
                ? "edit"
                : "relearn"
          }
          deviceId={modal.deviceId}
          button={"button" in modal ? modal.button : undefined}
          onClose={() => setModal(null)}
          onSave={button => {
            void saveButton(modal.deviceId, button)
          }}
        />
      ) : (
        <Dialog
          open={modal !== null}
          onOpenChange={open => {
            if (!open) setModal(null)
          }}
        >
          <DialogContent>
            {(modal?.type === "add" || modal?.type === "edit") && (
              <>
                <DialogTitle>
                  {modal.type === "add" ? "Thêm thiết bị" : "Chỉnh sửa thiết bị"}
                </DialogTitle>
                <DialogDescription>
                  Thông tin sẽ được lưu và đồng bộ trên Supabase.
                </DialogDescription>
                <DeviceForm
                  key={modal.type === "edit" ? modal.device.id : "new"}
                  device={modal.type === "edit" ? modal.device : undefined}
                  hubs={hubs}
                  saving={saving}
                  onSave={input => {
                    void saveDevice(input)
                  }}
                />
              </>
            )}
            {modal?.type === "delete" && (
              <>
                <DialogTitle>Xóa thiết bị?</DialogTitle>
                <DialogDescription>
                  Xóa {modal.device.name} cùng toàn bộ nút IR trên Supabase?
                </DialogDescription>
                <div className="mt-5 flex gap-2">
                  <Button variant="outline" onClick={() => setModal(null)}>
                    Hủy
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={saving}
                    onClick={() => void deleteDevice(modal.device)}
                  >
                    Xóa thiết bị
                  </Button>
                </div>
              </>
            )}
            {modal?.type === "button-delete" && (
              <>
                <DialogTitle>Xóa nút?</DialogTitle>
                <DialogDescription>
                  Xóa nút {modal.button.name} khỏi remote trên Supabase?
                </DialogDescription>
                <div className="mt-5 flex gap-2">
                  <Button variant="outline" onClick={() => setModal(null)}>
                    Hủy
                  </Button>
                  <Button
                    variant="destructive"
                    disabled={saving}
                    onClick={() =>
                      void deleteButton(modal.deviceId, modal.button)
                    }
                  >
                    Xóa nút
                  </Button>
                </div>
              </>
            )}
          </DialogContent>
        </Dialog>
      )}
    </WorkspaceContext.Provider>
  )
}
