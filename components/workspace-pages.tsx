"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Clock3, Radio } from "lucide-react"
import { useWorkspace } from "@/components/workspace-provider"
import { DeviceOverview } from "@/components/device-overview"
import { Esp32Status } from "@/components/esp32-status"
import { WorkspaceTransfer } from "@/components/workspace-transfer"
import { ThemePicker } from "@/components/theme-controls"
import { SectionCards } from "@/components/section-cards"
// import { ChartAreaInteractive } from "@/components/chart-area-interactive"
import { DataTable } from "@/components/data-table"
import { RemotePanel } from "@/components/remote-panel"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"

export function OverviewPage() {
  const { devices, activities } = useWorkspace()
  return <>
    <Esp32Status />
    <DeviceOverview />
    <SectionCards devices={devices} activityCount={activities.length} />
    
    {/* <ChartAreaInteractive /> */}
  </>
}

export function DevicesPage() {
  const { devices, setModal } = useWorkspace()
  const router = useRouter()
  return <DataTable devices={devices} onAdd={() => setModal({ type: "add" })}
    onEdit={device => setModal({ type: "edit", device })}
    onDelete={device => setModal({ type: "delete", device })}
    onManage={device => router.push("/devices/" + encodeURIComponent(device.id) + "/edit")} />
}

export function RemotePage({ id, editing = false }: { id: string; editing?: boolean }) {
  const { devices, persistence, setModal, updateButtons, updateFrame, record } = useWorkspace()
  const router = useRouter()
  const device = devices.find(item => item.id === id)
  if (persistence === "pending") return <p className="text-sm text-muted-foreground">Đang tải thiết bị…</p>
  if (!device) return <Card>
    <CardHeader><CardTitle>Không tìm thấy thiết bị</CardTitle><CardDescription>Thiết bị này không có trong phiên xem trước hiện tại.</CardDescription></CardHeader>
    <CardContent><Button nativeButton={false} render={<Link href="/devices" />} variant="outline"><ArrowLeft /> Về danh sách</Button></CardContent>
  </Card>
  return <div className="-mx-4 -my-6 lg:-mx-6">
    <RemotePanel key={device.id} device={device} editing={editing}
      onBack={() => router.push(editing ? "/devices" : "/dashboard")}
      onAdd={() => setModal({ type: "button-add", deviceId: id })}
      onEdit={button => setModal({ type: "button-edit", deviceId: id, button })}
      onRelearn={button => setModal({ type: "button-relearn", deviceId: id, button })}
      onDelete={button => setModal({ type: "button-delete", deviceId: id, button })}
      onReorder={buttons => { updateButtons(id, buttons); record("Đã đổi bố cục", device.name) }}
      onFrame={frame => updateFrame(id, frame)}
      onPress={async button => {
        const response = await fetch("/api/esp32/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(button.signal),
        })
        const data = await response.json()
        if (!response.ok) throw new Error(data.error ?? "Gửi lệnh thất bại.")
        record("Đã gửi nút " + button.name, device.name)
      }} />
  </div>
}

export function ActivityPage() {
  const { activities } = useWorkspace()
  return <Card>
    <CardHeader><CardTitle>Nhật ký hoạt động</CardTitle><CardDescription>50 thao tác gần nhất được lưu trên trình duyệt này.</CardDescription></CardHeader>
    <CardContent>
      {activities.length ? <div className="divide-y divide-border rounded-lg border px-4">
        {activities.map(item => <div key={item.id} className="flex items-center gap-3 py-3 text-sm">
          <Clock3 className="size-4 text-muted-foreground" /><span>{item.title}</span><span className="ml-auto text-muted-foreground">{item.detail}</span>
        </div>)}
      </div> : <p className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có hoạt động. Hãy thử một nút trên remote.</p>}
    </CardContent>
  </Card>
}

export function SettingsPage() {
  const { persistence } = useWorkspace()
  return <Card>
    <CardHeader><CardTitle>Cài đặt không gian</CardTitle><CardDescription>Thông tin của bản giao diện hiện tại.</CardDescription></CardHeader>
    <CardContent className="space-y-3 text-sm">
      <div className="border-b pb-4"><ThemePicker /></div>
      <Esp32Status />
      <WorkspaceTransfer />
      <div className="flex justify-between gap-4 border-b pb-3"><span className="text-muted-foreground">Lưu dữ liệu</span><span>{persistence === "memory" ? "Chỉ trong phiên" : persistence === "pending" ? "Đang kiểm tra" : "Trên trình duyệt này"}</span></div>
    </CardContent>
  </Card>
}
