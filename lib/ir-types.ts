import type {
  Activity,
  ButtonLayout,
  Device,
  DeviceKind,
  RemoteButton,
  RemoteIcon,
  RemoteShape,
  Signal,
} from "@/lib/demo-data"
import type { CommandStatus } from "@/lib/ir-messages"

export const HUB_ONLINE_THRESHOLD_MS = 90_000
export const HUB_REALTIME_ONLINE_MS = 40_000
export const SEND_COMMAND_TTL_MS = 15_000
export const LEARN_COMMAND_TTL_MS = 35_000

export type HubSummary = {
  id: string
  name: string
  firmwareVersion: string | null
  lastSeenAt: string | null
  online: boolean
  realtimeOnline?: boolean
  hasSecret: boolean
}

export type CloudActivity = Activity & {
  status?: "info" | CommandStatus
  createdAt?: string
  deviceId?: string | null
  commandId?: string | null
}

export type DbDeviceRow = {
  id: string
  owner_id: string
  hub_id: string | null
  client_key: string | null
  name: string
  kind: DeviceKind
  room: string
  frame: RemoteShape
  sort_order: number
}

export type DbButtonRow = {
  id: string
  owner_id: string
  device_id: string
  client_key: string | null
  name: string
  icon: RemoteIcon
  color: string
  protocol: Signal["protocol"]
  code: string
  layout_x: number | null
  layout_y: number | null
  layout_width: number | null
  layout_height: number | null
  layout_shape: RemoteShape | null
  sort_order: number
}

export type DbActivityRow = {
  id: string
  title: string
  detail: string
  status: "info" | CommandStatus
  device_id: string | null
  command_id: string | null
  created_at: string
}

export function isHubOnline(lastSeenAt: string | null | undefined) {
  if (!lastSeenAt) return false
  const timestamp = Date.parse(lastSeenAt)
  if (Number.isNaN(timestamp)) return false
  return Date.now() - timestamp <= HUB_ONLINE_THRESHOLD_MS
}

export function mapDbButtonToUi(row: DbButtonRow): RemoteButton {
  const hasLayout =
    row.layout_x !== null &&
    row.layout_y !== null &&
    row.layout_width !== null &&
    row.layout_height !== null &&
    row.layout_shape !== null

  const layout: ButtonLayout | undefined = hasLayout
    ? {
        x: row.layout_x!,
        y: row.layout_y!,
        width: row.layout_width!,
        height: row.layout_height!,
        shape: row.layout_shape!,
      }
    : undefined

  return {
    id: row.id,
    name: row.name,
    icon: row.icon,
    color: row.color,
    signal: { protocol: row.protocol, code: row.code },
    ...(layout ? { layout } : {}),
  }
}

export function mapDbDeviceToUi(
  row: DbDeviceRow,
  buttons: DbButtonRow[]
): Device {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    room: row.room,
    frame: row.frame,
    buttons: buttons
      .filter(button => button.device_id === row.id)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map(mapDbButtonToUi),
  }
}

export function mapDbActivityToUi(row: DbActivityRow): CloudActivity {
  return {
    id: row.id,
    title: row.title,
    detail: row.detail,
    status: row.status,
    deviceId: row.device_id,
    commandId: row.command_id,
    createdAt: row.created_at,
  }
}
