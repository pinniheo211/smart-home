"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Clock3 } from "lucide-react"
import { useWorkspace } from "@/components/workspace-provider"
import { DeviceOverview } from "@/components/device-overview"
import { Esp32Status } from "@/components/esp32-status"
import { HubManager } from "@/components/hub-manager"
import { WorkspaceTransfer } from "@/components/workspace-transfer"
import { ThemePicker } from "@/components/theme-controls"
import { SectionCards } from "@/components/section-cards"
import { DataTable } from "@/components/data-table"
import { RemotePanel } from "@/components/remote-panel"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import type { CloudActivity } from "@/lib/ir-types"

const statusMeta: Record<
  NonNullable<CloudActivity["status"]>,
  { label: string; className: string }
> = {
  info: { label: "Thông tin", className: "text-muted-foreground" },
  pending: {
    label: "Đang chờ",
    className: "border-amber-500/40 text-amber-600 dark:text-amber-400",
  },
  claimed: {
    label: "Đang phát",
    className: "border-blue-500/40 text-blue-600 dark:text-blue-400",
  },
  succeeded: {
    label: "Thành công",
    className: "border-emerald-500/40 text-emerald-600 dark:text-emerald-400",
  },
  failed: {
    label: "Thất bại",
    className: "border-red-500/40 text-red-600 dark:text-red-400",
  },
  expired: {
    label: "Hết hạn",
    className: "border-slate-500/40 text-slate-600 dark:text-slate-400",
  },
}

export function OverviewPage() {
  const { devices, activities, hubs } = useWorkspace()
  const hubOnline = hubs.some(hub => hub.online)
  return (
    <>
      <Esp32Status />
      <DeviceOverview />
      <SectionCards
        devices={devices}
        activityCount={activities.length}
        hubOnline={hubOnline}
        hasHub={hubs.length > 0}
      />
    </>
  )
}

export function DevicesPage() {
  const { devices, setModal } = useWorkspace()
  const router = useRouter()
  return (
    <DataTable
      devices={devices}
      onAdd={() => setModal({ type: "add" })}
      onEdit={device => setModal({ type: "edit", device })}
      onDelete={device => setModal({ type: "delete", device })}
      onManage={device =>
        router.push("/devices/" + encodeURIComponent(device.id) + "/edit")
      }
    />
  )
}

export function RemotePage({
  id,
  editing = false,
}: {
  id: string
  editing?: boolean
}) {
  const {
    devices,
    persistence,
    setModal,
    updateButtons,
    updateFrame,
    sendCommand,
  } = useWorkspace()
  const router = useRouter()
  const device = devices.find(item => item.id === id)

  if (persistence === "pending") {
    return (
      <p className="text-sm text-muted-foreground">
        Đang tải thiết bị từ Supabase…
      </p>
    )
  }
  if (!device) {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Không tìm thấy thiết bị</CardTitle>
          <CardDescription>
            Thiết bị này không có trên tài khoản Supabase hiện tại.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button
            nativeButton={false}
            render={<Link href="/devices" />}
            variant="outline"
          >
            <ArrowLeft /> Về danh sách
          </Button>
        </CardContent>
      </Card>
    )
  }

  return (
    <div className="-mx-4 -my-6 lg:-mx-6">
      <RemotePanel
        key={device.id}
        device={device}
        editing={editing}
        onBack={() => router.push(editing ? "/devices" : "/dashboard")}
        onAdd={() => setModal({ type: "button-add", deviceId: id })}
        onEdit={button =>
          setModal({ type: "button-edit", deviceId: id, button })
        }
        onRelearn={button =>
          setModal({ type: "button-relearn", deviceId: id, button })
        }
        onDelete={button =>
          setModal({ type: "button-delete", deviceId: id, button })
        }
        onReorder={buttons => {
          updateButtons(id, buttons)
        }}
        onFrame={frame => updateFrame(id, frame)}
        onPress={async (button, onProgress) => {
          const result = await sendCommand(device, button, onProgress)
          return result.message
        }}
      />
    </div>
  )
}

export function ActivityPage() {
  const { activities, persistence } = useWorkspace()
  return (
    <Card>
      <CardHeader>
        <CardTitle>Nhật ký hoạt động</CardTitle>
        <CardDescription>
          50 thao tác và kết quả xử lý gần nhất được đồng bộ trên Supabase.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {persistence === "pending" ? (
          <p className="text-sm text-muted-foreground">Đang tải nhật ký…</p>
        ) : activities.length ? (
          <div className="divide-y divide-border rounded-lg border px-4">
            {activities.map(item => {
              const meta = statusMeta[item.status ?? "info"]
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-3 py-3 text-sm"
                >
                  <Clock3 className="size-4 shrink-0 text-muted-foreground" />
                  <span className="font-medium">{item.title}</span>
                  <Badge variant="outline" className={meta.className}>
                    {meta.label}
                  </Badge>
                  <span className="ml-auto text-muted-foreground">
                    {item.detail}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
            Chưa có hoạt động. Hãy thử một nút trên remote.
          </p>
        )}
      </CardContent>
    </Card>
  )
}

export function SettingsPage() {
  const { persistence } = useWorkspace()
  const persistenceLabel =
    persistence === "cloud"
      ? "Đã đồng bộ Supabase"
      : persistence === "pending"
        ? "Đang kết nối Supabase…"
        : persistence === "unconfigured"
          ? "Chưa cấu hình biến môi trường"
          : "Lỗi đồng bộ Supabase"

  return (
    <Card>
      <CardHeader>
        <CardTitle>Cài đặt không gian</CardTitle>
        <CardDescription>
          Quản lý kết nối ESP32-S3 Hub, đồng bộ cloud và giao diện.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 text-sm">
        <div className="border-b pb-4">
          <ThemePicker />
        </div>
        <Esp32Status />
        <HubManager />
        <WorkspaceTransfer />
        <div className="flex justify-between gap-4 border-b pb-3">
          <span className="text-muted-foreground">Lưu dữ liệu</span>
          <span>{persistenceLabel}</span>
        </div>
      </CardContent>
    </Card>
  )
}
